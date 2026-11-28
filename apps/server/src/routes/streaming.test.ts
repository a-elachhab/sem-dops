import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { FakeLLMProvider, type LLMProvider, type LLMRequest } from "@semagent/providers";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";

let app: FastifyInstance | undefined;
afterEach(async () => {
  // Un flux interrompu peut garder un socket ouvert : on ferme les connexions avant d'arrêter le serveur.
  app?.server.closeAllConnections();
  await app?.close();
  app = undefined;
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const config = () => loadConfig({ DATABASE_PATH: ":memory:", ANTHROPIC_API_KEY: "test-key" });

const body = {
  workshop: {
    name: "Atelier",
    theme: "",
    objective: "",
    context: "",
    problem: "",
    audience: "",
    expectedOutcome: "",
    specificInstructions: "",
    agentExpertise: "",
    preferredPosture: "challenger",
    language: "fr-FR",
  },
  mode: "challenger",
  question: "Que penses-tu ?",
};

/** Moteur lent : émet un mot toutes les 20 ms et note s'il a été annulé. */
class SlowLLM implements LLMProvider {
  readonly name = "slow";
  emitted = 0;
  cancelled = false;
  async *stream(request: LLMRequest): AsyncIterable<string> {
    for (let i = 0; i < 300; i++) {
      if (request.signal?.aborted) {
        this.cancelled = true;
        return;
      }
      this.emitted++;
      yield `mot${i} `;
      await sleep(20);
    }
  }
}

describe("interruption côté serveur", () => {
  it("annule la génération du moteur quand le client coupe la connexion", async () => {
    const llm = new SlowLLM();
    app = buildApp({ config: config(), llm, stt: null, tts: null });
    const address = await app.listen({ port: 0, host: "127.0.0.1" });

    const controller = new AbortController();
    const res = await fetch(`${address}/agent/turn`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let received = "";
    while (!received.includes('"type":"chunk"')) {
      const { value, done } = await reader.read();
      if (done) break;
      received += decoder.decode(value);
    }

    // Le participant interrompt : la connexion est coupée pendant la génération.
    controller.abort();
    await sleep(300);

    expect(llm.cancelled).toBe(true);
    expect(llm.emitted).toBeLessThan(40);
  });
});

describe("mesure de latence côté serveur", () => {
  it("émet un événement timing avant le premier fragment, sans contenu", async () => {
    app = buildApp({ config: config(), llm: new FakeLLMProvider("Bonjour à tous"), stt: null, tts: null });
    const res = await app.inject({ method: "POST", url: "/agent/turn", payload: body });
    const events = res.body
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { type: string; firstTokenMs?: number });

    const types = events.map((e) => e.type);
    const timingIndex = types.indexOf("timing");
    expect(timingIndex).toBeGreaterThan(-1);
    expect(timingIndex).toBeLessThan(types.indexOf("chunk"));
    expect(events[timingIndex]?.firstTokenMs).toBeGreaterThanOrEqual(0);
    expect(types.filter((t) => t === "timing")).toHaveLength(1);
  });
});

describe("réglages du moteur et de la voix", () => {
  it("transmet la température configurée au moteur", async () => {
    let temperature: number | undefined;
    const llm: LLMProvider = {
      name: "spy",
      async *stream(request) {
        temperature = request.temperature;
        yield "ok";
      },
    };
    app = buildApp({ config: config(), llm, stt: null, tts: null });
    await app.inject({ method: "POST", url: "/agent/turn", payload: body });
    expect(temperature).toBe(0.3);
  });
});
