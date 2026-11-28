import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createEmptyWorkshopDraft, type WorkshopDraft } from "@semagent/core";
import { openDatabase, type Database } from "./database.js";
import { DocumentStore } from "./documentStore.js";
import { SessionClosedError, SessionStore } from "./sessionStore.js";
import { DocumentUnavailableError, WorkshopStore } from "./workshopStore.js";

const openDbs: Database[] = [];
afterEach(() => {
  for (const db of openDbs.splice(0)) db.close();
});

function setup() {
  const db = openDatabase(":memory:");
  openDbs.push(db);
  const documents = new DocumentStore(db);
  return { db, documents, workshops: new WorkshopStore(db, documents), sessions: new SessionStore(db) };
}

const draft = (overrides: Partial<WorkshopDraft> = {}): WorkshopDraft => ({
  ...createEmptyWorkshopDraft(),
  name: "Atelier OMEA",
  theme: "Cadrage IA",
  objective: "Décider",
  problem: "Valeur",
  expectedOutcome: "Pilote",
  ...overrides,
});

const newDoc = (name = "note.txt") => ({ name, kind: "txt" as const, size: 10, text: "contenu confidentiel", truncated: false });

describe("ateliers", () => {
  it("crée, relit, liste et met à jour un atelier", () => {
    const { workshops } = setup();
    const created = workshops.create(draft(), []);
    expect(created.name).toBe("Atelier OMEA");
    expect(workshops.get(created.id)?.theme).toBe("Cadrage IA");
    expect(workshops.list()).toHaveLength(1);

    const updated = workshops.update(created.id, draft({ name: "Renommé" }), []);
    expect(updated?.name).toBe("Renommé");
    expect(workshops.list()[0]?.name).toBe("Renommé");
    expect(workshops.update("inconnu", draft(), [])).toBeUndefined();
  });

  it("rattache les documents, sans jamais exposer leur texte dans l'atelier", () => {
    const { workshops, documents } = setup();
    const doc = documents.add(newDoc());
    const created = workshops.create(draft(), [doc.id]);
    expect(created.documents).toHaveLength(1);
    expect(created.documents[0]).not.toHaveProperty("text");
    expect(JSON.stringify(created)).not.toContain("contenu confidentiel");
  });

  it("refuse un document déjà rattaché à un autre atelier", () => {
    const { workshops, documents } = setup();
    const doc = documents.add(newDoc());
    workshops.create(draft(), [doc.id]);
    expect(() => workshops.create(draft({ name: "Autre" }), [doc.id])).toThrow(DocumentUnavailableError);
  });

  it("supprime les documents retirés de l'atelier lors de la mise à jour", () => {
    const { workshops, documents } = setup();
    const keep = documents.add(newDoc("garder.txt"));
    const drop = documents.add(newDoc("retirer.txt"));
    const created = workshops.create(draft(), [keep.id, drop.id]);
    workshops.update(created.id, draft(), [keep.id]);
    expect(documents.getMeta(drop.id)).toBeUndefined();
    expect(documents.getMeta(keep.id)?.workshopId).toBe(created.id);
  });

  it("supprime l'atelier avec ses documents, ses sessions et leurs transcriptions", () => {
    const { workshops, documents, sessions } = setup();
    const doc = documents.add(newDoc());
    const workshop = workshops.create(draft(), [doc.id]);
    const session = sessions.create(workshop.id);
    sessions.addTurn(session.id, {
      speaker: "Alice",
      question: "Q",
      answer: "R",
      mode: "expert",
      interrupted: false,
      createdAt: "2027-01-01T10:00:00.000Z",
    });

    expect(workshops.remove(workshop.id)).toBe(true);
    expect(documents.getMeta(doc.id)).toBeUndefined();
    expect(sessions.get(session.id)).toBeUndefined();
    expect(sessions.turns(session.id)).toEqual([]);
  });
});

describe("sessions", () => {
  const turn = {
    speaker: "Alice",
    question: "Cédric, challenge-nous ?",
    answer: "Oui.",
    mode: "challenger" as const,
    interrupted: false,
    createdAt: "2027-01-01T10:00:00.000Z",
  };

  it("enregistre les tours et compte les échanges", () => {
    const { workshops, sessions } = setup();
    const workshop = workshops.create(draft(), []);
    const session = sessions.create(workshop.id);
    sessions.addTurn(session.id, turn);
    sessions.addTurn(session.id, { ...turn, interrupted: true, answer: "Partielle" });

    expect(sessions.turns(session.id).map((t) => t.interrupted)).toEqual([false, true]);
    expect(sessions.listForWorkshop(workshop.id)[0]?.turnCount).toBe(2);
    expect(workshops.list()[0]?.sessionCount).toBe(1);
  });

  it("n'accepte plus de tour après la fin de session", () => {
    const { workshops, sessions } = setup();
    const workshop = workshops.create(draft(), []);
    const session = sessions.create(workshop.id);
    sessions.end(session.id);

    expect(sessions.get(session.id)?.status).toBe("closed");
    expect(() => sessions.addTurn(session.id, turn)).toThrow(SessionClosedError);
  });

  it("refuse un tour pour une session inconnue", () => {
    const { sessions } = setup();
    expect(() => sessions.addTurn("inconnue", turn)).toThrow(SessionClosedError);
  });

  it("supprime une session et sa transcription, sans toucher à l'atelier", () => {
    const { workshops, sessions } = setup();
    const workshop = workshops.create(draft(), []);
    const session = sessions.create(workshop.id);
    sessions.addTurn(session.id, turn);

    expect(sessions.remove(session.id)).toBe(true);
    expect(sessions.turns(session.id)).toEqual([]);
    expect(workshops.get(workshop.id)).toBeDefined();
  });
});

describe("documents orphelins", () => {
  it("purge les documents jamais rattachés et anciens, pas les autres", () => {
    const { documents, workshops } = setup();
    const orphan = documents.add(newDoc("orphelin.txt"));
    const attached = documents.add(newDoc("garde.txt"));
    workshops.create(draft(), [attached.id]);

    const purged = documents.removeUnattachedBefore(new Date(Date.now() + 60_000).toISOString());
    expect(purged).toBe(1);
    expect(documents.getMeta(orphan.id)).toBeUndefined();
    expect(documents.getMeta(attached.id)).toBeDefined();
  });
});

describe("fichier de base", () => {
  it("crée le fichier en 0600 et ne l'ouvre qu'une fois la migration faite", () => {
    const dir = mkdtempSync(join(tmpdir(), "semagent-db-"));
    const path = join(dir, "nested", "semagent.sqlite");
    try {
      const db = openDatabase(path);
      db.close();
      expect(statSync(path).mode & 0o777).toBe(0o600);
      // Réouverture : la migration déjà appliquée ne doit pas échouer.
      openDatabase(path).close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
