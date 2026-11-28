import Fastify, { type FastifyInstance } from "fastify";
import multipart from "@fastify/multipart";
import {
  createLLMProvider,
  createSTTProvider,
  createTTSProvider,
  type LLMProvider,
  type STTProvider,
  type TTSProvider,
} from "@semagent/providers";
import { missingProviderKeys, resolveLLM, resolveVoice, type AppConfig } from "./config.js";
import { openDatabase, type Database } from "./db/database.js";
import { DocumentStore } from "./db/documentStore.js";
import { SessionStore } from "./db/sessionStore.js";
import { WorkshopStore } from "./db/workshopStore.js";
import { registerAgentRoutes } from "./routes/agent.js";
import { registerDocumentRoutes } from "./routes/documents.js";
import { registerLibraryRoutes } from "./routes/library.js";
import { registerVoiceRoutes } from "./routes/voice.js";

export const APP_VERSION = "0.5.0";

/** Documents importés mais jamais rattachés à un atelier, purgés au démarrage après ce délai. */
const ORPHAN_DOCUMENT_TTL_MS = 24 * 60 * 60 * 1000;

/** Fréquence de contrôle des sessions inactives. */
const IDLE_SWEEP_INTERVAL_MS = 60 * 1000;

export interface BuildAppOptions {
  config: AppConfig;
  logger?: boolean;
  /** Base déjà ouverte (tests). Par défaut : fichier indiqué par DATABASE_PATH. */
  db?: Database;
  /** Fournisseurs injectables (tests). `null` = indisponible ; absent = construit depuis la configuration. */
  llm?: LLMProvider | null;
  stt?: STTProvider | null;
  tts?: TTSProvider | null;
}

/**
 * Construit l'application HTTP. Ne démarre pas l'écoute : ce qui permet de la tester
 * avec `app.inject()` sans ouvrir de port.
 */
export function buildApp({ config, logger = false, db, llm, stt, tts }: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger: logger ? { level: config.LOG_LEVEL } : false,
    // Marge au-dessus de la plus grande charge utile (document ou segment audio).
    bodyLimit: Math.max(config.MAX_DOCUMENT_BYTES, config.MAX_AUDIO_BYTES) + 1024 * 1024,
  });

  const database = db ?? openDatabase(config.DATABASE_PATH);

  const documents = new DocumentStore(database);
  const workshops = new WorkshopStore(database, documents);
  const sessions = new SessionStore(database);
  documents.removeUnattachedBefore(new Date(Date.now() - ORPHAN_DOCUMENT_TTL_MS).toISOString());

  // Fermeture automatique des sessions oubliées (délai SESSION_IDLE_TIMEOUT_MIN).
  const idleMs = config.SESSION_IDLE_TIMEOUT_MIN * 60 * 1000;
  const closeIdleSessions = () => sessions.closeIdle(new Date(Date.now() - idleMs).toISOString());
  closeIdleSessions();
  const sweeper = setInterval(closeIdleSessions, IDLE_SWEEP_INTERVAL_MS);
  sweeper.unref();

  app.addHook("onClose", async () => {
    clearInterval(sweeper);
    database.close();
  });

  // En-têtes de sécurité minimaux : pas de sniffing, pas d'intégration dans un cadre, pas de fuite de referrer.
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    return payload;
  });

  const resolved = resolveLLM(config);
  const voice = resolveVoice(config);
  const voiceConfig = {
    stt: voice.stt,
    tts: voice.tts,
    azure: voice.azure,
    openai: voice.openai,
    ttsVoice: voice.ttsVoice,
  };

  const llmProvider =
    llm !== undefined
      ? llm
      : createLLMProvider({ provider: resolved.provider, apiKey: resolved.apiKey, model: resolved.model });
  const sttProvider = stt !== undefined ? stt : createSTTProvider(voiceConfig);
  const ttsProvider = tts !== undefined ? tts : createTTSProvider(voiceConfig);

  app.register(multipart, {
    limits: { fileSize: config.MAX_DOCUMENT_BYTES, files: 1 },
  });

  app.get("/health", async () => {
    const missing = missingProviderKeys(config);
    return {
      status: missing.length === 0 ? "ok" : "degraded",
      version: APP_VERSION,
      providers: {
        llm: resolved.provider,
        stt: voice.stt,
        tts: voice.tts,
      },
      llm: {
        provider: resolved.provider,
        model: resolved.model,
        // Indique seulement si le moteur est prêt, jamais la clé.
        ready: llmProvider !== null,
      },
      voice: {
        stt: { provider: voice.stt, ready: sttProvider !== null, language: config.STT_LANGUAGE },
        tts: { provider: voice.tts, ready: ttsProvider !== null, voice: voice.ttsVoice },
      },
      // Noms des variables manquantes uniquement, jamais leurs valeurs.
      missingConfig: missing,
    };
  });

  registerAgentRoutes(app, {
    llm: llmProvider,
    documents,
    tokenBudget: config.LLM_CONTEXT_TOKEN_BUDGET,
    maxOutputTokens: config.LLM_MAX_OUTPUT_TOKENS,
    temperature: config.LLM_TEMPERATURE,
  });
  registerDocumentRoutes(app, { documents, maxBytes: config.MAX_DOCUMENT_BYTES });
  registerLibraryRoutes(app, { workshops, sessions });
  registerVoiceRoutes(app, {
    stt: sttProvider,
    tts: ttsProvider,
    ttsVoice: voice.ttsVoice,
    ttsInstructions: config.OPENAI_TTS_INSTRUCTIONS,
    language: config.STT_LANGUAGE,
    sttPrompt: config.STT_PROMPT,
    maxAudioBytes: config.MAX_AUDIO_BYTES,
    maxTtsChars: config.MAX_TTS_CHARS,
  });

  return app;
}
