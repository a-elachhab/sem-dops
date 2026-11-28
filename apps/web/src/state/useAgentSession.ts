import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import type { AgentMode } from "@semagent/core";
import { newId } from "../lib/ids";
import { TurnTimer } from "../lib/turnTimer";
import { SpeechQueue } from "../audio/speechQueue";
import { agentReducer, createInitialAgentState, type AgentState, type Exchange } from "./agentState";
import type { TurnRunner } from "./turnRunner";

/** Sortie vocale : synthèse d'un fragment et lecture de l'audio obtenu. */
export interface VoiceOutput {
  synthesize: (text: string, signal: AbortSignal) => Promise<Blob>;
  play: (audio: Blob, signal: AbortSignal) => Promise<void>;
}

export interface AgentSession {
  state: AgentState;
  /** Ouvre l'écoute. Si l'agent parle ou réfléchit, sa réponse est interrompue. */
  startListening: () => void;
  /** Ferme l'écoute sans rien envoyer. */
  endListening: () => void;
  /** Ferme l'écoute et envoie le texte (saisie ou transcription). Vide = rien n'est envoyé. */
  stopListening: (text: string) => void;
  /** Envoie directement une question écrite. */
  ask: (text: string) => void;
  /** Le participant a fini de parler : point de départ de la mesure de latence. */
  markSpeechEnd: () => void;
  /** Propos entendus sans être adressés à l'agent : gardés comme contexte. */
  addRemark: (text: string) => void;
  /** Niveau d'entrée audio mesuré (0..1). */
  setLevel: (level: number) => void;
  /** Présentation d'ouverture : affichée et lue à voix haute, interruptible comme le reste. */
  present: (text: string) => void;
  /** Coupe immédiatement la réponse en cours, qu'elle soit en texte ou en voix. */
  interrupt: () => void;
  setMode: (mode: AgentMode) => void;
  setSpeaker: (speaker: string) => void;
  closeSession: () => void;
}

interface PendingExchange {
  id: string;
  speaker: string;
  question: string;
  mode: AgentMode;
  createdAt: string;
}

/**
 * Orchestre la session côté interface : état, moteur de réponse (injecté), sortie vocale
 * (optionnelle), mesures de latence et persistance. Chaque échange terminé ou interrompu
 * est transmis à `persist` une seule fois.
 */
