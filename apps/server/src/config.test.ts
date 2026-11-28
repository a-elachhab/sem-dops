import { describe, expect, it } from "vitest";
import { loadConfig, missingProviderKeys, resolveLLM, resolveVoice } from "./config.js";

describe("loadConfig", () => {
  it("applique les valeurs par défaut", () => {
    const config = loadConfig({});
    expect(config.SERVER_PORT).toBe(3001);
    expect(config.LLM_MODEL).toBe("claude-sonnet-5-5");
    expect(config.LLM_FAST_MODEL).toBe("claude-haiku-5-5");
    expect(resolveVoice(config).stt).toBe("azure");
    expect(resolveVoice(config).tts).toBe("azure");
  });

  it("convertit les nombres depuis les chaînes d'environnement", () => {
    const config = loadConfig({ SERVER_PORT: "4000", LLM_CONTEXT_TOKEN_BUDGET: "8000" });
    expect(config.SERVER_PORT).toBe(4000);
    expect(config.LLM_CONTEXT_TOKEN_BUDGET).toBe(8000);
  });

  it("rejette un fournisseur inconnu avec un message explicite", () => {
    expect(() => loadConfig({ STT_PROVIDER: "inconnu" })).toThrow(/STT_PROVIDER/);
  });

  it("rejette un port invalide", () => {
    expect(() => loadConfig({ SERVER_PORT: "abc" })).toThrow(/SERVER_PORT/);
  });
});

describe("missingProviderKeys", () => {
  it("signale les clés absentes sans jamais exposer de valeur", () => {
    const config = loadConfig({ ANTHROPIC_API_KEY: "sk-secret-value" });
    const missing = missingProviderKeys(config);
    expect(missing).toEqual(["AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION"]);
    expect(missing.join(" ")).not.toContain("sk-secret-value");
  });

  it("ne signale rien quand la configuration est complète", () => {
    const config = loadConfig({
      ANTHROPIC_API_KEY: "a",
      AZURE_SPEECH_KEY: "b",
      AZURE_SPEECH_REGION: "westeurope",
    });
    expect(missingProviderKeys(config)).toEqual([]);
  });
});

describe("resolveLLM", () => {
  it("choisit Anthropic si sa clé est présente", () => {
    const llm = resolveLLM(loadConfig({ ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "b" }));
    expect(llm).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5" });
  });

  it("bascule sur OpenAI quand seule sa clé est présente", () => {
    const llm = resolveLLM(loadConfig({ OPENAI_API_KEY: "b" }));
    expect(llm).toMatchObject({ provider: "openai", model: "gpt-4.1", apiKey: "b" });
  });

  it("respecte LLM_PROVIDER explicite même si l'autre clé existe", () => {
    const llm = resolveLLM(loadConfig({ LLM_PROVIDER: "openai", ANTHROPIC_API_KEY: "a" }));
    expect(llm.provider).toBe("openai");
    expect(llm.apiKey).toBeUndefined();
  });

  it("signale la bonne clé manquante selon le fournisseur", () => {
    expect(missingProviderKeys(loadConfig({ LLM_PROVIDER: "openai" }))).toContain("OPENAI_API_KEY");
    expect(missingProviderKeys(loadConfig({ LLM_PROVIDER: "anthropic" }))).toContain("ANTHROPIC_API_KEY");
  });
});

describe("variables vides", () => {
  it("traite une variable vide comme absente (cas du modèle .env.example)", () => {
    const config = loadConfig({ LLM_PROVIDER: "", STT_PROVIDER: "", TTS_PROVIDER: "", OPENAI_API_KEY: "k" });
    expect(config.LLM_PROVIDER).toBeUndefined();
    expect(resolveLLM(config).provider).toBe("openai");
  });
});
