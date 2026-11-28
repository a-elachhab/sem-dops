/**
 * Modèle de domaine partagé (indépendant des fournisseurs et du transport).
 * Ces types seront consommés par le serveur, le frontend et le moteur d'agent.
 */

/** Modes d'intervention de l'agent. */
export const AGENT_MODES = [
  "expert",
  "challenger",
  "creative",
  "facilitator",
  "contradictor",
] as const;
export type AgentMode = (typeof AGENT_MODES)[number];

/** Configuration d'un agent : tout est data, rien n'est codé en dur par agent. */
export interface AgentProfile {
  id: string;
  name: string;
  avatarUrl?: string;
  description: string;
  expertise: string;
  systemPrompt: string;
  personality: string;
  availableModes: AgentMode[];
  defaultMode: AgentMode;
  languages: { default: string; additional: string[] };
  llmModel: string;
  voice: { provider: string; voiceId: string };
}

/** Atelier configuré avant la session. */
export interface Workshop {
  id: string;
  name: string;
  theme: string;
  objective: string;
  context: string;
  problem: string;
  audience: string;
  expectedOutcome: string;
  specificInstructions: string;
  agentExpertise: string;
  preferredPosture: AgentMode;
  language: string;
  referenceDocumentIds: string[];
  createdAt: string;
}

/** Qui a pris la parole. */
export interface Speaker {
  /** Libellé saisi ou sélectionné (pas d'identification automatique au MVP). */
  label: string;
}

/** Un tour de parole dans une session. */
export interface Turn {
  id: string;
  sessionId: string;
  role: "participant" | "agent";
  speaker?: Speaker;
  text: string;
  mode?: AgentMode;
  createdAt: string;
}

/** Statut affiché sur l'écran de l'agent. */
export type AgentStatus = "available" | "listening" | "thinking" | "speaking";

export interface Session {
  id: string;
  workshopId: string;
  agentId: string;
  status: "active" | "closed";
  startedAt: string;
  endedAt?: string;
}

/** Brouillon d'atelier saisi dans l'écran de préparation (avant persistance). */
export type WorkshopDraft = Omit<Workshop, "id" | "createdAt" | "referenceDocumentIds">;
