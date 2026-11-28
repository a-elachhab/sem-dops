import type { AgentMode, AgentStatus } from "@semagent/core";
import type { TurnLatency } from "../lib/turnTimer";

/** Un échange complet : question du participant et réponse de l'agent. */
export interface Exchange {
  id: string;
  speaker: string;
  question: string;
  answer: string;
  mode: AgentMode;
  interrupted: boolean;
  createdAt: string;
}

/** Question en cours de traitement, affichée pendant la réflexion et la prise de parole. */
export interface PendingQuestion {
  id: string;
  speaker: string;
  question: string;
  mode: AgentMode;
  createdAt: string;
}

/** Propos entendus en conversation sans être adressés à l'agent : contexte seulement. */
export interface Remark {
  id: string;
  speaker: string;
  text: string;
  createdAt: string;
}

const MAX_REMARKS = 10;

export interface AgentState {
  status: AgentStatus;
  mode: AgentMode;
  speaker: string;
  micActive: boolean;
  /** Niveau d'entrée audio, entre 0 et 1. */
  level: number;
  /** Vrai pendant la lecture audio de la réponse. */
  audioPlaying: boolean;
  pending: PendingQuestion | null;
  streamingAnswer: string;
  exchanges: Exchange[];
  remarks: Remark[];
  notice: string | null;
  /** Mesures du dernier tour (transcription, premier texte, première voix). */
  latency: TurnLatency | null;
  /** Présentation d'ouverture de l'agent, affichée pendant qu'elle est lue. */
  presentation: string | null;
  closed: boolean;
}

export type AgentAction =
  | { type: "MIC_ON" }
  | { type: "MIC_OFF" }
  | { type: "LEVEL"; level: number }
  | { type: "QUESTION_SUBMITTED"; id: string; question: string; createdAt: string }
  | { type: "REMARK"; id: string; text: string; createdAt: string }
  | { type: "RESPONSE_CHUNK"; text: string }
  | { type: "RESPONSE_DONE" }
  | { type: "INTERRUPT" }
  | { type: "AUDIO_START" }
  | { type: "AUDIO_END" }
  | { type: "FAILED"; message: string }
  | { type: "SET_MODE"; mode: AgentMode }
  | { type: "SET_SPEAKER"; speaker: string }
  | { type: "LATENCY"; latency: TurnLatency }
  | { type: "PRESENT"; text: string }
  | { type: "CLOSE_SESSION" };

export function createInitialAgentState(initialMode: AgentMode): AgentState {
  return {
    status: "available",
    mode: initialMode,
    speaker: "Participant",
    micActive: false,
    level: 0,
    audioPlaying: false,
    pending: null,
    streamingAnswer: "",
    exchanges: [],
    remarks: [],
    notice: null,
    latency: null,
    presentation: null,
    closed: false,
  };
}

/**
 * Passe l'exchange en cours dans l'historique. Appelée à la fin, à l'interruption
 * ou en cas d'erreur, pour ne jamais perdre une question posée.
 */
function commitPending(state: AgentState, interrupted: boolean): AgentState {
  if (!state.pending) return state;
  const exchange: Exchange = {
    id: state.pending.id,
    speaker: state.pending.speaker,
    question: state.pending.question,
    answer: state.streamingAnswer,
    mode: state.pending.mode,
    interrupted,
    createdAt: state.pending.createdAt,
  };
  return {
    ...state,
    pending: null,
    streamingAnswer: "",
    exchanges: [...state.exchanges, exchange],
    status: "available",
  };
}

export function agentReducer(state: AgentState, action: AgentAction): AgentState {
  if (state.closed && action.type !== "CLOSE_SESSION") {
    // Session terminée : rien ne se déclenche.
    return state;
  }

  switch (action.type) {
    case "MIC_ON":
      return { ...state, micActive: true, status: "listening", level: 0 };

    case "MIC_OFF":
      return {
        ...state,
        micActive: false,
        level: 0,
        status: state.pending ? state.status : state.audioPlaying ? "speaking" : "available",
      };

    case "LEVEL":
      return state.micActive ? { ...state, level: clamp01(action.level) } : state;

    case "QUESTION_SUBMITTED": {
      const question = action.question.trim();
      if (question.length === 0) {
        return { ...state, micActive: false, level: 0, status: "available" };
      }
      return {
        ...state,
        micActive: false,
        level: 0,
        status: "thinking",
        notice: null,
        streamingAnswer: "",
        // Les remarques ont été transmises avec cette question : elles sont consommées.
        remarks: [],
        pending: {
          id: action.id,
          speaker: state.speaker,
          question,
          mode: state.mode,
          createdAt: action.createdAt,
        },
      };
    }

    case "REMARK": {
      const text = action.text.trim();
      if (text.length === 0) return state;
      const remark: Remark = { id: action.id, speaker: state.speaker, text, createdAt: action.createdAt };
      return { ...state, remarks: [...state.remarks, remark].slice(-MAX_REMARKS) };
    }

    case "RESPONSE_CHUNK":
      if (!state.pending) return state;
      return { ...state, status: "speaking", streamingAnswer: state.streamingAnswer + action.text };

    case "RESPONSE_DONE": {
      const next = commitPending(state, false);
      // Si la voix lit encore la fin de la réponse, l'agent reste en train de parler.
      return { ...next, status: next.audioPlaying ? "speaking" : "available" };
    }

    case "INTERRUPT":
      return { ...commitPending(state, true), audioPlaying: false };

    case "AUDIO_START":
      return { ...state, audioPlaying: true, status: state.micActive ? state.status : "speaking" };

    case "AUDIO_END": {
      let status: AgentStatus = state.status;
      if (state.micActive) status = "listening";
      else if (!state.pending) status = "available";
      return { ...state, audioPlaying: false, status };
    }

    case "FAILED":
      return { ...commitPending(state, false), notice: action.message, audioPlaying: state.audioPlaying };

    case "SET_MODE":
      return { ...state, mode: action.mode };

    case "SET_SPEAKER":
      return { ...state, speaker: action.speaker.slice(0, 60) };

    case "PRESENT":
      return { ...state, presentation: action.text };

    case "LATENCY":
      return { ...state, latency: action.latency };

    case "CLOSE_SESSION":
      return {
        ...commitPending(state, true),
        closed: true,
        micActive: false,
        level: 0,
        audioPlaying: false,
        status: "available",
      };
  }
}

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
