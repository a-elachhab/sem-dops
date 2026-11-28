import OpenAI, { toFile } from "openai";
import type { STTProvider, STTRequest, TranscriptEvent, TTSProvider, TTSRequest } from "../interfaces.js";

/** Sous-ensemble du client OpenAI audio, remplaçable dans les tests. */
export interface OpenAIAudioLike {
  audio: {
    transcriptions: {
      create(body: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<{ text: string }>;
    };
    speech: {
      create(body: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
    };
  };
}

export interface OpenAIVoiceOptions {
  apiKey: string;
  sttModel: string;
  ttsModel: string;
  client?: OpenAIAudioLike;
}

function makeClient(options: OpenAIVoiceOptions): OpenAIAudioLike {
  return options.client ?? (new OpenAI({ apiKey: options.apiKey }) as unknown as OpenAIAudioLike);
}

export class OpenAISTTProvider implements STTProvider {
  readonly name = "openai";
  private readonly client: OpenAIAudioLike;

  constructor(private readonly options: OpenAIVoiceOptions) {
    this.client = makeClient(options);
  }

  async *transcribe(
    audio: AsyncIterable<Uint8Array>,
    request: STTRequest,
  ): AsyncIterable<TranscriptEvent> {
    const parts: Uint8Array[] = [];
    for await (const part of audio) parts.push(part);
    const file = await toFile(Buffer.concat(parts), "utterance.wav", { type: "audio/wav" });

    const result = await this.client.audio.transcriptions.create(
      {
        file,
        model: this.options.sttModel,
        // Code langue court attendu par OpenAI (« fr », « en »).
        language: request.language.slice(0, 2),
        ...(request.prompt ? { prompt: request.prompt } : {}),
      },
      { signal: request.signal },
    );
    yield { type: "final", text: (result.text ?? "").trim() };
  }
}

export class OpenAITTSProvider implements TTSProvider {
  readonly name = "openai";
  private readonly client: OpenAIAudioLike;

  constructor(private readonly options: OpenAIVoiceOptions) {
    this.client = makeClient(options);
  }

  async *synthesize(text: string, request: TTSRequest): AsyncIterable<Uint8Array> {
    const response = await this.client.audio.speech.create(
      {
        model: this.options.ttsModel,
        voice: request.voiceId,
        input: text,
        response_format: "mp3",
        ...(request.instructions ? { instructions: request.instructions } : {}),
      },
      { signal: request.signal },
    );
    yield new Uint8Array(await response.arrayBuffer());
  }
}
