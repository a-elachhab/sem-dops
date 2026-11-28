import type { AgentMode, WorkshopDraft } from "@semagent/core";

/** Appels au backend, toujours via /api (proxy Vite). Aucune clé ne transite par le navigateur. */

export interface HealthInfo {
  status: string;
  llm: { provider: string; model: string; ready: boolean };
  voice?: {
    stt: { provider: string; ready: boolean };
    tts: { provider: string; ready: boolean; voice: string };
  };
  missingConfig: string[];
}

export interface UploadedDocument {
  id: string;
  name: string;
  kind: string;
  size: number;
  characters: number;
  truncated: boolean;
}

export interface HistoryItem {
  speaker?: string;
  question: string;
  answer: string;
}

export type TurnEvent =
  | { type: "meta"; documentsIncluded: number; documentsTruncated: number; turnsOmitted: number }
  | { type: "chunk"; text: string }
  | { type: "timing"; firstTokenMs: number }
  | { type: "done" }
  | { type: "error"; message: string };

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthInfo> {
  const res = await fetch("/api/health", { signal });
  if (!res.ok) throw new ApiError(`Serveur indisponible (HTTP ${res.status})`, res.status);
  return (await res.json()) as HealthInfo;
}

export async function uploadDocument(file: File): Promise<UploadedDocument> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch("/api/documents", { method: "POST", body: form });
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  return (await res.json()) as UploadedDocument;
}

export async function deleteDocument(id: string): Promise<void> {
  await fetch(`/api/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export interface TurnPayload {
  workshop: Pick<
    WorkshopDraft,
    | "name"
    | "theme"
    | "objective"
    | "context"
    | "problem"
    | "audience"
    | "expectedOutcome"
    | "specificInstructions"
    | "agentExpertise"
    | "preferredPosture"
    | "language"
  >;
  documentIds: string[];
  remarks: string[];
  mode: AgentMode;
  history: HistoryItem[];
  question: string;
}

/**
 * Envoie un tour de parole et consomme le flux NDJSON au fil de l'eau.
 * Lève une erreur si le serveur refuse la requête ou si la génération échoue.
 */
export async function streamAgentTurn(
  payload: TurnPayload,
  onEvent: (event: TurnEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/agent/turn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  if (!res.body) throw new ApiError("Réponse vide du serveur", res.status);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseNdjson(buffer);
    buffer = rest;
    for (const event of events) {
      if (event.type === "error") throw new ApiError(event.message, 500);
      onEvent(event);
    }
  }
  buffer += decoder.decode();
  const tail = parseNdjson(buffer + "\n");
  for (const event of tail.events) {
    if (event.type === "error") throw new ApiError(event.message, 500);
    onEvent(event);
  }
}

/**
 * Découpe un tampon NDJSON en événements complets. La dernière ligne, si elle est
 * incomplète, est renvoyée dans `rest` pour être complétée par le prochain paquet.
 */
export function parseNdjson(buffer: string): { events: TurnEvent[]; rest: string } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  const events: TurnEvent[] = [];
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    try {
      events.push(JSON.parse(line) as TurnEvent);
    } catch {
      // Ligne non JSON : ignorée plutôt que de casser toute la réponse.
    }
  }
  return { events, rest };
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; error?: string };
    return body.message ?? body.error ?? `Erreur HTTP ${res.status}`;
  } catch {
    return `Erreur HTTP ${res.status}`;
  }
}
