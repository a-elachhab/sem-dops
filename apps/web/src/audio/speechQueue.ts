import { flushRemainder, takeSentences } from "./sentences";

export interface SpeechDeps {
  /** Produit l'audio d'un fragment (appel serveur /voice/synthesize). */
  synthesize: (text: string, signal: AbortSignal) => Promise<Blob>;
  /** Joue l'audio ; résout à la fin, rejette en cas d'échec. */
  play: (audio: Blob, signal: AbortSignal) => Promise<void>;
  onStart: () => void;
  onEnd: () => void;
  onError?: (message: string) => void;
  /** Longueur minimale des phrases suivantes. */
  minChars?: number;
  /** Longueur minimale de la toute première phrase : plus court, pour parler plus tôt. */
  firstMinChars?: number;
}

interface Task {
  text: string;
  audio?: Promise<Blob | null>;
}

/**
 * File de lecture pipelinée :
 *  - la première phrase part dès qu'elle est complète (latence minimale) ;
 *  - la phrase suivante est synthétisée pendant la lecture de la courante (pas de silence entre phrases) ;
 *  - `stop()` coupe tout immédiatement : lecture, synthèses en cours, phrases en attente.
 */
export class SpeechQueue {
  private buffer = "";
  private tasks: Task[] = [];
  private controller = new AbortController();
  private running = false;
  private finished = false;
  private active = false;
  private emitted = 0;

  constructor(private readonly deps: SpeechDeps) {}

  /** Ajoute un fragment de texte reçu du streaming. */
  feed(chunk: string): void {
    if (this.controller.signal.aborted) return;
    this.buffer += chunk;
    const min = this.emitted === 0 ? (this.deps.firstMinChars ?? this.deps.minChars) : this.deps.minChars;
    const { sentences, rest } = takeSentences(this.buffer, min);
    this.buffer = rest;
    this.emitted += sentences.length;
    for (const sentence of sentences) this.tasks.push({ text: sentence });
    this.run();
  }

  /** Fin de la réponse : lit ce qui reste dans le tampon. */
  finish(): void {
    if (this.controller.signal.aborted) return;
    const last = flushRemainder(this.buffer);
    this.buffer = "";
    if (last) this.tasks.push({ text: last });
    this.finished = true;
    this.run();
  }

  /** Coupe immédiatement la lecture et annule les synthèses en cours. */
  stop(): void {
    this.controller.abort();
    this.tasks = [];
    this.buffer = "";
    if (this.active) {
      this.active = false;
      this.deps.onEnd();
    }
  }

  /** Vrai tant qu'il reste du texte à lire ou à synthétiser. */
  get isBusy(): boolean {
    return this.running || this.tasks.length > 0 || this.buffer.length > 0;
  }

  private run(): void {
    if (this.controller.signal.aborted) return;
    if (this.running) {
      this.prefetch();
      return;
    }
    this.running = true;
    void this.playLoop();
  }

  private async playLoop(): Promise<void> {
    const signal = this.controller.signal;
    try {
      while (!signal.aborted) {
        const head = this.tasks.shift();
        if (!head) break;
        const audioPromise = this.start(head);
        this.prefetch();
        const audio = await audioPromise;
        if (signal.aborted) break;
        if (!audio) continue;
        if (!this.active) {
          this.active = true;
          this.deps.onStart();
        }
        try {
          await this.deps.play(audio, signal);
        } catch (error: unknown) {
          if (!signal.aborted) this.reportError(error, "Lecture vocale impossible");
        }
      }
    } finally {
      this.running = false;
    }
    if (!signal.aborted && this.finished && this.tasks.length === 0 && this.active) {
      this.active = false;
      this.deps.onEnd();
    }
  }

  /** Lance la synthèse d'une phrase une seule fois. Une erreur ne casse pas la file. */
  private start(task: Task): Promise<Blob | null> {
    if (!task.audio) {
      const signal = this.controller.signal;
      task.audio = this.deps.synthesize(task.text, signal).catch((error: unknown) => {
        if (!signal.aborted) this.reportError(error, "Synthèse vocale impossible");
        return null;
      });
    }
    return task.audio;
  }

  /** Synthétise la phrase suivante pendant la lecture de la courante. */
  private prefetch(): void {
    const next = this.tasks[0];
    if (next) this.start(next);
  }

  private reportError(error: unknown, fallback: string): void {
    this.deps.onError?.(error instanceof Error ? error.message : fallback);
  }
}
