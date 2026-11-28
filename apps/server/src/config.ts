import { z } from "zod";

/**
 * Configuration validée au démarrage. Une variable manquante ou invalide
 * fait échouer le serveur immédiatement, plutôt qu'en pleine session d'atelier.
 */
const envSchema = z.object({
  SERVER_HOST: z.string().default("127.0.0.1"),
  SERVER_PORT: z.coerce.number().int().positive().default(3001),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DATABASE_PATH: z.string().default("./data/semagent.sqlite"),

  // Si LLM_PROVIDER n'est pas défini : Anthropic si ANTHROPIC_API_KEY est présente,
  // sinon OpenAI si OPENAI_API_KEY est présente.
  LLM_PROVIDER: z.enum(["anthropic", "openai"]).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().default("claude-sonnet-5-5"),
  LLM_FAST_MODEL: z.string().default("claude-haiku-5-5"),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default("gpt-4.1"),
  OPENAI_FAST_MODEL: z.string().default("gpt-4.1-mini"),

  // Voix : si vide, Azure quand ses identifiants sont présents, sinon OpenAI si sa clé l'est.
  STT_PROVIDER: z.enum(["azure", "openai"]).optional(),
  STT_LANGUAGE: z.string().default("fr-FR"),
  // Indice de vocabulaire pour la transcription : le prénom de l'agent doit être reconnu.
  STT_PROMPT: z.string().max(500).default("Réunion de travail en français. Cédric est l'expert IA de la table."),
  AZURE_SPEECH_KEY: z.string().optional(),
  AZURE_SPEECH_REGION: z.string().optional(),
  TTS_PROVIDER: z.enum(["azure", "openai"]).optional(),
  TTS_VOICE: z.string().default("fr-FR-HenriNeural"),
  OPENAI_STT_MODEL: z.string().default("gpt-4o-transcribe"),
  OPENAI_TTS_MODEL: z.string().default("gpt-4o-mini-tts"),
  OPENAI_TTS_VOICE: z.string().default("onyx"),
  OPENAI_TTS_INSTRUCTIONS: z
    .string()
    .default("Parle en français, d'une voix naturelle et chaleureuse, comme un expert qui échange avec une équipe. Rythme conversationnel, pauses courtes, sans ton de lecture."),

  LLM_CONTEXT_TOKEN_BUDGET: z.coerce.number().int().positive().default(12000),
  LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(600),
  // Basse température : moins d'improvisation, donc moins de risque d'invention.
  LLM_TEMPERATURE: z.coerce.number().min(0).max(1).default(0.3),
  MAX_DOCUMENT_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  MAX_AUDIO_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  MAX_TTS_CHARS: z.coerce.number().int().positive().default(1500),
  SESSION_IDLE_TIMEOUT_MIN: z.coerce.number().int().positive().default(60),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // Une variable définie mais vide (ex. 'LLM_PROVIDER=' dans .env) est traitée comme absente.
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = envSchema.safeParse(cleaned);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  - ${i.path.join(".")}: ${i.message}`)
      .join("\n");
    throw new Error(`Configuration invalide :\n${details}`);
  }
  return parsed.data;
}

export interface ResolvedLLM {
  provider: "anthropic" | "openai";
  model: string;
  apiKey?: string;
}

/** Fournisseur et modèle effectivement utilisés, selon la configuration. */
export function resolveLLM(config: AppConfig): ResolvedLLM {
  const provider =
    config.LLM_PROVIDER ??
    (config.ANTHROPIC_API_KEY ? "anthropic" : config.OPENAI_API_KEY ? "openai" : "anthropic");

  if (provider === "openai") {
    return { provider, model: config.OPENAI_MODEL, apiKey: config.OPENAI_API_KEY };
  }
  return { provider, model: config.LLM_MODEL, apiKey: config.ANTHROPIC_API_KEY };
}

export interface ResolvedVoice {
  stt: "azure" | "openai";
  tts: "azure" | "openai";
  /** Voix envoyée au fournisseur TTS retenu. */
  ttsVoice: string;
  azure: { key?: string; region?: string };
  openai: { apiKey?: string; sttModel: string; ttsModel: string };
}

const hasAzure = (c: AppConfig) => Boolean(c.AZURE_SPEECH_KEY && c.AZURE_SPEECH_REGION);

export function resolveVoice(config: AppConfig): ResolvedVoice {
  const fallback = hasAzure(config) || !config.OPENAI_API_KEY ? "azure" : "openai";
  const stt = config.STT_PROVIDER ?? fallback;
  const tts = config.TTS_PROVIDER ?? fallback;
  return {
    stt,
    tts,
    ttsVoice: tts === "openai" ? config.OPENAI_TTS_VOICE : config.TTS_VOICE,
    azure: { key: config.AZURE_SPEECH_KEY, region: config.AZURE_SPEECH_REGION },
    openai: {
      apiKey: config.OPENAI_API_KEY,
      sttModel: config.OPENAI_STT_MODEL,
      ttsModel: config.OPENAI_TTS_MODEL,
    },
  };
}

/** Liste les clés requises selon les fournisseurs choisis (sans jamais afficher leur valeur). */
export function missingProviderKeys(config: AppConfig): string[] {
  const missing: string[] = [];
  const llm = resolveLLM(config);
  if (!llm.apiKey) {
    missing.push(llm.provider === "openai" ? "OPENAI_API_KEY" : "ANTHROPIC_API_KEY");
  }
  const voice = resolveVoice(config);
  const needsAzure = voice.stt === "azure" || voice.tts === "azure";
  const needsOpenAI = voice.stt === "openai" || voice.tts === "openai";
  if (needsAzure) {
    if (!config.AZURE_SPEECH_KEY) missing.push("AZURE_SPEECH_KEY");
    if (!config.AZURE_SPEECH_REGION) missing.push("AZURE_SPEECH_REGION");
  }
  if (needsOpenAI && !config.OPENAI_API_KEY) missing.push("OPENAI_API_KEY");
  return missing;
}
