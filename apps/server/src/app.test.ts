import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp, APP_VERSION } from "./app.js";
import { loadConfig } from "./config.js";

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("GET /health", () => {
  it("répond 'degraded' et liste les clés manquantes sans les valeurs", async () => {
    app = buildApp({ config: loadConfig({ DATABASE_PATH: ":memory:", ANTHROPIC_API_KEY: "sk-secret-value" }) });
    const res = await app.inject({ method: "GET", url: "/health" });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe("degraded");
    expect(body.version).toBe(APP_VERSION);
    expect(body.missingConfig).toContain("AZURE_SPEECH_KEY");
    expect(res.body).not.toContain("sk-secret-value");
  });

  it("répond 'ok' quand les fournisseurs sont configurés", async () => {
    app = buildApp({
      config: loadConfig({ DATABASE_PATH: ":memory:",
        ANTHROPIC_API_KEY: "a",
        AZURE_SPEECH_KEY: "b",
        AZURE_SPEECH_REGION: "westeurope",
      }),
    });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.json().status).toBe("ok");
    expect(res.json().missingConfig).toEqual([]);
  });
});

describe("en-têtes de sécurité", () => {
  it("envoie les en-têtes minimaux sur les réponses JSON", async () => {
    app = buildApp({ config: loadConfig({ DATABASE_PATH: ":memory:" }) });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
  });
});
