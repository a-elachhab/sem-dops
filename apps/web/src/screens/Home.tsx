import { useCallback, useEffect, useState } from "react";
import { CEDRIC_PROFILE, MODE_LABELS } from "@semagent/core";
import {
  deleteSession,
  deleteWorkshop,
  getSession,
  listSessions,
  listWorkshops,
  type SessionMeta,
  type TurnItem,
  type WorkshopSummary,
} from "../services/library";

interface Props {
  onNew: () => void;
  onEdit: (workshopId: string) => void;
  onStart: (workshopId: string) => void;
}

/** Bibliothèque : ateliers enregistrés, lancement, modification, historique des sessions. */
export function Home({ onNew, onEdit, onStart }: Props) {
  const [workshops, setWorkshops] = useState<WorkshopSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setWorkshops(await listWorkshops());
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Impossible de charger les ateliers");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function remove(workshop: WorkshopSummary) {
    const ok = window.confirm(
      `Supprimer l'atelier « ${workshop.name} » ? Ses documents et l'historique de ses sessions seront supprimés définitivement.`,
    );
    if (!ok) return;
    try {
      await deleteWorkshop(workshop.id);
      if (openId === workshop.id) setOpenId(null);
      await reload();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Suppression impossible");
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 md:py-12">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-orange-400">Ateliers</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-100">Mes ateliers</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Configurez un atelier, puis lancez une session avec {CEDRIC_PROFILE.name}.
          </p>
        </div>
        <button
          type="button"
          onClick={onNew}
          className="rounded-full bg-orange-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 hover:bg-orange-400"
        >
          Nouvel atelier
        </button>
      </header>

      {error && <p className="mb-6 rounded-lg bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      {workshops === null && !error && <p className="text-sm text-neutral-500">Chargement…</p>}

      {workshops?.length === 0 && (
        <div className="rounded-2xl border border-dashed border-neutral-700 p-10 text-center text-sm text-neutral-400">
          Aucun atelier pour l'instant. Créez le premier pour préparer une session.
        </div>
      )}

      <ul className="space-y-4">
        {workshops?.map((w) => (
          <li key={w.id} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="truncate text-lg font-semibold text-neutral-100">{w.name}</h2>
                <p className="truncate text-sm text-neutral-400">{w.theme}</p>
                <p className="mt-2 text-xs text-neutral-500">
                  Modifié {formatDate(w.updatedAt)} · {w.documentCount} document{w.documentCount > 1 ? "s" : ""} ·{" "}
                  {w.sessionCount} session{w.sessionCount > 1 ? "s" : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onStart(w.id)}
                  className="rounded-full bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-white"
                >
                  Lancer
                </button>
                <button
                  type="button"
                  onClick={() => onEdit(w.id)}
                  className="rounded-full px-4 py-2 text-sm text-neutral-300 ring-1 ring-neutral-700 hover:ring-neutral-500"
                >
                  Modifier
                </button>
                <button
                  type="button"
                  aria-expanded={openId === w.id}
                  onClick={() => setOpenId(openId === w.id ? null : w.id)}
                  className="rounded-full px-4 py-2 text-sm text-neutral-300 ring-1 ring-neutral-700 hover:ring-neutral-500"
                >
                  Historique
                </button>
                <button
                  type="button"
                  onClick={() => void remove(w)}
                  className="rounded-full px-4 py-2 text-sm text-neutral-500 hover:text-red-300"
                >
                  Supprimer
                </button>
              </div>
            </div>
            {openId === w.id && <SessionHistory workshopId={w.id} />}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SessionHistory({ workshopId }: { workshopId: string }) {
  const [sessions, setSessions] = useState<SessionMeta[] | null>(null);
  const [openSession, setOpenSession] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setSessions(await listSessions(workshopId));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Historique indisponible");
    }
  }, [workshopId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (error) return <p className="mt-4 text-sm text-red-300">{error}</p>;
  if (!sessions) return <p className="mt-4 text-sm text-neutral-500">Chargement de l'historique…</p>;
  if (sessions.length === 0) return <p className="mt-4 text-sm text-neutral-500">Aucune session pour cet atelier.</p>;

  return (
    <div className="mt-4 space-y-3 border-t border-neutral-800 pt-4">
      {sessions.map((s) => (
        <div key={s.id} className="rounded-xl border border-neutral-800 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-neutral-300">
              {formatDate(s.startedAt)} · {s.turnCount ?? 0} échange{(s.turnCount ?? 0) > 1 ? "s" : ""} ·{" "}
              <span className={s.status === "active" ? "text-emerald-300" : "text-neutral-500"}>
                {s.status === "active" ? "en cours" : "terminée"}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setOpenSession(openSession === s.id ? null : s.id)}
              className="text-xs text-neutral-300 hover:text-white"
            >
              {openSession === s.id ? "Masquer" : "Voir la transcription"}
            </button>
          </div>
          {openSession === s.id && (
            <SessionTranscript
              sessionId={s.id}
              onDeleted={() => {
                setOpenSession(null);
                void reload();
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function SessionTranscript({ sessionId, onDeleted }: { sessionId: string; onDeleted: () => void }) {
  const [turns, setTurns] = useState<TurnItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getSession(sessionId)
      .then((d) => setTurns(d.turns))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Transcription indisponible"));
  }, [sessionId]);

  async function remove() {
    if (!window.confirm("Supprimer définitivement cette transcription ?")) return;
    try {
      await deleteSession(sessionId);
      onDeleted();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Suppression impossible");
    }
  }

  return (
    <div className="mt-4 space-y-3">
      {error && <p className="text-sm text-red-300">{error}</p>}
      {turns?.length === 0 && <p className="text-sm text-neutral-500">Aucun échange enregistré.</p>}
      {turns?.map((t) => (
        <article key={t.id} className="space-y-1 text-sm">
          <p className="text-xs text-neutral-500">
            {t.speaker} · {MODE_LABELS[t.mode].label} · {formatDate(t.createdAt)}
          </p>
          <p className="text-neutral-300">« {t.question} »</p>
          <p className="text-neutral-100">
            {t.answer || <span className="text-neutral-500">Aucune réponse.</span>}
            {t.interrupted && <span className="ml-2 text-xs text-neutral-500">(interrompue)</span>}
          </p>
        </article>
      ))}
      <div className="flex justify-end">
        <button type="button" onClick={() => void remove()} className="text-xs text-neutral-500 hover:text-red-300">
          Supprimer la transcription
        </button>
      </div>
    </div>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
