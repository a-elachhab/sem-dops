const SENTENCE_END = /[.!?…]+(?=\s|$)/g;

/**
 * Extrait les phrases complètes d'un texte en cours de streaming, pour lancer la synthèse
 * dès la première phrase. Les fragments trop courts sont regroupés (minChars) pour éviter
 * une voix hachée. Le reste, incomplet, est renvoyé pour le prochain paquet.
 */
export function takeSentences(
  buffer: string,
  minChars = 60,
): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let carry = "";
  let consumed = 0;

  for (const match of buffer.matchAll(SENTENCE_END)) {
    const end = (match.index ?? 0) + match[0].length;
    carry += buffer.slice(consumed, end);
    consumed = end;
    if (carry.trim().length >= minChars) {
      sentences.push(carry.trim());
      carry = "";
    }
  }

  // Ce qui reste après la dernière fin de phrase est gardé en attente.
  const rest = carry + buffer.slice(consumed);
  return { sentences, rest };
}

/** Dernier morceau, en fin de réponse : tout ce qui reste est lu, même sans ponctuation finale. */
export function flushRemainder(rest: string): string | null {
  const text = rest.trim();
  return text.length > 0 ? text : null;
}
