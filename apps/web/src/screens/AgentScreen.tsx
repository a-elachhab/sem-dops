import { useEffect, useRef, useState, type FormEvent } from "react";
import { buildPresentation, CEDRIC_PROFILE, MODE_LABELS } from "@semagent/core";
import { AgentAvatar, LevelMeter, ModeSelector, StatusBadge } from "../components/agentUi";
import { isAddressed } from "../lib/addressing";
import { DEMO_QUESTIONS } from "../state/demoAgent";
import { useAgentSession, type VoiceOutput } from "../state/useAgentSession";
import { useVoiceInput, type UtteranceSource } from "../state/useVoiceInput";
import type { TurnRunner } from "../state/turnRunner";
import type { Exchange, Remark } from "../state/agentState";
import type { WorkshopConfig } from "../types";
import { deleteSession, endSession as endSessionOnServer, saveTurn } from "../services/library";
import { formatSeconds } from "../lib/turnTimer";
import type { TurnLatency } from "../lib/turnTimer";

interface Props {
  workshop: WorkshopConfig;
  /** Session persistée dans laquelle les échanges sont enregistrés. */
  sessionId: string;
  onEnd: () => void;
  runTurn: TurnRunner;
  /** Vrai quand un vrai fournisseur LLM répond. */
  live: boolean;
  engineLabel: string;
  /** Transcription et synthèse disponibles côté serveur. */
  voiceReady: boolean;
  voiceOutput: VoiceOutput | null;
  voiceLabel: string;
}

