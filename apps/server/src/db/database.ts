import { chmodSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createRequire } from "node:module";

// node:sqlite est chargé via require : les outils de test (Vite) ne reconnaissent pas encore ce module intégré.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

export type Database = import("node:sqlite").DatabaseSync;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE workshops (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE documents (
    id TEXT PRIMARY KEY,
    workshop_id TEXT REFERENCES workshops(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    size INTEGER NOT NULL,
    text TEXT NOT NULL,
    truncated INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX documents_workshop ON documents(workshop_id);
  CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    workshop_id TEXT NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('active', 'closed')),
    started_at TEXT NOT NULL,
    ended_at TEXT
  );
  CREATE INDEX sessions_workshop ON sessions(workshop_id);
  CREATE TABLE turns (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    speaker TEXT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    mode TEXT NOT NULL,
    interrupted INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX turns_session ON turns(session_id);
  `,
];

/**
 * Ouvre la base SQLite locale (SQLite intégré à Node) et applique les migrations.
 * Le fichier est restreint à l'utilisateur courant (0600) : il contient des documents de travail.
 */
export function openDatabase(path: string): Database {
  const inMemory = path === ":memory:";
  if (!inMemory) mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);

  if (!inMemory) {
    try {
      chmodSync(path, 0o600);
    } catch {
      // Système de fichiers sans permissions POSIX : rien à faire.
    }
  }
  return db;
}

function migrate(db: Database): void {
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number } | undefined;
  const current = Number(row?.user_version ?? 0);
  for (let version = current; version < MIGRATIONS.length; version++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[version] ?? "");
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

/** Exécute `fn` dans une transaction : tout ou rien. */
export function transaction<T>(db: Database, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
