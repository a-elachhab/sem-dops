import { randomUUID } from "node:crypto";
import type { AgentMode } from "@semagent/core";
import type { Database } from "./database.js";

export interface SessionRecord {
  id: string;
  workshopId: string;
  status: "active" | "closed";
  startedAt: string;
  endedAt: string | null;
}

export interface SessionSummary extends SessionRecord {
  turnCount: number;
}

export interface TurnRecord {
  id: string;
  sessionId: string;
  speaker: string;
  question: string;
  answer: string;
  mode: AgentMode;
  interrupted: boolean;
  createdAt: string;
}

export interface NewTurn {
  speaker: string;
  question: string;
  answer: string;
  mode: AgentMode;
  interrupted: boolean;
  createdAt: string;
}

/** La session n'existe pas, ou elle est déjà terminée. */
export class SessionClosedError extends Error {}

interface SessionRow {
  id: string;
  workshop_id: string;
  status: string;
  started_at: string;
  ended_at: string | null;
}

interface TurnRow {
  id: string;
  session_id: string;
  speaker: string;
  question: string;
  answer: string;
  mode: string;
  interrupted: number;
  created_at: string;
}

export class SessionStore {
  constructor(private readonly db: Database) {}

  create(workshopId: string): SessionRecord {
    const id = randomUUID();
    const startedAt = new Date().toISOString();
    this.db
      .prepare("INSERT INTO sessions (id, workshop_id, status, started_at, ended_at) VALUES (?, ?, 'active', ?, NULL)")
      .run(id, workshopId, startedAt);
    return this.get(id) as SessionRecord;
  }

  get(id: string): SessionRecord | undefined {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as SessionRow | undefined;
    return row ? toSession(row) : undefined;
  }

  listForWorkshop(workshopId: string): SessionSummary[] {
    const rows = this.db
      .prepare(
        `SELECT s.*, (SELECT COUNT(*) FROM turns t WHERE t.session_id = s.id) AS turn_count
         FROM sessions s WHERE s.workshop_id = ? ORDER BY s.started_at DESC`,
      )
      .all(workshopId) as unknown as (SessionRow & { turn_count: number })[];
    return rows.map((row) => ({ ...toSession(row), turnCount: Number(row.turn_count) }));
  }

  turns(sessionId: string): TurnRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM turns WHERE session_id = ? ORDER BY created_at, rowid")
      .all(sessionId) as unknown as TurnRow[];
    return rows.map(toTurn);
  }

  /** Termine la session : plus aucun tour ne peut être ajouté. */
  end(id: string): SessionRecord | undefined {
    const session = this.get(id);
    if (!session) return undefined;
    if (session.status === "active") {
      this.db
        .prepare("UPDATE sessions SET status = 'closed', ended_at = ? WHERE id = ?")
        .run(new Date().toISOString(), id);
    }
    return this.get(id);
  }

  addTurn(sessionId: string, turn: NewTurn): TurnRecord {
    const session = this.get(sessionId);
    if (!session) throw new SessionClosedError("unknown session");
    if (session.status !== "active") throw new SessionClosedError("session closed");
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO turns (id, session_id, speaker, question, answer, mode, interrupted, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, sessionId, turn.speaker, turn.question, turn.answer, turn.mode, turn.interrupted ? 1 : 0, turn.createdAt);
    return toTurn({
      id,
      session_id: sessionId,
      speaker: turn.speaker,
      question: turn.question,
      answer: turn.answer,
      mode: turn.mode,
      interrupted: turn.interrupted ? 1 : 0,
      created_at: turn.createdAt,
    });
  }

  /**
   * Ferme les sessions actives sans activité depuis `idleBeforeIso` (dernier tour, ou début de session).
   * Renvoie le nombre de sessions fermées.
   */
  closeIdle(idleBeforeIso: string): number {
    return Number(
      this.db
        .prepare(
          `UPDATE sessions SET status = 'closed', ended_at = ?
           WHERE status = 'active'
             AND COALESCE((SELECT MAX(t.created_at) FROM turns t WHERE t.session_id = sessions.id), sessions.started_at) < ?`,
        )
        .run(new Date().toISOString(), idleBeforeIso).changes,
    );
  }

  /** Supprime la session et sa transcription. */
  remove(id: string): boolean {
    return Number(this.db.prepare("DELETE FROM sessions WHERE id = ?").run(id).changes) > 0;
  }
}

function toSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    workshopId: row.workshop_id,
    status: row.status === "closed" ? "closed" : "active",
    startedAt: row.started_at,
    endedAt: row.ended_at,
  };
}

function toTurn(row: TurnRow): TurnRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    speaker: row.speaker,
    question: row.question,
    answer: row.answer,
    mode: row.mode as AgentMode,
    interrupted: row.interrupted === 1,
    createdAt: row.created_at,
  };
}
