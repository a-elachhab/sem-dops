import type {
  LLMProvider,
  LLMRequest,
  STTProvider,
  STTRequest,
  TTSProvider,
  TTSRequest,
  TranscriptEvent,
} from "./interfaces.js";

/**
 * Implémentations de test déterministes. Utilisées par les tests unitaires et
 * par l'UI en phase 1, sans clé API ni réseau.
 */

export class FakeLLMProvider implements LLMProvider {
  readonly name = "fake-llm";
  constructor(private readonly reply: string = "Réponse de test.") {}

  async *stream(request: LLMRequest): AsyncIterable<string> {
    for (const word of this.reply.split(" ")) {
      if (request.signal?.aborted) return;
      yield word + " ";
    }
  }
}

export class FakeSTTProvider implements STTProvider {
  readonly name = "fake-stt";
  constructor(private readonly transcript: string = "Question de test") {}

  async *transcribe(
    audio: AsyncIterable<Uint8Array>,
    request: STTRequest,
  ): AsyncIterable<TranscriptEvent> {
    for await (const _chunk of audio) {
      if (request.signal?.aborted) return;
    }
    yield { type: "final", text: this.transcript };
  }
}

export class FakeTTSProvider implements TTSProvider {
  readonly name = "fake-tts";

  async *synthesize(text: string, request: TTSRequest): AsyncIterable<Uint8Array> {
    if (request.signal?.aborted) return;
    // Un octet par caractère : suffisant pour vérifier le flux dans les tests.
    yield new TextEncoder().encode(text);
  }
}
