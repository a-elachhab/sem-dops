import { AGENT_MODES, MODE_LABELS, type AgentMode, type AgentStatus } from "@semagent/core";

export const STATUS_LABELS: Record<AgentStatus, string> = {
  available: "Disponible",
  listening: "Écoute",
  thinking: "Réflexion",
  speaking: "Parle",
};

const STATUS_STYLES: Record<AgentStatus, string> = {
  available: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  listening: "bg-sky-500/15 text-sky-300 ring-sky-500/30",
  thinking: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
  speaking: "bg-orange-500/15 text-orange-300 ring-orange-500/30",
};

export function StatusBadge({ status }: { status: AgentStatus }) {
  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium ring-1 ${STATUS_STYLES[status]}`}
    >
      <span
        className={`size-2 rounded-full bg-current ${status === "available" ? "" : "animate-pulse"}`}
        aria-hidden="true"
      />
      {STATUS_LABELS[status]}
    </span>
  );
}

/** Avatar de l'agent : initiale stylisée, anneau animé selon le statut. */
export function AgentAvatar({ name, status }: { name: string; status: AgentStatus }) {
  const ring =
    status === "speaking"
      ? "ring-orange-400 shadow-[0_0_60px_-10px_rgba(255,121,0,0.7)]"
      : status === "listening"
        ? "ring-sky-400 shadow-[0_0_50px_-12px_rgba(56,189,248,0.6)]"
        : status === "thinking"
          ? "ring-amber-400/70"
          : "ring-neutral-700";

  return (
    <div className="relative grid size-40 place-items-center md:size-52" aria-hidden="true">
      {status === "speaking" && (
        <span className="absolute inset-0 rounded-full bg-orange-500/20 animate-ping" />
      )}
      <div
        className={`relative grid size-full place-items-center rounded-full bg-gradient-to-br from-neutral-800 to-neutral-900 ring-2 transition-all duration-500 ${ring}`}
      >
        <span className="text-6xl font-light tracking-tight text-neutral-100 md:text-7xl">
          {name.charAt(0).toUpperCase()}
        </span>
      </div>
    </div>
  );
}

/** Barres de niveau audio. Le niveau est simulé en phase 1. */
export function LevelMeter({ level, active }: { level: number; active: boolean }) {
  const bars = 16;
  return (
    <div
      className="flex h-10 items-end gap-1"
      role="meter"
      aria-label="Niveau d'entrée audio"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(level * 100)}
    >
      {Array.from({ length: bars }, (_, i) => {
        const threshold = (i + 1) / bars;
        const lit = active && level >= threshold * 0.9;
        return (
          <span
            key={i}
            className={`w-1.5 rounded-full transition-all duration-100 ${
              lit ? "bg-sky-400" : "bg-neutral-800"
            }`}
            style={{ height: `${30 + (i / bars) * 70}%` }}
          />
        );
      })}
    </div>
  );
}

export function ModeSelector({
  value,
  onChange,
  disabled,
}: {
  value: AgentMode;
  onChange: (mode: AgentMode) => void;
  disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label="Mode d'intervention" className="flex flex-wrap gap-2">
      {AGENT_MODES.map((mode) => {
        const selected = mode === value;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={selected}
            title={MODE_LABELS[mode].description}
            disabled={disabled}
            onClick={() => onChange(mode)}
            className={`rounded-full px-3 py-1.5 text-sm transition disabled:opacity-40 ${
              selected
                ? "bg-neutral-100 text-neutral-900"
                : "bg-neutral-900 text-neutral-300 ring-1 ring-neutral-800 hover:ring-neutral-600"
            }`}
          >
            {MODE_LABELS[mode].label}
          </button>
        );
      })}
    </div>
  );
}
