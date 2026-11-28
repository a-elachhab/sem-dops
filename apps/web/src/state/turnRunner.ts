import type { AgentMode } from "@semagent/core";
import { streamAgentTurn, type HistoryItem } from "../services/api";
import type { WorkshopConfig } from "../types";
import { runDemoTurn } from "./demoAgent";

export interface TurnRequest {
  question: string;
  remarks: string[];
  mode: AgentMode;
  history: HistoryItem[];
  signal: AbortSignal;
  onChunk: (text: string) => void;
}

/** Produit une réponse de l'agent, en streaming, annulable. */
export type TurnRunner = (request: TurnRequest) => Promise<void>;

/** Moteur simulé, utilisé quand aucun fournisseur LLM n'est disponible. */
export const demoRunner: TurnRunner = ({ mode, signal, onChunk }) =>
  runDemoTurn({ mode, signal, onChunk });

/** Moteur réel : le serveur construit le prompt et appelle le fournisseur configuré. */
export function createServerRunner(workshop: WorkshopConfig): TurnRunner {
  const { id: _id, documents, ...fields } = workshop;
  return async ({ question, remarks, mode, history, signal, onChunk }) => {
    await streamAgentTurn(
      {
        workshop: {
          name: fields.name,
          theme: fields.theme,
          objective: fields.objective,
          context: fields.context,
          problem: fields.problem,
          audience: fields.audience,
          expectedOutcome: fields.expectedOutcome,
          specificInstructions: fields.specificInstructions,
          agentExpertise: fields.agentExpertise,
          preferredPosture: fields.preferredPosture,
          language: fields.language,
        },
        documentIds: documents.map((d) => d.id),
        remarks,
        mode,
        history,
        question,
      },
      (event) => {
        if (event.type === "chunk") onChunk(event.text);
      },
      signal,
    );
  };
}
