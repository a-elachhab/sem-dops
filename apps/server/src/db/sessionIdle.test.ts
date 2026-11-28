import { describe, expect, it } from "vitest";
import { createEmptyWorkshopDraft } from "@semagent/core";
import { openDatabase } from "./database.js";
import { DocumentStore } from "./documentStore.js";
import { SessionStore } from "./sessionStore.js";
import { WorkshopStore } from "./workshopStore.js";

function setup() {
  const db = openDatabase(":memory:");
  const documents = new DocumentStore(db);
  const workshop = new WorkshopStore(db, documents).create(
    { ...createEmptyWorkshopDraft(), name: "A", theme: "T", objective: "O", problem: "P", expectedOutcome: "E" },
    [],
  );
  return { db, workshop, sessions: new SessionStore(db) };
}

describe("fermeture des sessions inactives", () => {
  it("ferme les sessions dont la dernière activité est antérieure au seuil", () => {
    const { db, workshop, sessions } = setup();
    try {
      const old = sessions.create(workshop.id);
      // Une session ancienne sans aucun tour, et une session avec un tour récent.
      db.prepare("UPDATE sessions SET started_at = ? WHERE id = ?").run("2020-01-01T00:00:00.000Z", old.id);
      const active = sessions.create(workshop.id);
      sessions.addTurn(active.id, {
        speaker: "A",
        question: "Q",
        answer: "R",
        mode: "expert",
        interrupted: false,
        createdAt: new Date().toISOString(),
      });

      const closed = sessions.closeIdle(new Date(Date.now() - 60 * 60 * 1000).toISOString());
      expect(closed).toBe(1);
      expect(sessions.get(old.id)?.status).toBe("closed");
      expect(sessions.get(active.id)?.status).toBe("active");
    } finally {
      db.close();
    }
  });

  it("ne touche pas aux sessions déjà terminées", () => {
    const { db, workshop, sessions } = setup();
    try {
      const session = sessions.create(workshop.id);
      sessions.end(session.id);
      const endedAt = sessions.get(session.id)?.endedAt;
      expect(sessions.closeIdle(new Date(Date.now() + 60_000).toISOString())).toBe(0);
      expect(sessions.get(session.id)?.endedAt).toBe(endedAt);
    } finally {
      db.close();
    }
  });
});
