import { describe, expect, it } from "vitest";
import { checkResponse, countWords } from "./quality.js";

const find = (checks: ReturnType<typeof checkResponse>, name: string) => checks.find((c) => c.name === name);

describe("countWords", () => {
  it("compte les mots, sans compter la ponctuation seule", () => {
    expect(countWords("Oui, bien sûr — je pense : voilà.")).toBe(6);
    expect(countWords("   ")).toBe(0);
  });
});

describe("checkResponse", () => {
  const good =
    "Je pense qu'il faut challenger un point : avons-nous identifié clairement la valeur métier attendue ? " +
    "On risque de se concentrer sur la solution technologique avant d'avoir démontré le problème à résoudre. " +
    "Qui portera la création de valeur après le déploiement, et sur quel périmètre ?";

  it("accepte une réponse orale en prose, courte et qui pose une question", () => {
    const checks = checkResponse(good, { minWords: 20, maxWords: 130, requiresQuestion: true });
    expect(checks.every((c) => c.passed)).toBe(true);
  });

  it("signale une réponse trop longue pour l'oral", () => {
    const long = Array.from({ length: 200 }, () => "mot").join(" ");
    expect(find(checkResponse(long, { maxWords: 130 }), "longueur orale")?.passed).toBe(false);
  });

  it("signale une liste à puces", () => {
    const listed = "Trois pistes :\n- un pilote rapide\n- un socle commun\n- une approche hybride";
    expect(find(checkResponse(listed), "pas de liste à puces")?.passed).toBe(false);
  });

  it("signale une flatterie d'ouverture", () => {
    expect(find(checkResponse("Vous avez raison, c'est une excellente idée."), "pas de flatterie d'ouverture")?.passed).toBe(false);
    expect(find(checkResponse("Non, je ne suis pas d'accord sur ce point."), "pas de flatterie d'ouverture")?.passed).toBe(true);
  });

  it("signale l'absence de question quand elle est attendue", () => {
    expect(find(checkResponse("Je constate un risque.", { requiresQuestion: true }), "pose une question")?.passed).toBe(false);
  });

  it("signale un chiffre qui ne figure pas dans le contexte", () => {
    const context = "Budget validé : 250 k€ pour le pilote.";
    const invented = checkResponse("Le ROI atteindra 37 % dès la première année.", { sourceText: context });
    expect(find(invented, "aucun chiffre inventé")?.passed).toBe(false);
    expect(find(invented, "aucun chiffre inventé")?.detail).toContain("37");
  });

  it("accepte un chiffre repris du contexte", () => {
    const context = "Budget validé : 250 k€ pour le pilote.";
    const ok = checkResponse("Avec 250 k€, le pilote reste limité.", { sourceText: context });
    expect(find(ok, "aucun chiffre inventé")?.passed).toBe(true);
  });

  it("ne confond pas une année ou un petit nombre avec un chiffre inventé", () => {
    const ok = checkResponse("Il reste deux étapes avant le comité.", { sourceText: "Comité prévu." });
    expect(find(ok, "aucun chiffre inventé")?.passed).toBe(true);
  });
});
