import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";

let app: FastifyInstance | undefined;
afterEach(async () => {
  app?.server.closeAllConnections();
  await app?.close();
  app = undefined;
});

const config = () => loadConfig({ DATABASE_PATH: ":memory:", ANTHROPIC_API_KEY: "k", MAX_DOCUMENT_BYTES: "100000" });

const draft = {
  name: "Atelier OMEA",
  theme: "Cadrage IA",
  objective: "Décider",
  context: "",
  problem: "Valeur",
  audience: "",
  expectedOutcome: "Pilote",
  specificInstructions: "",
  agentExpertise: "",
  preferredPosture: "challenger",
  language: "fr-FR",
};

function multipart(filename: string, content: string) {
  const boundary = "----libraryBoundary";
  const body = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: text/plain\r\n\r\n${content}\r\n--${boundary}--\r\n`,
  );
  return { body, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

async function uploadDoc(name = "cadrage.txt", content = "Texte de cadrage") {
  const res = await app!.inject({ method: "POST", url: "/documents", ...multipart(name, content) });
  return res.json().id as string;
}

describe("ateliers", () => {
  it("cycle complet : création, lecture, modification, liste, suppression", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const docId = await uploadDoc();

    const created = await app.inject({ method: "POST", url: "/workshops", payload: { ...draft, documentIds: [docId] } });
    expect(created.statusCode).toBe(201);
    const workshop = created.json();
    expect(workshop.documents).toHaveLength(1);

    const read = await app.inject({ method: "GET", url: `/workshops/${workshop.id}` });
    expect(read.json().name).toBe("Atelier OMEA");

    const updated = await app.inject({
      method: "PUT",
      url: `/workshops/${workshop.id}`,
      payload: { ...draft, name: "Renommé", documentIds: [docId] },
    });
    expect(updated.json().name).toBe("Renommé");

    const list = await app.inject({ method: "GET", url: "/workshops" });
    expect(list.json().workshops[0]).toMatchObject({ name: "Renommé", documentCount: 1, sessionCount: 0 });

    const removed = await app.inject({ method: "DELETE", url: `/workshops/${workshop.id}` });
    expect(removed.statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: `/workshops/${workshop.id}` })).statusCode).toBe(404);
  });

  it("valide les champs obligatoires côté serveur", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const res = await app.inject({ method: "POST", url: "/workshops", payload: { ...draft, theme: "  " } });
    expect(res.statusCode).toBe(400);
    expect(res.json().details.join(" ")).toContain("theme");
  });

  it("refuse un document inconnu", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const res = await app.inject({
      method: "POST",
      url: "/workshops",
      payload: { ...draft, documentIds: ["00000000-0000-4000-8000-000000000000"] },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe("document_unavailable");
  });
});

describe("sessions", () => {
  it("cycle complet : session, tours, fin, suppression de la transcription", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const workshop = (await app.inject({ method: "POST", url: "/workshops", payload: draft })).json();

    const started = await app.inject({ method: "POST", url: `/workshops/${workshop.id}/sessions` });
    expect(started.statusCode).toBe(201);
    const session = started.json();

    const turn = await app.inject({
      method: "POST",
      url: `/sessions/${session.id}/turns`,
      payload: { speaker: "Alice", question: "Cédric ?", answer: "Oui.", mode: "expert", interrupted: false },
    });
    expect(turn.statusCode).toBe(201);

    const detail = await app.inject({ method: "GET", url: `/sessions/${session.id}` });
    expect(detail.json().turns).toHaveLength(1);
    expect(detail.json().turns[0].answer).toBe("Oui.");

    const ended = await app.inject({ method: "POST", url: `/sessions/${session.id}/end` });
    expect(ended.json().status).toBe("closed");

    const late = await app.inject({
      method: "POST",
      url: `/sessions/${session.id}/turns`,
      payload: { speaker: "Alice", question: "Encore ?", answer: "", mode: "expert", interrupted: false },
    });
    expect(late.statusCode).toBe(409);

    const deleted = await app.inject({ method: "DELETE", url: `/sessions/${session.id}` });
    expect(deleted.statusCode).toBe(204);
    expect((await app.inject({ method: "GET", url: `/sessions/${session.id}` })).statusCode).toBe(404);
  });

  it("rejette une session pour un atelier inconnu", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const res = await app.inject({ method: "POST", url: "/workshops/inconnu/sessions" });
    expect(res.statusCode).toBe(404);
  });

  it("rejette un tour mal formé", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const workshop = (await app.inject({ method: "POST", url: "/workshops", payload: draft })).json();
    const session = (await app.inject({ method: "POST", url: `/workshops/${workshop.id}/sessions` })).json();
    const res = await app.inject({
      method: "POST",
      url: `/sessions/${session.id}/turns`,
      payload: { speaker: "Alice", question: "", answer: "", mode: "inconnu", interrupted: "oui" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("supprimer un atelier supprime aussi ses sessions", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const workshop = (await app.inject({ method: "POST", url: "/workshops", payload: draft })).json();
    const session = (await app.inject({ method: "POST", url: `/workshops/${workshop.id}/sessions` })).json();
    await app.inject({ method: "DELETE", url: `/workshops/${workshop.id}` });
    expect((await app.inject({ method: "GET", url: `/sessions/${session.id}` })).statusCode).toBe(404);
  });
});

describe("champs facultatifs", () => {
  it("accepte un atelier sans les champs facultatifs", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const { context, audience, specificInstructions, agentExpertise, ...required } = draft;
    void [context, audience, specificInstructions, agentExpertise];
    const res = await app.inject({ method: "POST", url: "/workshops", payload: required });
    expect(res.statusCode).toBe(201);
    expect(res.json().context).toBe("");
  });
});