export function AgentScreen({ workshop, sessionId, onEnd, runTurn, live, engineLabel, voiceReady, voiceOutput, voiceLabel }: Props) {
  const [speakReplies, setSpeakReplies] = useState(true);
  const [text, setText] = useState("");
  const demoIndex = useRef(0);

  const [saveError, setSaveError] = useState<string | null>(null);
  // Enregistrements chaînés : chaque échange part après le précédent, la fin de session après le dernier.
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const persist = (exchange: Exchange) => {
    saveChain.current = saveChain.current
      .then(() => saveTurn(sessionId, exchange))
      .catch(() => setSaveError("Un échange n'a pas pu être enregistré dans la transcription."));
  };

  const session = useAgentSession(workshop.preferredPosture, runTurn, voiceReady && speakReplies ? voiceOutput : null, persist);
  const { state } = session;

  // Présentation d'ouverture : lue au début de chaque session (1 à 3 minutes, texte fixe construit depuis l'atelier).
  useEffect(() => {
    session.present(buildPresentation({ agentName: CEDRIC_PROFILE.name, workshop }));
    // Une seule présentation par session : elle démarre au montage de l'écran.
  }, []);
  const busy = state.status === "thinking" || state.status === "speaking";

  const textRef = useRef(text);
  textRef.current = text;

  function handleUtterance(spoken: string, source: UtteranceSource) {
    if (source === "ptt") {
      // Transcription prioritaire ; sinon ce qui a été saisi au clavier.
      const question = spoken.trim() || textRef.current.trim();
      setText("");
      session.stopListening(question);
      return;
    }
    const heard = spoken.trim();
    if (heard.length === 0) {
      session.endListening();
      return;
    }
    if (isAddressed(heard, CEDRIC_PROFILE.name)) {
      session.stopListening(heard);
    } else {
      // Propos non adressés : gardés comme contexte, sans déclencher de réponse.
      session.endListening();
      session.addRemark(heard);
    }
  }

  const voice = useVoiceInput({
    enabled: voiceReady,
    language: workshop.language,
    paused: state.status === "speaking",
    onLevel: session.setLevel,
    onConversationStart: session.startListening,
    onUtterance: handleUtterance,
    onSpeechEnd: session.markSpeechEnd,
  });

  function pressStart() {
    if (state.closed) return;
    session.startListening();
    if (voiceReady) voice.pressStart();
  }

  function pressEnd() {
    if (voiceReady) {
      voice.pressEnd();
      return;
    }
    if (!state.micActive) return;
    // Sans voix : saisie au clavier, ou phrase de démonstration en mode démo.
    const fallback = live ? "" : (DEMO_QUESTIONS[demoIndex.current % DEMO_QUESTIONS.length] ?? "");
    demoIndex.current += 1;
    session.stopListening(text.trim() || fallback);
    setText("");
  }

  // Barre d'espace : push-to-talk hors champs de saisie. Les listeners lisent toujours le dernier handler.
  const pressStartRef = useRef(pressStart);
  pressStartRef.current = pressStart;
  const pressEndRef = useRef(pressEnd);
  pressEndRef.current = pressEnd;

  useEffect(() => {
    if (state.closed) return;
    const isEditable = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== "Space" || event.repeat || isEditable(event.target)) return;
      event.preventDefault();
      pressStartRef.current();
    }
    function onKeyUp(event: KeyboardEvent) {
      if (event.code !== "Space" || isEditable(event.target)) return;
      event.preventDefault();
      pressEndRef.current();
    }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [state.closed]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || state.closed) return;
    session.ask(text);
    setText("");
  }

  function finishSession() {
    voice.closeMic();
    session.closeSession();
    saveChain.current = saveChain.current
      .then(() => endSessionOnServer(sessionId))
      .catch(() => setSaveError("La session n'a pas pu être clôturée sur le serveur."));
  }

  const voiceControlsDisabled = !voiceReady || state.closed;

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-6 px-4 py-6 md:py-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-xs uppercase tracking-[0.2em] text-orange-400">{workshop.name}</p>
          <p className="truncate text-sm text-neutral-400">{workshop.theme}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {live ? (
            <Badge tone="emerald">Moteur : {engineLabel}</Badge>
          ) : (
            <Badge tone="amber">Démo · fournisseurs fictifs</Badge>
          )}
          <Badge tone={voiceReady ? "sky" : "neutral"}>
            {voiceReady ? `Voix : ${voiceLabel}` : "Voix indisponible · saisie texte"}
          </Badge>
          {!state.closed && (
            <button
              type="button"
              onClick={finishSession}
              className="rounded-full px-4 py-2 text-sm text-neutral-300 ring-1 ring-neutral-700 transition hover:ring-red-500/60 hover:text-red-300"
            >
              Terminer la session
            </button>
          )}
        </div>
      </header>

      {/* Zone réservée : le bandeau ne décale jamais le bouton Parler pendant l'appui. */}
      <div className="min-h-[52px]">
      {voice.micOpen && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200"
        >
          <span className="flex items-center gap-2">
            <span className="size-2.5 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
            Micro ouvert
            {voice.conversation ? " · mode conversation : Cédric répond quand on l'interpelle" : ""}
          </span>
          <button
            type="button"
            onClick={voice.closeMic}
            className="rounded-full bg-red-500/20 px-3 py-1 text-xs font-medium text-red-100 ring-1 ring-red-400/40 hover:bg-red-500/30"
          >
            Couper le micro
          </button>
        </div>
      )}
      </div>

      <div className="grid flex-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* Colonne agent */}
        <section className="flex flex-col items-center gap-6 rounded-3xl border border-neutral-800/80 bg-neutral-900/40 p-6 md:p-8">
          <AgentAvatar name={CEDRIC_PROFILE.name} status={state.status} />

          <div className="text-center">
            <h1 className="text-3xl font-semibold tracking-tight text-neutral-100">{CEDRIC_PROFILE.name}</h1>
            <p className="mt-1 max-w-sm text-sm text-neutral-400">{CEDRIC_PROFILE.description}</p>
            <p className="mt-2 max-w-sm text-xs text-neutral-500">{CEDRIC_PROFILE.expertise}</p>
          </div>

          <StatusBadge status={state.status} />

          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              disabled={state.closed}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                // Le pointeur reste capturé pendant l'appui : la relâche est reçue même si le doigt ou la souris bouge.
                e.currentTarget.setPointerCapture(e.pointerId);
                pressStart();
              }}
              onPointerUp={pressEnd}
              onPointerCancel={pressEnd}
              aria-pressed={state.micActive}
              className={`grid size-24 place-items-center rounded-full text-sm font-semibold text-white shadow-xl transition select-none disabled:opacity-40 ${
                state.micActive
                  ? "scale-105 bg-sky-500 shadow-sky-500/40"
                  : "bg-orange-500 shadow-orange-500/30 hover:bg-orange-400"
              }`}
            >
              {state.micActive ? "Relâcher" : "Parler"}
            </button>
            <p className="text-xs text-neutral-500">Maintenir pour parler, ou barre d'espace</p>
            <LevelMeter level={state.level} active={state.micActive} />
            {voice.transcribing && <p className="text-xs text-sky-300">Transcription en cours…</p>}
            {voice.error && <p className="max-w-xs text-center text-xs text-red-300">{voice.error}</p>}
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              disabled={voiceControlsDisabled}
              aria-pressed={voice.conversation}
              onClick={() => voice.setConversation(!voice.conversation)}
              className={`rounded-full px-4 py-2 text-sm transition disabled:opacity-40 ${
                voice.conversation
                  ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/50"
                  : "bg-neutral-900 text-neutral-300 ring-1 ring-neutral-800 hover:ring-neutral-600"
              }`}
            >
              Mode conversation {voice.conversation ? "activé" : ""}
            </button>
            <button
              type="button"
              disabled={!voiceReady || state.closed}
              aria-pressed={speakReplies}
              onClick={() => setSpeakReplies((v) => !v)}
              className="rounded-full bg-neutral-900 px-4 py-2 text-sm text-neutral-300 ring-1 ring-neutral-800 transition hover:ring-neutral-600 disabled:opacity-40"
            >
              Voix de l'agent : {speakReplies ? "oui" : "non"}
            </button>
          </div>

          {busy && (
            <button
              type="button"
              onClick={session.interrupt}
              className="rounded-full bg-neutral-100 px-5 py-2 text-sm font-medium text-neutral-900 transition hover:bg-white"
            >
              Interrompre {CEDRIC_PROFILE.name}
            </button>
          )}

          <div className="w-full space-y-3">
            <p className="text-xs uppercase tracking-wider text-neutral-500">Mode d'intervention</p>
            <ModeSelector value={state.mode} onChange={session.setMode} disabled={state.closed} />
            <p className="text-xs text-neutral-500">{MODE_LABELS[state.mode].description}</p>
          </div>

          <label className="w-full space-y-1.5">
            <span className="text-xs uppercase tracking-wider text-neutral-500">Intervenant</span>
            <input
              value={state.speaker}
              onChange={(e) => session.setSpeaker(e.target.value)}
              disabled={state.closed}
              className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm text-neutral-100 outline-none focus:border-neutral-600"
            />
          </label>
        </section>

        {/* Colonne échanges */}
        <section className="flex min-h-[32rem] flex-col gap-5 rounded-3xl border border-neutral-800/80 bg-neutral-900/40 p-6">
          {state.presentation && state.exchanges.length === 0 && !state.pending && (
            <div className="space-y-3 rounded-2xl border border-orange-500/30 bg-orange-500/5 p-5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-wider text-orange-300">Présentation de {CEDRIC_PROFILE.name}</p>
                <button
                  type="button"
                  onClick={() => session.present(state.presentation ?? "")}
                  className="text-xs text-neutral-300 hover:text-white"
                >
                  Rejouer
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto whitespace-pre-line pr-2 text-sm leading-relaxed text-neutral-200">
                {state.presentation}
              </div>
            </div>
          )}
          <LiveAnswer pending={state.pending} streaming={state.streamingAnswer} status={state.status} />

          {state.notice && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{state.notice}</p>}
          {saveError && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-300">{saveError}</p>}

          {state.latency && <LatencyLine latency={state.latency} />}
          {state.remarks.length > 0 && <RemarkList remarks={state.remarks} />}

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
            <p className="text-xs uppercase tracking-wider text-neutral-500">Transcription</p>
            {state.exchanges.length === 0 && !state.pending && (
              <p className="text-sm text-neutral-500">
                Les échanges apparaîtront ici. Posez une question à {CEDRIC_PROFILE.name} pour commencer.
              </p>
            )}
            {[...state.exchanges].reverse().map((exchange) => (
              <ExchangeCard key={exchange.id} exchange={exchange} />
            ))}
          </div>

          {!state.closed ? (
            <form onSubmit={handleSubmit} className="flex gap-2 border-t border-neutral-800 pt-4">
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Saisir une question"
                className="min-w-0 flex-1 rounded-full border border-neutral-800 bg-neutral-950 px-4 py-2.5 text-sm text-neutral-100 outline-none placeholder:text-neutral-600 focus:border-neutral-600"
              />
              <button
                type="submit"
                disabled={!text.trim()}
                className="rounded-full bg-neutral-100 px-4 py-2.5 text-sm font-medium text-neutral-900 transition disabled:opacity-40"
              >
                Envoyer
              </button>
            </form>
          ) : (
            <SessionClosed count={state.exchanges.length} sessionId={sessionId} onEnd={onEnd} />
          )}
        </section>
      </div>
    </div>
  );
}

