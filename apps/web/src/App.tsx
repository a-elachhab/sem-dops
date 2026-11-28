import { useEffect, useMemo, useState } from "react";
import { AgentScreen } from "./screens/AgentScreen";
import { Home } from "./screens/Home";
import { WorkshopPrep } from "./screens/WorkshopPrep";
import { playAudioBlob } from "./audio/player";
import { fetchHealth, type HealthInfo } from "./services/api";
import { getWorkshop, startSession } from "./services/library";
import { synthesizeSpeech } from "./services/voice";
import { createServerRunner, demoRunner } from "./state/turnRunner";
import type { VoiceOutput } from "./state/useAgentSession";
import type { WorkshopConfig } from "./types";

type View =
  | { kind: "home" }
  | { kind: "prep"; workshop: WorkshopConfig | null }
  | { kind: "session"; workshop: WorkshopConfig; sessionId: string };

/**
 * Navigation minimale : bibliothèque, préparation, session. Tout est persisté par le serveur ;
 * l'interface ne garde que la vue courante.
 */
export function App() {
  const [view, setView] = useState<View>({ kind: "home" });
  const [notice, setNotice] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthInfo | null | "checking">("checking");

  // Un seul contrôle au chargement : moteur et voix réels si le serveur est joignable et configuré.
  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then(setHealth)
      .catch(() => setHealth(null));
    return () => controller.abort();
  }, []);

  const info = typeof health === "object" ? health : null;
  const live = Boolean(info?.llm.ready);
  const engineLabel = info ? `${info.llm.provider} · ${info.llm.model}` : "";
  const voiceReady = Boolean(info?.voice?.stt.ready && info?.voice?.tts.ready);
  const voiceLabel = info?.voice ? `${info.voice.stt.provider} · ${info.voice.tts.voice}` : "";

  const sessionWorkshop = view.kind === "session" ? view.workshop : null;
  const runner = useMemo(
    () => (live && sessionWorkshop ? createServerRunner(sessionWorkshop) : demoRunner),
    [live, sessionWorkshop],
  );

  const voiceOutput: VoiceOutput | null = useMemo(
    () => (voiceReady ? { synthesize: (text, signal) => synthesizeSpeech(text, signal), play: playAudioBlob } : null),
    [voiceReady],
  );

  async function openSession(workshopId: string) {
    setNotice(null);
    try {
      const [workshop, session] = await Promise.all([getWorkshop(workshopId), startSession(workshopId)]);
      setView({ kind: "session", workshop, sessionId: session.id });
    } catch (e: unknown) {
      setNotice(e instanceof Error ? e.message : "Impossible de lancer la session");
    }
  }

  async function editWorkshop(workshopId: string) {
    setNotice(null);
    try {
      setView({ kind: "prep", workshop: await getWorkshop(workshopId) });
    } catch (e: unknown) {
      setNotice(e instanceof Error ? e.message : "Atelier introuvable");
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 antialiased">
      {view.kind === "home" && (
        <>
          {notice && <p className="mx-auto mt-6 max-w-4xl rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-300">{notice}</p>}
          <Home
            onNew={() => setView({ kind: "prep", workshop: null })}
            onEdit={(id) => void editWorkshop(id)}
            onStart={(id) => void openSession(id)}
          />
        </>
      )}

      {view.kind === "prep" && (
        <WorkshopPrep
          initial={view.workshop ?? undefined}
          onCancel={() => setView({ kind: "home" })}
          onSaved={(workshop, start) => {
            if (start) void openSession(workshop.id);
            else setView({ kind: "home" });
          }}
        />
      )}

      {view.kind === "session" && (
        <AgentScreen
          key={view.sessionId}
          workshop={view.workshop}
          sessionId={view.sessionId}
          runTurn={runner}
          live={live}
          engineLabel={engineLabel}
          voiceReady={voiceReady}
          voiceOutput={voiceOutput}
          voiceLabel={voiceLabel}
          onEnd={() => setView({ kind: "home" })}
        />
      )}
    </main>
  );
}
