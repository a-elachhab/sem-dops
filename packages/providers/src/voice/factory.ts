import type { STTProvider, TTSProvider } from "../interfaces.js";
import { AzureSTTProvider, AzureTTSProvider, type FetchLike } from "./azure.js";
import { OpenAISTTProvider, OpenAITTSProvider } from "./openai.js";

export type VoiceProviderName = "azure" | "openai";

export interface VoiceProviderConfig {
  stt: VoiceProviderName;
  tts: VoiceProviderName;
  azure: { key?: string; region?: string };
  openai: { apiKey?: string; sttModel: string; ttsModel: string };
  ttsVoice: string;
  fetchImpl?: FetchLike;
}

/** Renvoie `null` quand les identifiants manquent : jamais d'appel réseau sans clé. */
export function createSTTProvider(config: VoiceProviderConfig): STTProvider | null {
  if (config.stt === "azure") {
    const { key, region } = config.azure;
    if (!key || !region) return null;
    return new AzureSTTProvider({ key, region, fetchImpl: config.fetchImpl });
  }
  if (!config.openai.apiKey) return null;
  return new OpenAISTTProvider({
    apiKey: config.openai.apiKey,
    sttModel: config.openai.sttModel,
    ttsModel: config.openai.ttsModel,
  });
}

export function createTTSProvider(config: VoiceProviderConfig): TTSProvider | null {
  if (config.tts === "azure") {
    const { key, region } = config.azure;
    if (!key || !region) return null;
    return new AzureTTSProvider({ key, region, fetchImpl: config.fetchImpl });
  }
  if (!config.openai.apiKey) return null;
  return new OpenAITTSProvider({
    apiKey: config.openai.apiKey,
    sttModel: config.openai.sttModel,
    ttsModel: config.openai.ttsModel,
  });
}
