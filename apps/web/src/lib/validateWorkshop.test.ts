import { describe, expect, it } from "vitest";
import { createEmptyWorkshopDraft, type WorkshopDraft } from "@semagent/core";
import { hasErrors, validateWorkshop } from "./validateWorkshop";

function filled(): WorkshopDraft {
  return {
    ...createEmptyWorkshopDraft(),
    name: "Atelier test",
    theme: "IA",
    objective: "Décider",
    problem: "Valeur non démontrée",
    expectedOutcome: "Un pilote retenu",
  };
}

describe("validateWorkshop", () => {
  it("exige les champs obligatoires", () => {
    const errors = validateWorkshop(createEmptyWorkshopDraft());
    expect(Object.keys(errors).sort()).toEqual(
      ["expectedOutcome", "name", "objective", "problem", "theme"].sort(),
    );
    expect(hasErrors(errors)).toBe(true);
  });

  it("considère un champ rempli uniquement d'espaces comme vide", () => {
    const errors = validateWorkshop({ ...filled(), name: "   " });
    expect(errors.name).toBe("Champ obligatoire");
  });

  it("accepte un atelier complet, sans champs facultatifs", () => {
    expect(hasErrors(validateWorkshop(filled()))).toBe(false);
  });

  it("refuse une langue non prise en charge", () => {
    const errors = validateWorkshop({ ...filled(), language: "de-DE" });
    expect(errors.language).toBeDefined();
  });

  it("refuse un nom trop long", () => {
    const errors = validateWorkshop({ ...filled(), name: "a".repeat(121) });
    expect(errors.name).toBe("120 caractères maximum");
  });
});
