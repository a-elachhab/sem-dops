import OpenAI from "openai";
import type { LLMProvider, LLMRequest } from "../interfaces.js";

/** Sous-ensemble du client OpenAI utilisé, pour pouvoir le remplacer dans les tests. */
export interface OpenAILike {
  chat: {
    completions: {
      create(
        body: Record<string, unknown>,
        options?: { signal?: AbortSignal },
      ): Promise<AsyncIterable<OpenAIChunk>>;
    };
  };
}

interface OpenAIChunk {
  choices: { delta?: { content?: string | null } }[];
}

export interface OpenAIProviderOptions {
  apiKey: string;
  model: string;
  client?: OpenAILike;
}

export class OpenAIProvider implements LLMProvider {
  readonly name = "openai";
  private readonly client: OpenAILike;
  private readonly model: string;

  constructor(options: OpenAIProviderOptions) {
    this.model = options.model;
    this.client =
      options.client ?? (new OpenAI({ apiKey: options.apiKey }) as unknown as OpenAILike);
  }

  async *stream(request: LLMRequest): AsyncIterable<string> {
    const stream = await this.client.chat.completions.create(
      {
        model: request.model ?? this.model,
        stream: true,
        max_completion_tokens: request.maxTokens ?? 1024,
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        messages: [{ role: "system", content: request.system }, ...request.messages],
      },
      { signal: request.signal },
    );

    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content;
      if (text) yield text;
    }
  }
}
