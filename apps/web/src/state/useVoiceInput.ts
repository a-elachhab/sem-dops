import { useCallback, useEffect, useRef, useState } from "react";
import {
  acquireMicrophone,
  monitorLevel,
  releaseMicrophone,
  PcmRecorder,
} from "../audio/capture";
import { EnergyVad } from "../audio/vad";
import { transcribeWav } from "../services/voice";

export type UtteranceSource = "ptt" | "conversation";

export interface VoiceInputOptions {
  /** Transcription disponible côté serveur. */
  enabled: boolean;
  language: string;
  /** Vrai pendant que l'agent parle : le mode conversation n'écoute pas (anti-écho). */
  paused: boolean;
  onLevel: (level: number) => void;
  /** Un segment de parole commence en mode conversation. */
  onConversationStart: () => void;
  /** Une prise de parole est transcrite (texte vide si rien n'a été compris). */
  onUtterance: (text: string, source: UtteranceSource) => void;
  /** La prise de parole est terminée (début de la mesure de latence). */
  onSpeechEnd?: () => void;
}

export interface VoiceInput {
  /** Le micro est ouvert (indicateur permanent). */
  micOpen: boolean;
  conversation: boolean;
  transcribing: boolean;
  error: string | null;
  setConversation: (on: boolean) => void;
  pressStart: () => void;
  pressEnd: () => void;
  /** Coupe immédiatement le micro et libère le périphérique. */
  closeMic: () => void;
}

/**
 * Entrée vocale : push-to-talk et mode conversation (détection de parole par énergie).
 * Chaque segment est enregistré, converti en WAV 16 kHz, transcrit par le serveur.
 */
export function useVoiceInput(options: VoiceInputOptions): VoiceInput {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [micOpen, setMicOpen] = useState(false);
  const [conversation, setConversationState] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const acquiring = useRef<Promise<MediaStream> | null>(null);
  const stopMonitor = useRef<(() => void) | null>(null);
  const recorder = useRef<PcmRecorder | null>(null);
  const vad = useRef(new EnergyVad());
  const conversationOn = useRef(false);
  const pttHeld = useRef(false);
  const segmentSource = useRef<UtteranceSource | null>(null);

  const endSegment = useCallback(async (): Promise<void> => {
    const source = segmentSource.current ?? "ptt";
    const rec = recorder.current;
    segmentSource.current = null;
    if (!rec || !rec.isRecording) {
      optionsRef.current.onUtterance("", source);
      return;
    }
    const wav = await rec.stop();
    // Un WAV sans échantillon ne pèse que son en-tête (44 octets) : rien à transcrire.
    if (wav.size <= 44) {
      optionsRef.current.onUtterance("", source);
      return;
    }
    optionsRef.current.onSpeechEnd?.();
    setTranscribing(true);
    try {
      const text = await transcribeWav(wav, optionsRef.current.language);
      optionsRef.current.onUtterance(text, source);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Transcription impossible");
      optionsRef.current.onUtterance("", source);
    } finally {
      setTranscribing(false);
    }
  }, []);

  const beginSegment = useCallback((source: UtteranceSource) => {
    const rec = recorder.current;
    if (!rec || rec.isRecording) return;
    rec.start();
    segmentSource.current = source;
    if (source === "conversation") optionsRef.current.onConversationStart();
  }, []);

  const onLevel = useCallback(
    (level: number) => {
      optionsRef.current.onLevel(level);
      if (!conversationOn.current || pttHeld.current) return;
      if (optionsRef.current.paused) {
        vad.current.reset();
        return;
      }
      const event = vad.current.feed(level, performance.now());
      if (event === "speech-start") beginSegment("conversation");
      else if (event === "speech-end" && segmentSource.current === "conversation") void endSegment();
    },
    [beginSegment, endSegment],
  );

  const ensureMic = useCallback((): Promise<MediaStream> => {
    if (streamRef.current) return Promise.resolve(streamRef.current);
    if (!acquiring.current) {
      acquiring.current = acquireMicrophone()
        .then((stream) => {
          streamRef.current = stream;
          recorder.current = new PcmRecorder(stream);
          stopMonitor.current = monitorLevel(stream, onLevel);
          setMicOpen(true);
          return stream;
        })
        .finally(() => {
          acquiring.current = null;
        });
    }
    return acquiring.current;
  }, [onLevel]);

  const pressStart = useCallback(() => {
    setError(null);
    pttHeld.current = true;
    ensureMic()
      .then(() => {
        if (pttHeld.current) beginSegment("ptt");
        else optionsRef.current.onUtterance("", "ptt");
      })
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : "Micro indisponible");
        pttHeld.current = false;
        optionsRef.current.onUtterance("", "ptt");
      });
  }, [beginSegment, ensureMic]);

  const pressEnd = useCallback(() => {
    if (!pttHeld.current) return;
    pttHeld.current = false;
    if (segmentSource.current === "ptt") {
      void endSegment();
    } else if (!acquiring.current) {
      optionsRef.current.onUtterance("", "ptt");
    }
  }, [endSegment]);

  const setConversation = useCallback(
    (on: boolean) => {
      setError(null);
      if (on) {
        conversationOn.current = true;
        setConversationState(true);
        vad.current.reset();
        ensureMic().catch((e: unknown) => {
          conversationOn.current = false;
          setConversationState(false);
          setError(e instanceof Error ? e.message : "Micro indisponible");
        });
        return;
      }
      conversationOn.current = false;
      setConversationState(false);
      vad.current.reset();
      if (segmentSource.current === "conversation") void endSegment();
    },
    [endSegment, ensureMic],
  );

  const closeMic = useCallback(() => {
    conversationOn.current = false;
    setConversationState(false);
    pttHeld.current = false;
    vad.current.reset();
    if (segmentSource.current) {
      const source = segmentSource.current;
      segmentSource.current = null;
      void recorder.current?.stop();
      optionsRef.current.onUtterance("", source);
    }
    recorder.current?.dispose();
    stopMonitor.current?.();
    stopMonitor.current = null;
    if (streamRef.current) releaseMicrophone(streamRef.current);
    streamRef.current = null;
    recorder.current = null;
    setMicOpen(false);
  }, []);

  // Libère le micro quand l'écran est quitté.
  const closeRef = useRef(closeMic);
  closeRef.current = closeMic;
  useEffect(() => () => closeRef.current(), []);

  return { micOpen, conversation, transcribing, error, setConversation, pressStart, pressEnd, closeMic };
}