function Badge({ tone, children }: { tone: "emerald" | "amber" | "sky" | "neutral"; children: React.ReactNode }) {
  const styles = {
    emerald: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30",
    amber: "bg-amber-500/10 text-amber-300 ring-amber-500/30",
    sky: "bg-sky-500/10 text-sky-300 ring-sky-500/30",
    neutral: "bg-neutral-800/60 text-neutral-400 ring-neutral-700",
  }[tone];
  return <span className={`rounded-full px-3 py-1 text-xs ring-1 ${styles}`}>{children}</span>;
}

function RemarkList({ remarks }: { remarks: Remark[] }) {
  return (
    <div className="space-y-2 rounded-2xl border border-neutral-800 p-4">
      <p className="text-xs uppercase tracking-wider text-neutral-500">
        Entendu, non adressé à {CEDRIC_PROFILE.name} (contexte)
      </p>
      <ul className="space-y-1 text-sm text-neutral-400">
        {remarks.map((r) => (
          <li key={r.id}>
            <span className="text-neutral-500">{r.speaker} :</span> {r.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

function LiveAnswer({
  pending,
  streaming,
  status,
}: {
  pending: { speaker: string; question: string } | null;
  streaming: string;
  status: string;
}) {
  if (!pending) {
    return (
      <div className="rounded-2xl bg-neutral-950/60 p-5 text-sm text-neutral-500">
        {status === "listening" ? "Je vous écoute…" : "En attente d'une question."}
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-2xl bg-neutral-950/60 p-5">
      <p className="text-xs text-neutral-500">{pending.speaker}</p>
      <p className="text-base text-neutral-200">« {pending.question} »</p>
      <div className="min-h-[4rem] border-l-2 border-orange-500/70 pl-4 text-base leading-relaxed text-neutral-100">
        {streaming || <span className="text-neutral-500">{CEDRIC_PROFILE.name} réfléchit…</span>}
        {streaming && <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-orange-400 align-middle" />}
      </div>
    </div>
  );
}

function ExchangeCard({ exchange }: { exchange: Exchange }) {
  return (
    <article className="space-y-2 rounded-xl border border-neutral-800 p-4">
      <div className="flex items-center justify-between text-xs text-neutral-500">
        <span>{exchange.speaker}</span>
        <span>
          {MODE_LABELS[exchange.mode].label} · {formatTime(exchange.createdAt)}
        </span>
      </div>
      <p className="text-sm text-neutral-300">« {exchange.question} »</p>
      <p className="text-sm text-neutral-100">
        {exchange.answer || <span className="text-neutral-500">Aucune réponse.</span>}
        {exchange.interrupted && <span className="ml-2 text-xs text-neutral-500">(interrompue)</span>}
      </p>
    </article>
  );
}

function SessionClosed({ count, sessionId, onEnd }: { count: number; sessionId: string; onEnd: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function removeTranscript() {
    if (!window.confirm("Supprimer définitivement la transcription de cette session ?")) return;
    setBusy(true);
    try {
      await deleteSession(sessionId);
      onEnd();
    } catch {
      setError("Suppression impossible. Réessayez.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 border-t border-neutral-800 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-neutral-400">
          Session terminée · {count} échange{count > 1 ? "s" : ""}
        </p>
        <button
          type="button"
          onClick={onEnd}
          className="rounded-full bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-900"
        >
          Retour aux ateliers
        </button>
      </div>
      <div className="flex items-center justify-end gap-3">
        {error && <span className="text-xs text-red-300">{error}</span>}
        <button
          type="button"
          disabled={busy}
          onClick={() => void removeTranscript()}
          className="text-xs text-neutral-500 hover:text-red-300 disabled:opacity-40"
        >
          Supprimer la transcription
        </button>
      </div>
    </div>
  );
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

function LatencyLine({ latency }: { latency: TurnLatency }) {
  const parts: string[] = [];
  if (latency.transcriptMs !== null) parts.push(`transcription ${formatSeconds(latency.transcriptMs)}`);
  if (latency.firstTokenMs !== null) parts.push(`premier mot ${formatSeconds(latency.firstTokenMs)}`);
  if (latency.firstAudioMs !== null) parts.push(`première voix ${formatSeconds(latency.firstAudioMs)}`);
  if (parts.length === 0) return null;
  return <p className="text-xs text-neutral-500">Latence : {parts.join(" · ")}</p>;
}
