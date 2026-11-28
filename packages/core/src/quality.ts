/**
 * Contrôles automatiques de qualité d'une réponse de Cédric. Ils détectent les défauts
 * mesurables (longueur orale, listes, chiffres inventés, flatterie, absence de question).
 * Ils ne remplacent pas le jugement humain sur la pertinence du challenge.
 */

export interface QualityCriteria {
  /** Bornes de longueur, en mots (≈ 15 à 45 secondes à l'oral). */
  minWords?: number;
  maxWords?: number;
  /** La réponse doit poser au moins une question (facilitation, challenge). */
  requiresQuestion?: boolean;
  /** Texte de référence : tout chiffre présent dans la réponse doit y figurer. */
  sourceText?: string;
}

export interface QualityCheck {
  name: string;
  passed: boolean;
  detail?: string;
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

const LIST_LINE = /^\s*(?:[-*•]|\d+[.)])\s+/m;
const FLATTERY = /^\s*(?:vous avez (?:tout à fait )?raison|absolument|tout à fait|excellente? (?:question|idée))\b/i;
const FIGURE = /\d[\d  .,]*\s*(?:%|€|k€|M€|millions?|milliards?)?/giu;

/** Chiffres significatifs : au moins 3 chiffres, ou un chiffre accompagné d'une unité. */
function significantFigures(text: string): string[] {
  return [...text.matchAll(FIGURE)]
    .map((m) => m[0].trim())
    .filter((raw) => /%|€|millions?|milliards?/i.test(raw) || raw.replace(/\D/g, "").length >= 3)
    .map((raw) => raw.replace(/\D/g, ""));
}

export function checkResponse(answer: string, criteria: QualityCriteria = {}): QualityCheck[] {
  const checks: QualityCheck[] = [];
  const words = countWords(answer);

  if (criteria.minWords !== undefined || criteria.maxWords !== undefined) {
    const min = criteria.minWords ?? 0;
    const max = criteria.maxWords ?? Number.POSITIVE_INFINITY;
    checks.push({
      name: "longueur orale",
      passed: words >= min && words <= max,
      detail: `${words} mots (attendu ${min}–${max === Number.POSITIVE_INFINITY ? "∞" : max})`,
    });
  }

  checks.push({
    name: "pas de liste à puces",
    passed: !LIST_LINE.test(answer),
    detail: LIST_LINE.test(answer) ? "liste détectée : une réponse orale est en prose" : undefined,
  });

  checks.push({
    name: "pas de flatterie d'ouverture",
    passed: !FLATTERY.test(answer),
    detail: FLATTERY.test(answer) ? "la réponse commence par un acquiescement" : undefined,
  });

  if (criteria.requiresQuestion) {
    checks.push({
      name: "pose une question",
      passed: answer.includes("?"),
    });
  }

  if (criteria.sourceText !== undefined) {
    const sourceDigits = criteria.sourceText.replace(/\D/g, "");
    const unsourced = significantFigures(answer).filter((n) => !criteria.sourceText?.includes(n) && !sourceDigits.includes(n));
    checks.push({
      name: "aucun chiffre inventé",
      passed: unsourced.length === 0,
      detail: unsourced.length > 0 ? `chiffre(s) absent(s) du contexte : ${unsourced.join(", ")}` : undefined,
    });
  }

  return checks;
}
