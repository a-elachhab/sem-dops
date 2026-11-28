export interface VadOptions {
  /** Niveau RMS (0..1) au-dessus duquel on considère qu'il y a de la parole. */
  threshold: number;
  /** Durée minimale au-dessus du seuil pour démarrer un segment (évite les claquements). */
  minSpeechMs: number;
  /** Silence qui termine un segment. */
  endSilenceMs: number;
  /** Durée maximale d'un segment avant coupure forcée. */
  maxUtteranceMs: number;
}

export const DEFAULT_VAD: VadOptions = {
  threshold: 0.06,
  minSpeechMs: 250,
  endSilenceMs: 800,
  maxUtteranceMs: 20000,
};

export type VadEvent = "speech-start" | "speech-end" | null;

/**
 * Détection de parole par énergie (RMS). Simple, sans dépendance, suffisante pour un MVP en salle.
 * Limite connue : sensible au bruit de fond ; un VAD neuronal pourra remplacer cette classe.
 */
export class EnergyVad {
  private readonly options: VadOptions;
  private speaking = false;
  private aboveSince: number | null = null;
  private lastAbove = 0;
  private startedAt = 0;

  constructor(options: Partial<VadOptions> = {}) {
    this.options = { ...DEFAULT_VAD, ...options };
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  /** Alimente le détecteur avec un niveau et l'instant courant (ms). */
  feed(level: number, nowMs: number): VadEvent {
    const loud = level >= this.options.threshold;

    if (!this.speaking) {
      if (!loud) {
        this.aboveSince = null;
        return null;
      }
      this.aboveSince ??= nowMs;
      if (nowMs - this.aboveSince >= this.options.minSpeechMs) {
        this.speaking = true;
        this.startedAt = this.aboveSince;
        this.lastAbove = nowMs;
        return "speech-start";
      }
      return null;
    }

    if (loud) this.lastAbove = nowMs;
    const silentFor = nowMs - this.lastAbove;
    const tooLong = nowMs - this.startedAt >= this.options.maxUtteranceMs;
    if (silentFor >= this.options.endSilenceMs || tooLong) {
      this.reset();
      return "speech-end";
    }
    return null;
  }

  /** Remet le détecteur à zéro (par exemple pendant que l'agent parle). */
  reset(): void {
    this.speaking = false;
    this.aboveSince = null;
    this.lastAbove = 0;
    this.startedAt = 0;
  }
}
