import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { FakeLLMProvider, type LLMProvider, type LLMRequest } from "@semagent/providers";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const config = (extra: Record<string, string> = {}) =>
  loadConfig({ DATABASE_PATH: ":memory:", ANTHROPIC_API_KEY: "test-key", MAX_DOCUMENT_BYTES: "1000", ...extra });

const workshop = {
  name: "Atelier test",
  theme: "IA",
  objective: "Décider",
  context: "",
  problem: "Valeur",
  audience: "",
  expectedOutcome: "Pilote",
  specificInstructions: "",
  agentExpertise: "Stratégie",
  preferredPosture: "challenger",
  language: "fr-FR",
};

function parseNdjson(body: string): Record<string, unknown>[] {
  return body
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** Corps multipart minimal pour un champ « file ». */
function multipartFile(filename: string, content: string | Buffer, mime = "text/plain") {
  const boundary = "----semagentTestBoundary";
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
    ),
    Buffer.isBuffer(content) ? content : Buffer.from(content),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return { body, headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

/** LLM qui échoue après un premier fragment, pour tester l'erreur en cours de flux. */
class FailingLLM implements LLMProvider {
  readonly name = "failing";
  async *stream(_request: LLMRequest): AsyncIterable<string> {
    yield "Début ";
    throw new Error("panne simulée");
  }
}

describe("POST /agent/turn", () => {
  it("renvoie 503 sans fournisseur LLM, sans jamais appeler de réseau", async () => {
    app = buildApp({ config: config(), llm: null });
    const res = await app.inject({
      method: "POST",
      url: "/agent/turn",
      payload: { workshop, mode: "challenger", question: "Bonjour ?" },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe("llm_not_configured");
  });

  it("valide le corps de la requête", async () => {
    app = buildApp({ config: config(), llm: new FakeLLMProvider() });
    const res = await app.inject({
      method: "POST",
      url: "/agent/turn",
      payload: { workshop: { name: "" }, mode: "inconnu", question: "" },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe("invalid_request");
  });

  it("streame la réponse en NDJSON : meta, fragments, done", async () => {
    app = buildApp({ config: config(), llm: new FakeLLMProvider("Un deux trois") });
    const res = await app.inject({
      method: "POST",
      url: "/agent/turn",
      payload: { workshop, mode: "challenger", question: "Bonjour ?" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/x-ndjson");

    const events = parseNdjson(res.body);
    expect(events[0]).toMatchObject({ type: "meta", documentsIncluded: 0 });
    const text = events
      .filter((e) => e.type === "chunk")
      .map((e) => e.text)
      .join("");
    expect(text.trim()).toBe("Un deux trois");
    expect(events.at(-1)).toEqual({ type: "done" });
  });

  it("transmet le texte des documents au moteur, délimité comme donnée", async () => {
    let captured: LLMRequest | undefined;
    const llm: LLMProvider = {
      name: "spy",
      async *stream(request) {
        captured = request;
        yield "ok";
      },
    };
    app = buildApp({ config: config(), llm });

    const upload = await app.inject({
      method: "POST",
      url: "/documents",
      ...multipartFile("note.txt", "Chiffre clé : 42 clients pilotes."),
    });
    expect(upload.statusCode).toBe(201);
    const docId: string = upload.json().id;

    const res = await app.inject({
      method: "POST",
      url: "/agent/turn",
      payload: { workshop, documentIds: [docId], mode: "expert", question: "Quel chiffre ?" },
    });
    expect(res.statusCode).toBe(200);
    expect(parseNdjson(res.body)[0]).toMatchObject({ documentsIncluded: 1 });
    expect(captured?.system).toContain("Chiffre clé : 42 clients pilotes.");
    expect(captured?.system).toContain('<document name="note.txt">');
    expect(captured?.maxTokens).toBe(600);
  });

  it("refuse un document inconnu", async () => {
    app = buildApp({ config: config(), llm: new FakeLLMProvider() });
    const res = await app.inject({
      method: "POST",
      url: "/agent/turn",
      payload: {
        workshop,
        documentIds: ["00000000-0000-4000-8000-000000000000"],
        mode: "expert",
        question: "Test",
      },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toBe("document_not_found");
  });

  it("signale une erreur de génération dans le flux, après le début de la réponse", async () => {
    app = buildApp({ config: config(), llm: new FailingLLM() });
    const res = await app.inject({
      method: "POST",
      url: "/agent/turn",
      payload: { workshop, mode: "expert", question: "Test" },
    });
    const events = parseNdjson(res.body);
    expect(events.some((e) => e.type === "chunk" && e.text === "Début ")).toBe(true);
    expect(events.at(-1)?.type).toBe("error");
    expect(res.body).not.toContain("panne simulée");
  });
});

describe("POST /documents", () => {
  it("accepte un TXT et ne renvoie jamais son contenu", async () => {
    app = buildApp({ config: config() });
    const res = await app.inject({
      method: "POST",
      url: "/documents",
      ...multipartFile("cadrage.txt", "Contenu confidentiel de test"),
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: "cadrage.txt", kind: "txt" });
    expect(res.body).not.toContain("Contenu confidentiel de test");
  });

  it("refuse un format non pris en charge", async () => {
    app = buildApp({ config: config() });
    const res = await app.inject({
      method: "POST",
      url: "/documents",
      ...multipartFile("budget.xlsx", "x", "application/vnd.ms-excel"),
    });
    expect(res.statusCode).toBe(415);
    expect(res.json().error).toBe("unsupported_format");
  });

  it("refuse un fichier trop volumineux", async () => {
    app = buildApp({ config: config({ MAX_DOCUMENT_BYTES: "100" }) });
    const res = await app.inject({
      method: "POST",
      url: "/documents",
      ...multipartFile("gros.txt", "a".repeat(500)),
    });
    expect(res.statusCode).toBe(413);
    expect(res.json().error).toBe("file_too_large");
  });

  it("refuse un document sans texte exploitable", async () => {
    app = buildApp({ config: config() });
    const res = await app.inject({
      method: "POST",
      url: "/documents",
      ...multipartFile("vide.txt", "   \n  "),
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe("empty_document");
  });

  it("supprime un document puis renvoie 404", async () => {
    app = buildApp({ config: config() });
    const created = await app.inject({
      method: "POST",
      url: "/documents",
      ...multipartFile("a.txt", "texte"),
    });
    const id: string = created.json().id;

    const removed = await app.inject({ method: "DELETE", url: `/documents/${id}` });
    expect(removed.statusCode).toBe(204);

    const again = await app.inject({ method: "DELETE", url: `/documents/${id}` });
    expect(again.statusCode).toBe(404);
  });
});

describe("GET /health (phase 2)", () => {
  it("indique le moteur LLM sans exposer la clé", async () => {
    app = buildApp({ config: config({ ANTHROPIC_API_KEY: "sk-very-secret" }) });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.json().llm).toEqual({
      provider: "anthropic",
      model: "claude-sonnet-5-5",
      ready: true,
    });
    expect(res.body).not.toContain("sk-very-secret");
  });

  it("bascule sur OpenAI avec OPENAI_API_KEY seule", async () => {
    app = buildApp({ config: loadConfig({ DATABASE_PATH: ":memory:", OPENAI_API_KEY: "sk-openai-secret" }) });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.json().llm).toEqual({ provider: "openai", model: "gpt-4.1", ready: true });
    expect(res.body).not.toContain("sk-openai-secret");
  });
});
