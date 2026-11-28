import { describe, expect, it } from "vitest";
import { buildPresentation } from "./presentation.js";

const workshop = {
  name: "Cadrage IA OMEA",
  theme: "Industrialisation des cas d'usage",
  objective: "Décider du périmètre du pilote",
  context: "Trois pays candidats, budget validé.",
  problem: "La valeur métier n'est pas démontrée",
  audience: "Comité de direction pays, 12 personnes",
  expectedOutcome: "Un pays pilote retenu",
  specificInstructions: "Parler en termes de décisions.",
};

describe("buildPresentation", () => {
  it("se présente, puis explique le contexte, les règles et les commandes", () => {
    const text = buildPresentation({ agentName: "Cédric", workshop });
    expect(text.startsWith("Bonjour, et bienvenue. Je suis Cédric")).toBe(true);
    expect(text).toContain("Cadrage IA OMEA");
    expect(text).toContain("Un pays pilote retenu");
    expect(text).toContain("Comité de direction pays");
    expect(text).toContain("Parler en termes de décisions");
    for (const command of ["Parler", "Couper le micro", "Interrompre", "Voix de l'agent", "barre d'espace"]) {
      expect(text).toContain(command);
    }
  });

  it("tient en 1 à 3 minutes de parole", () => {
    const words = buildPresentation({ agentName: "Cédric", workshop }).split(/\s+/).length;
    // Environ 150 mots par minute à l'oral.
    expect(words).toBeGreaterThan(250);
    expect(words).toBeLessThan(450);
  });

  it("omet les sections facultatives vides, sans laisser de trou", () => {
    const text = buildPresentation({
      agentName: "Cédric",
      workshop: { ...workshop, context: "  ", audience: "", specificInstructions: "" },
    });
    expect(text).not.toContain("Le contexte :");
    expect(text).not.toContain("Vous êtes :");
    expect(text).not.toContain("Consignes spécifiques");
    expect(text).not.toContain("undefined");
  });

  it("n'annonce que des commandes présentes dans l'interface", () => {
    const text = buildPresentation({ agentName: "Cédric", workshop });
    expect(text).not.toMatch(/bouton (Envoyer|Valider|Ouvrir)/);
  });
});
