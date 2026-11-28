import type { LLMProvider } from "../interfaces.js";
import { AnthropicProvider } from "./anthropic.js";
import { OpenAIProvider } from "./openai.js";

export type LLMProviderName = "anthropic" | "openai";

export interface LLMProviderConfig {
  provider: LLMProviderName;
  apiKey?: string;
  model: string;
}

/**
 * Crée le fournisseur LLM demandé. Renvoie `null` si la clé est absente :
 * le serveur reste utilisable (santé, documents) et signale l'indisponibilité du moteur.
 */
export function createLLMProvider(config: LLMProviderConfig): LLMProvider | null {
  if (!config.apiKey) return null;
  switch (config.provider) {
    case "anthropic":
      return new AnthropicProvider({ apiKey: config.apiKey, model: config.model });
    case "openai":
      return new OpenAIProvider({ apiKey: config.apiKey, model: config.model });
  }
}
