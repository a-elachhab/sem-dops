import type { STTProvider, STTRequest, TranscriptEvent, TTSProvider, TTSRequest } from "../interfaces.js";

/**
 * Azure Speech via API REST (sans SDK) : pas de dépendance native, facile à tester.
 * Limite REST : 60 secondes d'audio par requête, suffisant pour un tour de parole.
 * L'audio est envoyé en WAV PCM 16 kHz mono (format produit par le navigateur).
 */

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AzureSpeechOptions {
  key: string;
  region: string;
  fetchImpl?: FetchLike;
}

export class AzureSTTProvider implements STTProvider {
  readonly name = "azure";
  private readonly fetch: FetchLike;

  constructor(private readonly options: AzureSpeechOptions) {
    this.fetch = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  async *transcribe(
    audio: AsyncIterable<Uint8Array>,
    request: STTRequest,
  ): AsyncIterable<TranscriptEvent> {
    const body = await collect(audio);
    const url =
      `https://${this.options.region}.stt.speech.microsoft.com` +
      `/speech/recognition/conversation/cognitiveservices/v1?language=${encodeURIComponent(request.language)}&format=simple`;

    const res = await this.fetch(url, {
      method: "POST",
      headers: {
        "Ocp-Apim-Subscription-Key": this.options.key,
        "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
        Accept: "application/json",
      },
      body: new Blob([body]),
      signal: request.signal,
    });
    if (!res.ok) throw new Error(`Azure STT HTTP ${res.status}`);

    const data = (await res.json()) as { RecognitionStatus?: string; DisplayText?: string };
    // NoMatch = silence ou bruit : ce n'est pas une erreur, simplement rien à transcrire.
    const text = data.RecognitionStatus === "Success" ? (data.DisplayText ?? "").trim() : "";
    yield { type: "final", text };
  }
}

export class AzureTTSProvider implements TTSProvider {
  readonly name = "azure";
  private readonly fetch: FetchLike;

  constructor(
    private readonly options: AzureSpeechOptions,
    private readonly outputFormat = "audio-24khz-96kbitrate-mono-mp3",
  ) {
    this.fetch = options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  async *synthesize(text: string, request: TTSRequest): AsyncIterable<Uint8Array> {
    const lang = request.voiceId.slice(0, 5) || "fr-FR";
    const ssml =
      `<speak version="1.0" xml:lang="${lang}"><voice name="${escapeXml(request.voiceId)}">` +
      `${escapeXml(text)}</voice></speak>`;

    const res = await this.fetch(
      `https://${this.options.region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": this.options.key,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": this.outputFormat,
          "User-Agent": "semagent-workshop",
        },
        body: ssml,
        signal: request.signal,
      },
    );
    if (!res.ok) throw new Error(`Azure TTS HTTP ${res.status}`);
    yield new Uint8Array(await res.arrayBuffer());
  }
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function collect(stream: AsyncIterable<Uint8Array>): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = [];
  let total = 0;
  for await (const part of stream) {
    parts.push(part);
    total += part.length;
  }
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
