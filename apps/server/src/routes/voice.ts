import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { STTProvider, TTSProvider } from "@semagent/providers";

export interface VoiceRouteDeps {
  stt: STTProvider | null;
  tts: TTSProvider | null;
  ttsVoice: string;
  ttsInstructions: string;
  language: string;
  sttPrompt: string;
  maxAudioBytes: number;
  maxTtsChars: number;
}

const WAV_TYPES = ["audio/wav", "audio/x-wav", "audio/wave"];

/**
 * Transcription : le navigateur envoie un WAV PCM 16 kHz mono (corps binaire brut).
 * Synthèse : texte JSON → audio MP3.
 * L'audio n'est jamais journalisé ni conservé : il transite en mémoire puis est oublié.
 */
export function registerVoiceRoutes(app: FastifyInstance, deps: VoiceRouteDeps): void {
  app.addContentTypeParser(
    WAV_TYPES,
    { parseAs: "buffer", bodyLimit: deps.maxAudioBytes },
    (_request, body, done) => done(null, body),
  );

  app.post("/voice/transcribe", async (request, reply) => {
    if (!deps.stt) {
      return reply.code(503).send({
        error: "stt_not_configured",
        message: "La transcription vocale n'est pas configurée.",
      });
    }
    const audio = request.body;
    if (!Buffer.isBuffer(audio) || audio.length === 0) {
      return reply.code(400).send({ error: "invalid_audio", message: "Audio WAV attendu." });
    }

    const language = typeof request.query === "object" && request.query !== null && "language" in request.query
      ? String((request.query as Record<string, unknown>).language)
      : deps.language;

    try {
      let text = "";
      for await (const event of deps.stt.transcribe(singleChunk(audio), { language, prompt: deps.sttPrompt })) {
        if (event.type === "final") text = event.text;
      }
      return { text };
    } catch (error: unknown) {
      request.log.error({ err: error instanceof Error ? error.name : "UnknownError" }, "Échec transcription");
      return reply.code(502).send({ error: "stt_failed", message: "La transcription a échoué." });
    }
  });

  app.post("/voice/synthesize", async (request, reply) => {
    if (!deps.tts) {
      return reply.code(503).send({
        error: "tts_not_configured",
        message: "La synthèse vocale n'est pas configurée.",
      });
    }
    const parsed = z
      .object({ text: z.string().min(1).max(deps.maxTtsChars) })
      .safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_request", message: "Texte à lire invalide ou trop long." });
    }

    try {
      const parts: Uint8Array[] = [];
      for await (const chunk of deps.tts.synthesize(parsed.data.text, { voiceId: deps.ttsVoice, instructions: deps.ttsInstructions })) {
        parts.push(chunk);
      }
      return reply.type("audio/mpeg").header("Cache-Control", "no-store").send(Buffer.concat(parts));
    } catch (error: unknown) {
      request.log.error({ err: error instanceof Error ? error.name : "UnknownError" }, "Échec synthèse");
      return reply.code(502).send({ error: "tts_failed", message: "La synthèse vocale a échoué." });
    }
  });
}

async function* singleChunk(data: Buffer): AsyncIterable<Uint8Array> {
  yield new Uint8Array(data);
}
