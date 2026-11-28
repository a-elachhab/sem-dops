import type { AgentMode, WorkshopDraft } from "@semagent/core";
import { ApiError } from "./api";
import type { WorkshopConfig } from "../types";
import type { Exchange } from "../state/agentState";

/** Bibliothèque persistée : ateliers, sessions et transcriptions (serveur). */

export interface WorkshopSummary {
  id: string;
  name: string;
  theme: string;
  documentCount: number;
  sessionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SessionMeta {
  id: string;
  workshopId: string;
  status: "active" | "closed";
  startedAt: string;
  endedAt: string | null;
  turnCount?: number;
}

export interface TurnItem {
  id: string;
  speaker: string;
  question: string;
  answer: string;
  mode: AgentMode;
  interrupted: boolean;
  createdAt: string;
}

export type WorkshopPayload = WorkshopDraft & { documentIds: string[] };

export async function listWorkshops(): Promise<WorkshopSummary[]> {
  return (await request<{ workshops: WorkshopSummary[] }>("/workshops")).workshops;
}

export function getWorkshop(id: string): Promise<WorkshopConfig> {
  return request<WorkshopConfig>(`/workshops/${id}`);
}

export function createWorkshop(payload: WorkshopPayload): Promise<WorkshopConfig> {
  return request<WorkshopConfig>("/workshops", { method: "POST", body: payload });
}

export function updateWorkshop(id: string, payload: WorkshopPayload): Promise<WorkshopConfig> {
  return request<WorkshopConfig>(`/workshops/${id}`, { method: "PUT", body: payload });
}

export async function deleteWorkshop(id: string): Promise<void> {
  await request<void>(`/workshops/${id}`, { method: "DELETE" });
}

export async function listSessions(workshopId: string): Promise<SessionMeta[]> {
  return (await request<{ sessions: SessionMeta[] }>(`/workshops/${workshopId}/sessions`)).sessions;
}

export function startSession(workshopId: string): Promise<SessionMeta> {
  return request<SessionMeta>(`/workshops/${workshopId}/sessions`, { method: "POST" });
}

export function getSession(id: string): Promise<{ session: SessionMeta; turns: TurnItem[] }> {
  return request(`/sessions/${id}`);
}

export async function endSession(id: string): Promise<void> {
  await request<SessionMeta>(`/sessions/${id}/end`, { method: "POST" });
}

export async function deleteSession(id: string): Promise<void> {
  await request<void>(`/sessions/${id}`, { method: "DELETE" });
}

/** Enregistre un échange terminé (ou interrompu) dans la transcription de la session. */
export async function saveTurn(sessionId: string, exchange: Exchange): Promise<void> {
  await request<TurnItem>(`/sessions/${sessionId}/turns`, {
    method: "POST",
    body: {
      speaker: exchange.speaker,
      question: exchange.question,
      answer: exchange.answer,
      mode: exchange.mode,
      interrupted: exchange.interrupted,
      createdAt: exchange.createdAt,
    },
  });
}

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? "GET",
    headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string; error?: string };
    if (body.message) return body.message;
    if (body.error === "session_closed") return "Cette session est terminée.";
    if (body.error === "workshop_not_found") return "Atelier introuvable.";
    if (body.error === "invalid_request") return "Données invalides : vérifiez les champs obligatoires.";
    return body.error ?? `Erreur HTTP ${res.status}`;
  } catch {
    return `Erreur HTTP ${res.status}`;
  }
}
