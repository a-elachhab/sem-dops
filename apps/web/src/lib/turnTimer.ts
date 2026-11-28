export interface TurnLatency {
  /** Fin de parole → transcription prête (ms). Null pour une question écrite. */
  transcriptMs: number | null;
  /** Envoi de la requête → premier fragment de texte (ms). */
  firstTokenMs: number | null;
  /** Point de départ → premier son audible (ms). Point de départ = fin de parole, ou envoi si saisie. */
  firstAudioMs: number | null;
}

export type Clock = () => number;

/**
 * Chronomètre d'un tour de parole. Pur et sans dépendance DOM : testable avec une horloge factice.
 *   fin de parole → transcription → requête → premier texte → premier son
 */
export class TurnTimer {
  private speechEndAt: number | null = null;
  private current: { transcriptMs: number | null; requestAt: number; firstTokenAt: number | null; firstAudioAt: number | null; startAt: number } | null = null;

  constructor(private readonly now: Clock = () => performance.now()) {}

  /** L'utilisateur a fini de parler : début d'un tour vocal. */
  markSpeechEnd(): void {
    this.speechEndAt = this.now();
  }

  /** Une requête part vers le moteur. Consomme le début de tour vocal s'il existe. */
  startRequest(): void {
    const requestAt = this.now();
    const speechEnd = this.speechEndAt;
    this.speechEndAt = null;
    this.current = {
      transcriptMs: speechEnd === null ? null : requestAt - speechEnd,
      requestAt,
      firstTokenAt: null,
      firstAudioAt: null,
      startAt: speechEnd ?? requestAt,
    };
  }

  markFirstToken(): void {
    if (this.current && this.current.firstTokenAt === null) this.current.firstTokenAt = this.now();
  }

  markFirstAudio(): void {
    if (this.current && this.current.firstAudioAt === null) this.current.firstAudioAt = this.now();
  }

  /** Mesures du tour en cours, ou null si aucun tour n'a été démarré. */
  snapshot(): TurnLatency | null {
    const c = this.current;
    if (!c) return null;
    return {
      transcriptMs: c.transcriptMs === null ? null : round(c.transcriptMs),
      firstTokenMs: c.firstTokenAt === null ? null : round(c.firstTokenAt - c.requestAt),
      firstAudioMs: c.firstAudioAt === null ? null : round(c.firstAudioAt - c.startAt),
    };
  }

  /** La prise de parole n'a pas donné de question : le début de tour vocal est abandonné. */
  discardSpeechEnd(): void {
    this.speechEndAt = null;
  }

  reset(): void {
    this.speechEndAt = null;
    this.current = null;
  }
}

function round(ms: number): number {
  return Math.round(ms);
}

/** Formatage français court, ex. « 1,8 s ». */
export function formatSeconds(ms: number | null): string {
  if (ms === null) return "—";
  return `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
}
