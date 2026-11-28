import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { createEmptyWorkshopDraft } from "@semagent/core";
import { AgentScreen } from "./AgentScreen";
import { WorkshopPrep } from "./WorkshopPrep";
import { Home } from "./Home";
import { demoRunner } from "../state/turnRunner";
import type { WorkshopConfig } from "../types";

const workshop: WorkshopConfig = {
  ...createEmptyWorkshopDraft(),
  id: "w1",
  name: "Atelier OMEA test",
  theme: "Cadrage IA",
  objective: "Décider",
  problem: "Valeur",
  expectedOutcome: "Pilote",
  documents: [],
  createdAt: "2027-01-01T10:00:00.000Z",
  updatedAt: "2027-01-01T10:00:00.000Z",
};

// Le rendu serveur échappe les apostrophes : on compare la forme HTML.
const esc = (s: string) => s.replace(/'/g, "&#x27;");

describe("WorkshopPrep", () => {
  it("affiche tous les champs de préparation demandés et les deux actions d'enregistrement", () => {
    const html = renderToString(<WorkshopPrep onSaved={() => {}} onCancel={() => {}} />);
    for (const label of [
      "Nom de l'atelier",
      "Thématique",
      "Objectif",
      "Contexte",
      "Problématique à résoudre",
      "Participants ou audience",
      "Résultat attendu",
      "Consignes spécifiques",
      "Expertise attendue de l'agent",
      "Posture privilégiée",
      "Langue",
      "Documents de référence",
    ]) {
      expect(html).toContain(esc(label));
    }
    expect(html).toContain("Enregistrer et lancer");
    expect(html).toContain(esc("Configurer l'atelier"));
  });

  it("passe en mode modification quand un atelier existant est fourni", () => {
    const html = renderToString(<WorkshopPrep initial={workshop} onSaved={() => {}} onCancel={() => {}} />);
    expect(html).toContain(esc("Modifier l'atelier"));
    expect(html).toContain("Atelier OMEA test");
  });
});

describe("Home", () => {
  it("affiche la bibliothèque en attente de chargement", () => {
    const html = renderToString(<Home onNew={() => {}} onEdit={() => {}} onStart={() => {}} />);
    expect(html).toContain("Mes ateliers");
    expect(html).toContain("Nouvel atelier");
    expect(html).toContain("Chargement");
  });
});

describe("AgentScreen", () => {
  it("affiche l'agent, son statut et les modes d'intervention", () => {
    const html = renderToString(
      <AgentScreen
        workshop={workshop}
        sessionId="s1"
        onEnd={() => {}}
        runTurn={demoRunner}
        live={false}
        engineLabel=""
        voiceReady={false}
        voiceOutput={null}
        voiceLabel=""
      />,
    );
    expect(html).toContain("Cédric");
    expect(html).toContain("Disponible");
    expect(html).toContain("Parler");
    for (const mode of ["Expert", "Challenger", "Créatif", "Facilitateur", "Contradicteur"]) {
      expect(html).toContain(mode);
    }
    expect(html).toContain("Terminer la session");
    expect(html).toContain("Atelier OMEA test");
  });
});
