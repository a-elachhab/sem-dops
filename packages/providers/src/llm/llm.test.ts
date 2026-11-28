import { describe, expect, it } from "vitest";
import { AnthropicProvider, type AnthropicLike } from "./anthropic.js";
import { OpenAIProvider, type OpenAILike } from "./openai.js";
import { createLLMProvider } from "./factory.js";

async function collect(iter: AsyncIterable<string>): Promise<string[]> {
  const out: string[] = [];
  for await (const item of iter) out.push(item);
  return out;
}

async function* events<T>(items: T[]): AsyncIterable<T> {
  for (const item of items) yield item;
}

describe("AnthropicProvider", () => {
  it("ne renvoie que les fragments de texte et transmet modèle, système et messages", async () => {
    let received: Record<string, unknown> | undefined;
    const client: AnthropicLike = {
      messages: {
        stream: (body) => {
          received = body;
          return events([
            { type: "message_start" },
            { type: "content_block_delta", delta: { type: "text_delta", text: "Bon" } },
            { type: "content_block_delta", delta: { type: "input_json_delta", text: "ignoré" } },
            { type: "content_block_delta", delta: { type: "text_delta", text: "jour" } },
            { type: "message_stop" },
          ]);
        },
      },
    };
    const provider = new AnthropicProvider({ apiKey: "x", model: "claude-test", client });
    const chunks = await collect(
      provider.stream({ system: "SYS", messages: [{ role: "user", content: "Salut" }] }),
    );

    expect(chunks).toEqual(["Bon", "jour"]);
    expect(received).toMatchObject({
      model: "claude-test",
      system: "SYS",
      messages: [{ role: "user", content: "Salut" }],
    });
  });

  it("transmet le signal d'annulation au SDK", async () => {
    let signalSeen: AbortSignal | undefined;
    const client: AnthropicLike = {
      messages: {
        stream: (_body, options) => {
          signalSeen = options?.signal;
          return events([]);
        },
      },
    };
    const controller = new AbortController();
    const provider = new AnthropicProvider({ apiKey: "x", model: "m", client });
    await collect(
      provider.stream({ system: "", messages: [], signal: controller.signal }),
    );
    expect(signalSeen).toBe(controller.signal);
  });
});

describe("OpenAIProvider", () => {
  it("place le système en premier message et renvoie le contenu des chunks", async () => {
    let received: Record<string, unknown> | undefined;
    const client: OpenAILike = {
      chat: {
        completions: {
          create: async (body) => {
            received = body;
            return events([
              { choices: [{ delta: { content: "Bon" } }] },
              { choices: [{ delta: {} }] },
              { choices: [{ delta: { content: null } }] },
              { choices: [{ delta: { content: "jour" } }] },
            ]);
          },
        },
      },
    };
    const provider = new OpenAIProvider({ apiKey: "x", model: "gpt-test", client });
    const chunks = await collect(
      provider.stream({ system: "SYS", messages: [{ role: "user", content: "Salut" }] }),
    );

    expect(chunks).toEqual(["Bon", "jour"]);
    expect(received).toMatchObject({
      model: "gpt-test",
      stream: true,
      messages: [
        { role: "system", content: "SYS" },
        { role: "user", content: "Salut" },
      ],
    });
  });
});

describe("createLLMProvider", () => {
  it("renvoie null sans clé, sans jamais tenter d'appel réseau", () => {
    expect(createLLMProvider({ provider: "openai", model: "m" })).toBeNull();
    expect(createLLMProvider({ provider: "anthropic", model: "m", apiKey: "" })).toBeNull();
  });

  it("instancie le bon fournisseur selon la configuration", () => {
    expect(createLLMProvider({ provider: "openai", model: "m", apiKey: "k" })?.name).toBe("openai");
    expect(createLLMProvider({ provider: "anthropic", model: "m", apiKey: "k" })?.name).toBe("anthropic");
  });
});

describe("réglages de génération", () => {
  it("transmet la température à Anthropic et à OpenAI", async () => {
    let anthropicBody: Record<string, unknown> | undefined;
    const anthropic = new AnthropicProvider({
      apiKey: "x",
      model: "m",
      client: {
        messages: {
          stream: (body) => {
            anthropicBody = body;
            return events([]);
          },
        },
      },
    });
    await collect(anthropic.stream({ system: "", messages: [], temperature: 0.2 }));
    expect(anthropicBody).toMatchObject({ temperature: 0.2 });

    let openaiBody: Record<string, unknown> | undefined;
    const openai = new OpenAIProvider({
      apiKey: "x",
      model: "m",
      client: {
        chat: {
          completions: {
            create: async (body) => {
              openaiBody = body;
              return events([]);
            },
          },
        },
      },
    });
    await collect(openai.stream({ system: "", messages: [], temperature: 0.2 }));
    expect(openaiBody).toMatchObject({ temperature: 0.2 });
  });

  it("n'envoie pas de température si elle n'est pas demandée", async () => {
    let body: Record<string, unknown> | undefined;
    const provider = new AnthropicProvider({
      apiKey: "x",
      model: "m",
      client: {
        messages: {
          stream: (b) => {
            body = b;
            return events([]);
          },
        },
      },
    });
    await collect(provider.stream({ system: "", messages: [] }));
    expect(body).not.toHaveProperty("temperature");
  });
});
