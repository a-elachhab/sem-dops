import { FakeLLMProvider } from "@semagent/providers";
import type { AgentMode } from "@semagent/core";

/**
 * Fournisseur fictif de la phase 1 : aucune requête réseau, aucune donnée envoyée.
 * Les réponses sont figées par mode pour valider le rendu, le streaming et l'interruption.
 * Remplacé par le vrai moteur (Claude) en phase 2.
 */
const DEMO_REPLIES: Record<AgentMode, string> = {
  expert:
    "Sur ce type de sujet, une bonne pratique consiste à partir du problème métier, puis à définir des indicateurs de valeur avant de choisir la solution technique. Je peux détailler un exemple si vous le souhaitez.",
  challenger:
    "Je pense qu'il faut challenger un point : avons-nous identifié clairement la valeur métier attendue ? On risque de se concentrer sur la solution avant d'avoir démontré le problème à résoudre. Qui porte la responsabilité de cette valeur après le déploiement ?",
  creative:
    "Je vois trois pistes. Un pilote rapide sur un périmètre restreint, un socle commun réplicable, ou un déploiement par les pays les plus matures. Je privilégierais probablement une approche hybride, à valider avec vous.",
  facilitator:
    "Je résume ce que j'entends : le groupe est d'accord sur l'objectif, mais diverge sur le périmètre et sur le calendrier. Le point de blocage semble être la définition de la valeur attendue. Voulons-nous le trancher maintenant ?",
  contradictor:
    "Je prends volontairement une position contraire : cette initiative risque de coûter plus cher en maintenance qu'elle n'apporte en gains. Qu'est-ce qui nous permet d'affirmer le contraire aujourd'hui ?",
};

const THINKING_MS = 700;
const CHUNK_MS = 70;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

export interface DemoTurnOptions {
  mode: AgentMode;
  signal: AbortSignal;
  onChunk: (text: string) => void;
}

/** Simule le temps de réflexion puis le streaming de la réponse, annulable à tout moment. */
export async function runDemoTurn({ mode, signal, onChunk }: DemoTurnOptions): Promise<void> {
  await wait(THINKING_MS, signal);
  const llm = new FakeLLMProvider(DEMO_REPLIES[mode]);
  const stream = llm.stream({
    system: "",
    messages: [],
    signal,
  });
  for await (const chunk of stream) {
    if (signal.aborted) return;
    onChunk(chunk);
    await wait(CHUNK_MS, signal);
  }
}

/** Phrases de démonstration utilisées quand on relâche le bouton sans saisie. */
export const DEMO_QUESTIONS = [
  "Cédric, que penses-tu de cette proposition ?",
  "Cédric, challenge-nous sur cette idée.",
  "Cédric, propose-nous une autre approche.",
];
