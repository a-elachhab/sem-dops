import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { FakeSTTProvider, FakeTTSProvider, type STTProvider, type STTRequest, type TranscriptEvent } from "@semagent/providers";
import { buildApp } from "../app.js";
import { loadConfig, resolveVoice } from "../config.js";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const wav = (bytes = 64) => Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(bytes, 1)]);

const config = (extra: Record<string, string> = {}) =>
  loadConfig({ DATABASE_PATH: ":memory:", ANTHROPIC_API_KEY: "a", AZURE_SPEECH_KEY: "b", AZURE_SPEECH_REGION: "westeurope", MAX_AUDIO_BYTES: "1000", ...extra });

class RecordingSTT implements STTProvider {
  readonly name = "recording";
  received = 0;
  language = "";
  async *transcribe(audio: AsyncIterable<Uint8Array>, request: STTRequest): AsyncIterable<TranscriptEvent> {
    for await (const part of audio) this.received += part.length;
    this.language = request.language;
    yield { type: "final", text: "Cédric, challenge-nous." };
  }
}

class BrokenSTT implements STTProvider {
  readonly name = "broken";
  // eslint-disable-next-line require-yield
  async *transcribe(): AsyncIterable<TranscriptEvent> {
    throw new Error("clé Azure refusée : secret-xyz");
  }
}

describe("POST /voice/transcribe", () => {
  it("renvoie 503 sans fournisseur STT", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const res = await app.inject({
      method: "POST",
      url: "/voice/transcribe",
      headers: { "content-type": "audio/wav" },
      payload: wav(),
    });
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe("stt_not_configured");
  });

  it("transcrit un WAV et transmet la langue", async () => {
    const stt = new RecordingSTT();
    app = buildApp({ config: config(), llm: null, stt, tts: null });
    const res = await app.inject({
      method: "POST",
      url: "/voice/transcribe?language=en-US",
      headers: { "content-type": "audio/wav" },
      payload: wav(100),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ text: "Cédric, challenge-nous." });
    expect(stt.received).toBe(104);
    expect(stt.language).toBe("en-US");
  });

  it("refuse un corps vide", async () => {
    app = buildApp({ config: config(), llm: null, stt: new FakeSTTProvider(), tts: null });
    const res = await app.inject({
      method: "POST",
      url: "/voice/transcribe",
      headers: { "content-type": "audio/wav" },
      payload: Buffer.alloc(0),
    });
    expect(res.statusCode).toBe(400);
  });

  it("refuse un segment audio trop volumineux", async () => {
    app = buildApp({ config: config(), llm: null, stt: new FakeSTTProvider(), tts: null });
    const res = await app.inject({
      method: "POST",
      url: "/voice/transcribe",
      headers: { "content-type": "audio/wav" },
      payload: wav(5000),
    });
    expect(res.statusCode).toBe(413);
  });

  it("ne divulgue pas le détail d'une erreur fournisseur", async () => {
    app = buildApp({ config: config(), llm: null, stt: new BrokenSTT(), tts: null });
    const res = await app.inject({
      method: "POST",
      url: "/voice/transcribe",
      headers: { "content-type": "audio/wav" },
      payload: wav(),
    });
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain("secret-xyz");
  });
});

describe("POST /voice/synthesize", () => {
  it("renvoie 503 sans fournisseur TTS", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: null });
    const res = await app.inject({ method: "POST", url: "/voice/synthesize", payload: { text: "Bonjour" } });
    expect(res.statusCode).toBe(503);
  });

  it("renvoie de l'audio MP3 pour un texte", async () => {
    app = buildApp({ config: config(), llm: null, stt: null, tts: new FakeTTSProvider() });
    const res = await app.inject({ method: "POST", url: "/voice/synthesize", payload: { text: "Bonjour" } });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("audio/mpeg");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toBe("Bonjour");
  });

  it("refuse un texte vide ou trop long", async () => {
    app = buildApp({ config: config({ MAX_TTS_CHARS: "10" }), llm: null, stt: null, tts: new FakeTTSProvider() });
    const empty = await app.inject({ method: "POST", url: "/voice/synthesize", payload: { text: "" } });
    const long = await app.inject({
      method: "POST",
      url: "/voice/synthesize",
      payload: { text: "x".repeat(50) },
    });
    expect(empty.statusCode).toBe(400);
    expect(long.statusCode).toBe(400);
  });
});

describe("santé et résolution des voix", () => {
  it("expose l'état voix sans secrets", async () => {
    app = buildApp({ config: config({ AZURE_SPEECH_KEY: "azure-secret" }), llm: null, stt: new FakeSTTProvider(), tts: new FakeTTSProvider() });
    const res = await app.inject({ method: "GET", url: "/health" });
    const body = res.json();
    expect(body.voice.stt).toMatchObject({ provider: "azure", ready: true });
    expect(body.voice.tts).toMatchObject({ provider: "azure", ready: true, voice: "fr-FR-HenriNeural" });
    expect(res.body).not.toContain("azure-secret");
  });

  it("bascule les voix sur OpenAI quand seule sa clé est présente", () => {
    const voice = resolveVoice(loadConfig({ DATABASE_PATH: ":memory:", OPENAI_API_KEY: "o" }));
    expect(voice.stt).toBe("openai");
    expect(voice.tts).toBe("openai");
    expect(voice.ttsVoice).toBe("onyx");
  });

  it("préfère Azure quand ses identifiants sont complets", () => {
    const voice = resolveVoice(loadConfig({ DATABASE_PATH: ":memory:", OPENAI_API_KEY: "o", AZURE_SPEECH_KEY: "a", AZURE_SPEECH_REGION: "r" }));
    expect(voice.stt).toBe("azure");
    expect(voice.ttsVoice).toBe("fr-FR-HenriNeural");
  });
});