export function useAgentSession(
  initialMode: AgentMode,
  runTurn: TurnRunner,
  voice: VoiceOutput | null,
  persist?: (exchange: Exchange) => void,
): AgentSession {
  const [state, dispatch] = useReducer(agentReducer, initialMode, createInitialAgentState);
  const timer = useMemo(() => new TurnTimer(), []);

  // Dernières valeurs, lues dans les callbacks sans les recréer à chaque rendu.
  const latest = useRef(state);
  latest.current = state;
  const runnerRef = useRef(runTurn);
  runnerRef.current = runTurn;
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const persistRef = useRef(persist);
  persistRef.current = persist;

  const controllerRef = useRef<AbortController | null>(null);
  const speechRef = useRef<SpeechQueue | null>(null);
  const pendingRef = useRef<PendingExchange | null>(null);
  const answerRef = useRef("");

  const publishLatency = useCallback(() => {
    const snapshot = timer.snapshot();
    if (snapshot) dispatch({ type: "LATENCY", latency: snapshot });
  }, [timer]);

  /** Transmet l'échange en cours à la persistance, une seule fois. */
  const commit = useCallback((interrupted: boolean) => {
    const pending = pendingRef.current;
    const answer = answerRef.current;
    pendingRef.current = null;
    answerRef.current = "";
    if (!pending) return;
    persistRef.current?.({
      id: pending.id,
      speaker: pending.speaker,
      question: pending.question,
      answer,
      mode: pending.mode,
      interrupted,
      createdAt: pending.createdAt,
    });
  }, []);

  /** Arrête tout ce qui est en cours : texte, voix. Trace l'interruption si une réponse était en route. */
  const halt = useCallback(() => {
    speechRef.current?.stop();
    speechRef.current = null;
    controllerRef.current?.abort();
    controllerRef.current = null;
    const current = latest.current;
    if (pendingRef.current !== null) commit(true);
    if (current.pending !== null || current.audioPlaying) {
      dispatch({ type: "INTERRUPT" });
    }
  }, [commit]);

  const present = useCallback(
    (text: string) => {
      if (latest.current.closed) return;
      halt();
      dispatch({ type: "PRESENT", text });
      const output = voiceRef.current;
      if (!output) return;
      const speech = new SpeechQueue({
        synthesize: (t, signal) => output.synthesize(t, signal),
        play: (audio, signal) => output.play(audio, signal),
        firstMinChars: 40,
        minChars: 180,
        onStart: () => dispatch({ type: "AUDIO_START" }),
        onEnd: () => dispatch({ type: "AUDIO_END" }),
      });
      speechRef.current = speech;
      speech.feed(text);
      speech.finish();
    },
    [halt],
  );

  const interrupt = useCallback(() => halt(), [halt]);

  const ask = useCallback(
    (text: string) => {
      const question = text.trim();
      if (latest.current.closed) return;
      if (question.length === 0) {
        timer.discardSpeechEnd();
        dispatch({ type: "MIC_OFF" });
        return;
      }

      halt();
      timer.startRequest();

      const history = latest.current.exchanges.map((e) => ({
        speaker: e.speaker,
        question: e.question,
        answer: e.answer,
      }));
      const remarks = latest.current.remarks.map((r) => `${r.speaker} : ${r.text}`);
      const mode = latest.current.mode;
      const id = newId();
      const createdAt = now();
      const controller = new AbortController();
      controllerRef.current = controller;
      pendingRef.current = { id, speaker: latest.current.speaker, question, mode, createdAt };
      answerRef.current = "";

      const output = voiceRef.current;
      const speech = output
        ? new SpeechQueue({
            synthesize: (t, signal) => output.synthesize(t, signal),
            play: (audio, signal) => output.play(audio, signal),
            // Première phrase courte pour démarrer vite ; ensuite des blocs plus longs,
            // pour que la prosodie ne repart pas à zéro à chaque phrase.
            firstMinChars: 40,
            minChars: 180,
            onStart: () => {
              timer.markFirstAudio();
              publishLatency();
              dispatch({ type: "AUDIO_START" });
            },
            onEnd: () => dispatch({ type: "AUDIO_END" }),
          })
        : null;
      speechRef.current = speech;

      let firstChunk = true;
      dispatch({ type: "QUESTION_SUBMITTED", id, question, createdAt });

      runnerRef
        .current({
          question,
          mode,
          history,
          remarks,
          signal: controller.signal,
          onChunk: (chunk) => {
            if (controller.signal.aborted) return;
            if (firstChunk) {
              firstChunk = false;
              timer.markFirstToken();
              publishLatency();
            }
            answerRef.current += chunk;
            dispatch({ type: "RESPONSE_CHUNK", text: chunk });
            speech?.feed(chunk);
          },
        })
        .then(() => {
          if (controller.signal.aborted) return;
          controllerRef.current = null;
          speech?.finish();
          commit(false);
          dispatch({ type: "RESPONSE_DONE" });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          controllerRef.current = null;
          speech?.stop();
          speechRef.current = null;
          commit(false);
          const message = error instanceof Error ? error.message : "Erreur inattendue";
          dispatch({ type: "FAILED", message });
        });
    },
    [commit, halt, publishLatency, timer],
  );

  const startListening = useCallback(() => {
    if (latest.current.closed) return;
    // Prendre la parole coupe l'agent : interruption vocale.
    halt();
    dispatch({ type: "MIC_ON" });
  }, [halt]);

  const endListening = useCallback(() => {
    timer.discardSpeechEnd();
    dispatch({ type: "MIC_OFF" });
  }, [timer]);

  const stopListening = useCallback(
    (text: string) => {
      if (text.trim().length === 0) {
        endListening();
        return;
      }
      ask(text);
    },
    [ask, endListening],
  );

  const markSpeechEnd = useCallback(() => timer.markSpeechEnd(), [timer]);

  const addRemark = useCallback((text: string) => {
    dispatch({ type: "REMARK", id: newId(), text, createdAt: now() });
  }, []);

  const setLevel = useCallback((level: number) => dispatch({ type: "LEVEL", level }), []);
  const setMode = useCallback((mode: AgentMode) => dispatch({ type: "SET_MODE", mode }), []);
  const setSpeaker = useCallback((speaker: string) => dispatch({ type: "SET_SPEAKER", speaker }), []);

  const closeSession = useCallback(() => {
    halt();
    dispatch({ type: "CLOSE_SESSION" });
  }, [halt]);

  // Quitter l'écran annule tout traitement en cours.
  useEffect(() => halt, [halt]);

  return {
    state,
    startListening,
    endListening,
    stopListening,
    ask,
    markSpeechEnd,
    addRemark,
    setLevel,
    present,
    interrupt,
    setMode,
    setSpeaker,
    closeSession,
  };
}

function now(): string {
  return new Date().toISOString();
}
