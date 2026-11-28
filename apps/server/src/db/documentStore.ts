import { randomUUID } from "node:crypto";
import type { DocumentKind } from "../documents/extract.js";
import type { Database } from "./database.js";

/** Métadonnées d'un document : jamais le texte, qui ne quitte pas le serveur. */
export interface DocumentMeta {
  id: string;
  name: string;
  kind: DocumentKind;
  size: number;
  characters: number;
  truncated: boolean;
  workshopId: string | null;
  createdAt: string;
}

export interface StoredDocument extends DocumentMeta {
  text: string;
}

export interface NewDocument {
  name: string;
  kind: DocumentKind;
  size: number;
  text: string;
  truncated: boolean;
}

interface DocumentRow {
  id: string;
  name: string;
  kind: string;
  size: number;
  text: string;
  truncated: number;
  workshop_id: string | null;
  created_at: string;
}

/**
 * Documents de référence. Un document est « libre » tant qu'il n'est rattaché à aucun atelier,
 * puis rattaché à l'enregistrement de l'atelier. Les documents libres trop anciens sont purgés.
 */
export class DocumentStore {
  constructor(private readonly db: Database) {}

  add(doc: NewDocument): DocumentMeta {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    this.db
      .prepare(
        "INSERT INTO documents (id, workshop_id, name, kind, size, text, truncated, created_at) VALUES (?, NULL, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, doc.name, doc.kind, doc.size, doc.text, doc.truncated ? 1 : 0, createdAt);
    return this.getMeta(id) as DocumentMeta;
  }

  get(id: string): StoredDocument | undefined {
    const row = this.db.prepare("SELECT * FROM documents WHERE id = ?").get(id) as DocumentRow | undefined;
    return row ? { ...toMeta(row), text: row.text } : undefined;
  }

  getMeta(id: string): DocumentMeta | undefined {
    const row = this.db.prepare("SELECT * FROM documents WHERE id = ?").get(id) as DocumentRow | undefined;
    return row ? toMeta(row) : undefined;
  }

  listForWorkshop(workshopId: string): DocumentMeta[] {
    const rows = this.db
      .prepare("SELECT * FROM documents WHERE workshop_id = ? ORDER BY created_at")
      .all(workshopId) as unknown as DocumentRow[];
    return rows.map(toMeta);
  }

  attach(id: string, workshopId: string): void {
    this.db.prepare("UPDATE documents SET workshop_id = ? WHERE id = ?").run(workshopId, id);
  }

  /** Supprime les documents d'un atelier qui ne figurent plus dans sa liste. */
  removeFromWorkshopExcept(workshopId: string, keepIds: string[]): number {
    if (keepIds.length === 0) {
      return Number(this.db.prepare("DELETE FROM documents WHERE workshop_id = ?").run(workshopId).changes);
    }
    const placeholders = keepIds.map(() => "?").join(", ");
    const result = this.db
      .prepare(`DELETE FROM documents WHERE workshop_id = ? AND id NOT IN (${placeholders})`)
      .run(workshopId, ...keepIds);
    return Number(result.changes);
  }

  remove(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM documents WHERE id = ?").run(id).changes) > 0;
  }

  /** Purge les documents importés puis jamais rattachés à un atelier. */
  removeUnattachedBefore(isoDate: string): number {
    return Number(
      this.db.prepare("DELETE FROM documents WHERE workshop_id IS NULL AND created_at < ?").run(isoDate).changes,
    );
  }
}

function toMeta(row: DocumentRow): DocumentMeta {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as DocumentKind,
    size: Number(row.size),
    characters: row.text.length,
    truncated: row.truncated === 1,
    workshopId: row.workshop_id,
    createdAt: row.created_at,
  };
}
