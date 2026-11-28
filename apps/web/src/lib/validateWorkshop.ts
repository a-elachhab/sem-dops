import { AGENT_MODES, type WorkshopDraft } from "@semagent/core";

export type WorkshopErrors = Partial<Record<keyof WorkshopDraft, string>>;

const SUPPORTED_LANGUAGES = ["fr-FR", "en-US"];

/** Champs obligatoires pour lancer un atelier. Les autres sont facultatifs. */
const REQUIRED: (keyof WorkshopDraft)[] = [
  "name",
  "theme",
  "objective",
  "problem",
  "expectedOutcome",
];

export function validateWorkshop(draft: WorkshopDraft): WorkshopErrors {
  const errors: WorkshopErrors = {};

  for (const field of REQUIRED) {
    const value = draft[field];
    if (typeof value !== "string" || value.trim().length === 0) {
      errors[field] = "Champ obligatoire";
    }
  }

  if (draft.name.trim().length > 120) {
    errors.name = "120 caractères maximum";
  }
  if (!AGENT_MODES.includes(draft.preferredPosture)) {
    errors.preferredPosture = "Posture inconnue";
  }
  if (!SUPPORTED_LANGUAGES.includes(draft.language)) {
    errors.language = "Langue non prise en charge";
  }

  return errors;
}

export function hasErrors(errors: WorkshopErrors): boolean {
  return Object.keys(errors).length > 0;
}
