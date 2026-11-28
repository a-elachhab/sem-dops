import { randomUUID } from "node:crypto";
import type { WorkshopDraft } from "@semagent/core";
import { transaction, type Database } from "./database.js";
import type { DocumentMeta, DocumentStore } from "./documentStore.js";

export interface WorkshopRecord extends WorkshopDraft {
  id: string;
  documents: DocumentMeta[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkshopSummary {
  id: string;
  name: string;
  theme: string;
  documentCount: number;
  sessionCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Un document demandé n'existe pas, ou appartient déjà à un autre atelier. */
export class DocumentUnavailableError extends Error {
  constructor(readonly documentId: string) {
    super("document unavailable");
  }
}

interface WorkshopRow {
  id: string;
  data: string;
  created_at: string;
  updated_at: string;
}

export class WorkshopStore {
  constructor(
    private readonly db: Database,
    private readonly documents: DocumentStore,
  ) {}

  list(): WorkshopSummary[] {
    const rows = this.db
      .prepare(
        `SELECT w.id, w.data, w.created_at, w.updated_at,
           (SELECT COUNT(*) FROM documents d WHERE d.workshop_id = w.id) AS document_count,
           (SELECT COUNT(*) FROM sessions s WHERE s.workshop_id = w.id) AS session_count
         FROM workshops w ORDER BY w.updated_at DESC`,
      )
      .all() as unknown as (WorkshopRow & { document_count: number; session_count: number })[];

    return rows.map((row) => {
      const draft = JSON.parse(row.data) as WorkshopDraft;
      return {
        id: row.id,
        name: draft.name,
        theme: draft.theme,
        documentCount: Number(row.document_count),
        sessionCount: Number(row.session_count),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  get(id: string): WorkshopRecord | undefined {
    const row = this.db
      .prepare("SELECT id, data, created_at, updated_at FROM workshops WHERE id = ?")
      .get(id) as WorkshopRow | undefined;
    if (!row) return undefined;
    return toRecord(row, this.documents.listForWorkshop(id));
  }

  create(draft: WorkshopDraft, documentIds: string[]): WorkshopRecord {
    const id = randomUUID();
    const now = new Date().toISOString();
    return transaction(this.db, () => {
      this.db
        .prepare("INSERT INTO workshops (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)")
        .run(id, JSON.stringify(draft), now, now);
      this.attach(id, documentIds);
      return this.get(id) as WorkshopRecord;
    });
  }

  update(id: string, draft: WorkshopDraft, documentIds: string[]): WorkshopRecord | undefined {
    if (!this.get(id)) return undefined;
    return transaction(this.db, () => {
      this.db
        .prepare("UPDATE workshops SET data = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(draft), new Date().toISOString(), id);
      this.documents.removeFromWorkshopExcept(id, documentIds);
      this.attach(id, documentIds);
      return this.get(id) as WorkshopRecord;
    });
  }

  /** Supprime l'atelier, ses documents, ses sessions et leurs transcriptions (cascade). */
  remove(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM workshops WHERE id = ?").run(id).changes) > 0;
  }

  private attach(workshopId: string, documentIds: string[]): void {
    for (const documentId of documentIds) {
      const meta = this.documents.getMeta(documentId);
      if (!meta || (meta.workshopId !== null && meta.workshopId !== workshopId)) {
        throw new DocumentUnavailableError(documentId);
      }
      this.documents.attach(documentId, workshopId);
    }
  }
}

function toRecord(row: WorkshopRow, documents: DocumentMeta[]): WorkshopRecord {
  return {
    ...(JSON.parse(row.data) as WorkshopDraft),
    id: row.id,
    documents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
