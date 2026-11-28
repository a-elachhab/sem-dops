import type { WorkshopDraft } from "./domain.js";

export interface PresentationInput {
  agentName: string;
  workshop: Pick<
    WorkshopDraft,
    "name" | "theme" | "objective" | "context" | "problem" | "audience" | "expectedOutcome" | "specificInstructions"
  >;
}

/**
 * Présentation d'ouverture de l'agent, lue à voix haute en début de session (environ 2 minutes).
 * Texte construit à partir des champs de l'atelier et des commandes réelles de l'interface :
 * aucune affirmation n'est générée par un modèle, donc aucune hallucination possible ici.
 */
export function buildPresentation({ agentName, workshop }: PresentationInput): string {
  const paragraphs: string[] = [];

  paragraphs.push(
    `Bonjour, et bienvenue. Je suis ${agentName}, votre assistant et agent de réflexion autour du sujet de cet atelier.`,
  );

  paragraphs.push(
    "Mon rôle : vous aider à réfléchir, apporter une expertise, challenger les propositions, repérer les risques et les hypothèses non vérifiées, et faire émerger les décisions à prendre. Je ne décide pas à votre place, et je ne prétends pas savoir ce que vous ne m'avez pas dit.",
  );

  const context: string[] = [`L'atelier s'intitule « ${workshop.name} ». Sa thématique est : ${workshop.theme}.`];
  context.push(`L'objectif est : ${workshop.objective}.`);
  if (workshop.context.trim()) context.push(`Le contexte : ${workshop.context.trim()}`);
  context.push(`La problématique à résoudre : ${workshop.problem}.`);
  context.push(`Le résultat attendu : ${workshop.expectedOutcome}.`);
  if (workshop.audience.trim()) context.push(`Vous êtes : ${workshop.audience.trim()}.`);
  paragraphs.push(`Le contexte de l'atelier. ${context.join(" ")}`);

  const rules = [
    "Une seule personne parle à la fois, et chacun peut intervenir librement.",
    "En mode conversation, je ne réponds que lorsqu'on m'interpelle par mon prénom. Les autres propos restent pris en compte comme contexte, sans réponse de ma part.",
  ];
  if (workshop.specificInstructions.trim()) {
    rules.push(`Consignes spécifiques de cet atelier : ${workshop.specificInstructions.trim()}`);
  }
  paragraphs.push(`Les règles de l'atelier. ${rules.join(" ")}`);

  paragraphs.push(
    "Comment m'interroger. Vous avez trois façons de me parler. Le bouton Parler : maintenez-le pendant que vous parlez, puis relâchez-le, ou utilisez la barre d'espace. Le mode conversation : activez-le, et le micro reste ouvert ; un voyant rouge indique qu'il écoute, et le bouton Couper le micro le ferme immédiatement. Ou bien écrivez votre question dans la zone de saisie.",
  );

  paragraphs.push(
    "Pour me donner la parole, dites simplement mon prénom. Pour m'interrompre, cliquez sur le bouton Interrompre, ou commencez à parler : ma réponse s'arrête. Vous pouvez choisir mon mode d'intervention, expert, challenger, créatif, facilitateur ou contradicteur, et couper ma voix avec le bouton Voix de l'agent.",
  );

  paragraphs.push(
    "La transcription des échanges s'affiche à droite. À la fin de la session, vous pouvez la relire, la supprimer, ou revenir aux ateliers.",
  );

  paragraphs.push("Quand vous êtes prêts, posez votre première question, ou dites simplement mon prénom.");

  return paragraphs.join("\n\n");
}
