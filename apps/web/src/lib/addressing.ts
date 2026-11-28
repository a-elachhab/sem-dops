/** Minuscules sans accents, pour reconnaître « Cédric », « cedric » ou « CEDRIC ». */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/**
 * Vrai si le participant interpelle l'agent par son prénom. La reconnaissance vocale produit
 * parfois une variante (« Cedrik », « Sédrick ») : on accepte quelques lettres d'écart,
 * seulement pour les prénoms assez longs, afin d'éviter les faux positifs.
 * Ce n'est pas un wake word audio : la décision se prend sur la transcription.
 */
export function isAddressed(transcript: string, agentName: string): boolean {
  const name = normalize(agentName);
  if (name.length === 0) return false;
  const words = normalize(transcript).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // Tolérance d'erreur : 2 lettres pour un prénom d'au moins 6 lettres, 1 pour 5 lettres, sinon 0.
  const tolerance = name.length >= 6 ? 2 : name.length >= 5 ? 1 : 0;
  return words.some((word) => word === name || (tolerance > 0 && levenshtein(word, name) <= tolerance));
}

/** Distance d'édition (insertions, suppressions, substitutions). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min((current[j - 1] ?? 0) + 1, (previous[j] ?? 0) + 1, (previous[j - 1] ?? 0) + cost);
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}
