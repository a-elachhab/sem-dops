/**
 * Contrats abstraits des fournisseurs. La logique métier ne dépend que de ces
 * interfaces : changer de LLM ou de fournisseur voix ne doit pas toucher au moteur d'agent.
 */

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface LLMRequest {
  system: string;
  messages: ChatMessage[];
  model?: string;
  maxTokens?: number;
  /** Annulation (interruption utilisateur, fermeture de session). */
  signal?: AbortSignal;
}

export interface LLMProvider {
  readonly name: string;
  /** Renvoie les fragments de texte au fil de la génération. */
  stream(request: LLMRequest): AsyncIterable<string>;
}

export type TranscriptEvent =
  | { type: "partial"; text: string }
  | { type: "final"; text: string };

export interface STTRequest {
  language: string;
  signal?: AbortSignal;
}

export interface STTProvider {
  readonly name: string;
  /** Transcrit un flux audio (PCM 16 kHz mono ou conteneur supporté). */
  transcribe(
    audio: AsyncIterable<Uint8Array>,
    request: STTRequest,
  ): AsyncIterable<TranscriptEvent>;
}

export interface TTSRequest {
  voiceId: string;
  signal?: AbortSignal;
}

export interface TTSProvider {
  readonly name: string;
  /** Produit de l'audio en streaming pour un fragment de texte. */
  synthesize(text: string, request: TTSRequest): AsyncIterable<Uint8Array>;
}
