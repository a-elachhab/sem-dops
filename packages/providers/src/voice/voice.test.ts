import { describe, expect, it } from "vitest";
import { AzureSTTProvider, AzureTTSProvider, escapeXml } from "./azure.js";
import { OpenAISTTProvider, OpenAITTSProvider, type OpenAIAudioLike } from "./openai.js";
import { createSTTProvider, createTTSProvider } from "./factory.js";

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iter) out.push(item);
  return out;
}

async function* bytes(...parts: number[][]): AsyncIterable<Uint8Array> {
  for (const p of parts) yield new Uint8Array(p);
}

describe("AzureSTTProvider", () => {
  it("envoie le WAV à la bonne région et renvoie le texte reconnu", async () => {
    let url = "";
    let init: RequestInit | undefined;
    const provider = new AzureSTTProvider({
      key: "secret-key",
      region: "westeurope",
      fetchImpl: async (u, i) => {
        url = u;
        init = i;
        return new Response(JSON.stringify({ RecognitionStatus: "Success", DisplayText: "Bonjour Cédric." }));
      },
    });

    const events = await collect(provider.transcribe(bytes([1, 2], [3]), { language: "fr-FR" }));
    expect(events).toEqual([{ type: "final", text: "Bonjour Cédric." }]);
    expect(url).toContain("https://westeurope.stt.speech.microsoft.com");
    expect(url).toContain("language=fr-FR");
    expect((init?.headers as Record<string, string>)["Ocp-Apim-Subscription-Key"]).toBe("secret-key");
    expect(init?.body).toBeInstanceOf(Blob);
    expect((init?.body as Blob).size).toBe(3);
  });

  it("renvoie un texte vide sur NoMatch (silence) sans erreur", async () => {
    const provider = new AzureSTTProvider({
      key: "k",
      region: "r",
      fetchImpl: async () => new Response(JSON.stringify({ RecognitionStatus: "NoMatch" })),
    });
    const events = await collect(provider.transcribe(bytes([0]), { language: "fr-FR" }));
    expect(events).toEqual([{ type: "final", text: "" }]);
  });

  it("lève une erreur sur un statut HTTP en échec, sans inclure la clé", async () => {
    const provider = new AzureSTTProvider({
      key: "secret-key",
      region: "r",
      fetchImpl: async () => new Response("forbidden", { status: 401 }),
    });
    const error = await collect(provider.transcribe(bytes([0]), { language: "fr-FR" })).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("Azure STT HTTP 401");
    expect((error as Error).message).not.toContain("secret-key");
  });
});

describe("AzureTTSProvider", () => {
  it("construit un SSML échappé et renvoie l'audio", async () => {
    let body = "";
    const provider = new AzureTTSProvider({
      key: "k",
      region: "westeurope",
      fetchImpl: async (_u, init) => {
        body = String(init?.body);
        return new Response(new Uint8Array([9, 8, 7]));
      },
    });
    const chunks = await collect(
      provider.synthesize("Risque <critique> & coûts", { voiceId: "fr-FR-HenriNeural" }),
    );
    expect(chunks).toHaveLength(1);
    expect(Array.from(chunks[0] ?? [])).toEqual([9, 8, 7]);
    expect(body).toContain('xml:lang="fr-FR"');
    expect(body).toContain('name="fr-FR-HenriNeural"');
    expect(body).toContain("Risque &lt;critique&gt; &amp; coûts");
    expect(body).not.toContain("<critique>");
  });

  it("échappe les caractères spéciaux XML", () => {
    expect(escapeXml(`a&b<c>"d"'e'`)).toBe("a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;");
  });
});

