import Anthropic from "@anthropic-ai/sdk";
import type { LLMProvider, LLMRequest } from "../interfaces.js";

/** Sous-ensemble du client Anthropic utilisé, pour pouvoir le remplacer dans les tests. */
export interface AnthropicLike {
  messages: {
    stream(
      body: Record<string, unknown>,
      options?: { signal?: AbortSignal },
    ): AsyncIterable<AnthropicStreamEvent>;
  };
}

type AnthropicStreamEvent =
  | { type: "content_block_delta"; delta: { type: string; text?: string } }
  | { type: string };

export interface AnthropicProviderOptions {
  apiKey: string;
  model: string;
  client?: AnthropicLike;
}

export class AnthropicProvider implements LLMProvider {
  readonly name = "anthropic";
  private readonly client: AnthropicLike;
  private readonly model: string;

  constructor(options: AnthropicProviderOptions) {
    this.model = options.model;
    this.client =
      options.client ?? (new Anthropic({ apiKey: options.apiKey }) as unknown as AnthropicLike);
  }

  async *stream(request: LLMRequest): AsyncIterable<string> {
    const events = this.client.messages.stream(
      {
        model: request.model ?? this.model,
        max_tokens: request.maxTokens ?? 1024,
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        system: request.system,
        messages: request.messages,
      },
      { signal: request.signal },
    );

    for await (const event of events) {
      if (
        event.type === "content_block_delta" &&
        "delta" in event &&
        event.delta.type === "text_delta" &&
        typeof event.delta.text === "string"
      ) {
        yield event.delta.text;
      }
    }
  }
}
