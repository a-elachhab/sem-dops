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
  /** Température : basse pour limiter les inventions (défaut 0,3). */
  temperature?: number;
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
  /** Vocabulaire attendu (prénoms, thème) pour améliorer la reconnaissance. */
  prompt?: string;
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
  /** Consignes de style (ton, rythme) quand le fournisseur les accepte. */
  instructions?: string;
  signal?: AbortSignal;
}

export interface TTSProvider {
  readonly name: string;
  /** Produit de l'audio en streaming pour un fragment de texte. */
  synthesize(text: string, request: TTSRequest): AsyncIterable<Uint8Array>;
}