describe("OpenAI voice providers", () => {
  it("transcrit via le modèle configuré, en code langue court", async () => {
    let received: Record<string, unknown> | undefined;
    const client: OpenAIAudioLike = {
      audio: {
        transcriptions: {
          create: async (body) => {
            received = body;
            return { text: "  Bonjour  " };
          },
        },
        speech: { create: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }) },
      },
    };
    const provider = new OpenAISTTProvider({ apiKey: "k", sttModel: "gpt-4o-transcribe", ttsModel: "x", client });
    const events = await collect(provider.transcribe(bytes([1]), { language: "fr-FR" }));
    expect(events).toEqual([{ type: "final", text: "Bonjour" }]);
    expect(received).toMatchObject({ model: "gpt-4o-transcribe", language: "fr" });
  });

  it("synthétise en MP3 avec la voix demandée", async () => {
    let received: Record<string, unknown> | undefined;
    const client: OpenAIAudioLike = {
      audio: {
        transcriptions: { create: async () => ({ text: "" }) },
        speech: {
          create: async (body) => {
            received = body;
            return { arrayBuffer: async () => new Uint8Array([1, 2]).buffer };
          },
        },
      },
    };
    const provider = new OpenAITTSProvider({ apiKey: "k", sttModel: "s", ttsModel: "gpt-4o-mini-tts", client });
    const chunks = await collect(provider.synthesize("Salut", { voiceId: "onyx" }));
    expect(Array.from(chunks[0] ?? [])).toEqual([1, 2]);
    expect(received).toMatchObject({ model: "gpt-4o-mini-tts", voice: "onyx", input: "Salut", response_format: "mp3" });
  });
});

describe("factories voix", () => {
  const base = {
    stt: "azure" as const,
    tts: "azure" as const,
    azure: {},
    openai: { sttModel: "s", ttsModel: "t" },
    ttsVoice: "fr-FR-HenriNeural",
  };

  it("ne crée aucun fournisseur sans identifiants", () => {
    expect(createSTTProvider(base)).toBeNull();
    expect(createTTSProvider(base)).toBeNull();
  });

  it("crée les fournisseurs Azure quand clé et région sont présentes", () => {
    const config = { ...base, azure: { key: "k", region: "westeurope" } };
    expect(createSTTProvider(config)?.name).toBe("azure");
    expect(createTTSProvider(config)?.name).toBe("azure");
  });

  it("crée les fournisseurs OpenAI quand la clé est présente", () => {
    const config = { ...base, stt: "openai" as const, tts: "openai" as const, openai: { apiKey: "k", sttModel: "s", ttsModel: "t" } };
    expect(createSTTProvider(config)?.name).toBe("openai");
    expect(createTTSProvider(config)?.name).toBe("openai");
  });
});

describe("style de la voix OpenAI", () => {
  it("transmet les instructions de style à la synthèse", async () => {
    let received: Record<string, unknown> | undefined;
    const client: OpenAIAudioLike = {
      audio: {
        transcriptions: { create: async () => ({ text: "" }) },
        speech: {
          create: async (body) => {
            received = body;
            return { arrayBuffer: async () => new ArrayBuffer(0) };
          },
        },
      },
    };
    const provider = new OpenAITTSProvider({ apiKey: "k", sttModel: "s", ttsModel: "t", client });
    await collect(provider.synthesize("Bonjour", { voiceId: "onyx", instructions: "Ton chaleureux" }));
    expect(received).toMatchObject({ instructions: "Ton chaleureux" });
  });
});

describe("indice de vocabulaire de transcription", () => {
  it("transmet le prompt de vocabulaire à OpenAI", async () => {
    let received: Record<string, unknown> | undefined;
    const client: OpenAIAudioLike = {
      audio: {
        transcriptions: {
          create: async (body) => {
            received = body;
            return { text: "" };
          },
        },
        speech: { create: async () => ({ arrayBuffer: async () => new ArrayBuffer(0) }) },
      },
    };
    const provider = new OpenAISTTProvider({ apiKey: "k", sttModel: "m", ttsModel: "t", client });
    await collect(provider.transcribe(bytes([1]), { language: "fr-FR", prompt: "Cédric" }));
    expect(received).toMatchObject({ prompt: "Cédric" });
  });
});
