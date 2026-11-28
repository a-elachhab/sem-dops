/** Minuscules sans accents, pour reconnaître « Cédric », « cedric » ou « CEDRIC ». */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/**
 * Vrai si le participant interpelle l'agent par son prénom, en mot entier.
 * Ce n'est pas un wake word audio : la décision se prend sur la transcription.
 */
export function isAddressed(transcript: string, agentName: string): boolean {
  const name = normalize(agentName);
  if (name.length === 0) return false;
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(name)}([^\\p{L}\\p{N}]|$)`, "u");
  return pattern.test(normalize(transcript));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
