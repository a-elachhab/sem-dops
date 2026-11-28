import { describe, expect, it } from "vitest";
import { agentReducer, createInitialAgentState, type AgentState } from "./agentState";

const start = (): AgentState => createInitialAgentState("challenger");

function ask(state: AgentState, question: string, id = "q1"): AgentState {
  return agentReducer(state, {
    type: "QUESTION_SUBMITTED",
    id,
    question,
    createdAt: "2027-01-01T10:00:00.000Z",
  });
}

describe("agentReducer — parcours nominal", () => {
  it("enchaîne disponible → écoute → réflexion → parle → disponible", () => {
    let s = start();
    expect(s.status).toBe("available");

    s = agentReducer(s, { type: "MIC_ON" });
    expect(s.status).toBe("listening");
    expect(s.micActive).toBe(true);

    s = ask(s, "Cédric, challenge-nous");
    expect(s.status).toBe("thinking");
    expect(s.micActive).toBe(false);
    expect(s.pending?.question).toBe("Cédric, challenge-nous");

    s = agentReducer(s, { type: "RESPONSE_CHUNK", text: "Bonjour " });
    expect(s.status).toBe("speaking");
    expect(s.streamingAnswer).toBe("Bonjour ");

    s = agentReducer(s, { type: "RESPONSE_CHUNK", text: "à tous" });
    expect(s.streamingAnswer).toBe("Bonjour à tous");

    s = agentReducer(s, { type: "RESPONSE_DONE" });
    expect(s.status).toBe("available");
    expect(s.pending).toBeNull();
    expect(s.exchanges).toHaveLength(1);
    expect(s.exchanges[0]).toMatchObject({
      question: "Cédric, challenge-nous",
      answer: "Bonjour à tous",
      interrupted: false,
      mode: "challenger",
    });
  });
});

describe("agentReducer — interruption", () => {
  it("conserve la réponse partielle et marque l'échange comme interrompu", () => {
    let s = ask(start(), "Une question");
    s = agentReducer(s, { type: "RESPONSE_CHUNK", text: "Début de réponse" });
    s = agentReducer(s, { type: "INTERRUPT" });

    expect(s.status).toBe("available");
    expect(s.pending).toBeNull();
    expect(s.exchanges[0]).toMatchObject({ answer: "Début de réponse", interrupted: true });
  });

  it("n'ajoute rien si l'interruption arrive sans question en cours", () => {
    const s = agentReducer(start(), { type: "INTERRUPT" });
    expect(s.exchanges).toHaveLength(0);
  });

  it("ne perd pas la question précédente lorsqu'une nouvelle arrive", () => {
    let s = ask(start(), "Première", "q1");
    s = agentReducer(s, { type: "INTERRUPT" });
    s = ask(s, "Deuxième", "q2");
    s = agentReducer(s, { type: "RESPONSE_DONE" });
    expect(s.exchanges.map((e) => e.question)).toEqual(["Première", "Deuxième"]);
  });
});

describe("agentReducer — cas limites", () => {
  it("ignore une question vide et revient à disponible", () => {
    let s = agentReducer(start(), { type: "MIC_ON" });
    s = ask(s, "   ");
    expect(s.status).toBe("available");
    expect(s.pending).toBeNull();
    expect(s.exchanges).toHaveLength(0);
  });

  it("ignore le niveau audio quand le micro est coupé", () => {
    const s = agentReducer(start(), { type: "LEVEL", level: 0.8 });
    expect(s.level).toBe(0);
  });

  it("borne le niveau audio entre 0 et 1", () => {
    let s = agentReducer(start(), { type: "MIC_ON" });
    s = agentReducer(s, { type: "LEVEL", level: 4 });
    expect(s.level).toBe(1);
    s = agentReducer(s, { type: "LEVEL", level: Number.NaN });
    expect(s.level).toBe(0);
  });

  it("affiche l'erreur et conserve la question dans la transcription", () => {
    let s = ask(start(), "Question en échec");
    s = agentReducer(s, { type: "FAILED", message: "Service indisponible" });
    expect(s.notice).toBe("Service indisponible");
    expect(s.status).toBe("available");
    expect(s.exchanges[0]?.question).toBe("Question en échec");
  });

  it("limite la longueur du nom d'intervenant", () => {
    const s = agentReducer(start(), { type: "SET_SPEAKER", speaker: "x".repeat(200) });
    expect(s.speaker).toHaveLength(60);
  });
});

describe("agentReducer — fin de session", () => {
  it("termine la session et refuse toute nouvelle interaction", () => {
    let s = ask(start(), "En cours");
    s = agentReducer(s, { type: "CLOSE_SESSION" });
    expect(s.closed).toBe(true);
    expect(s.exchanges).toHaveLength(1);
    expect(s.exchanges[0]?.interrupted).toBe(true);

    const after = agentReducer(s, { type: "MIC_ON" });
    expect(after.micActive).toBe(false);
    expect(after.status).toBe("available");
    expect(ask(s, "Nouvelle").exchanges).toHaveLength(1);
  });

  it("change le mode d'intervention", () => {
    const s = agentReducer(start(), { type: "SET_MODE", mode: "contradictor" });
    expect(s.mode).toBe("contradictor");
  });
});

describe("agentReducer — voix", () => {
  it("passe en « Parle » pendant la lecture audio et revient à disponible à la fin", () => {
    let s = ask(start(), "Question");
    s = agentReducer(s, { type: "RESPONSE_CHUNK", text: "Réponse" });
    s = agentReducer(s, { type: "AUDIO_START" });
    expect(s.audioPlaying).toBe(true);
    expect(s.status).toBe("speaking");

    s = agentReducer(s, { type: "RESPONSE_DONE" });
    // Le texte est fini mais la voix lit encore : toujours « Parle ».
    expect(s.status).toBe("speaking");
    s = agentReducer(s, { type: "AUDIO_END" });
    expect(s.audioPlaying).toBe(false);
    expect(s.status).toBe("available");
  });

  it("garde l'écoute active si le micro est ouvert à la fin de la lecture", () => {
    let s = agentReducer(start(), { type: "MIC_ON" });
    s = agentReducer(s, { type: "AUDIO_START" });
    s = agentReducer(s, { type: "AUDIO_END" });
    expect(s.status).toBe("listening");
  });

  it("interrompre coupe aussi l'état de lecture", () => {
    let s = ask(start(), "Question");
    s = agentReducer(s, { type: "AUDIO_START" });
    s = agentReducer(s, { type: "INTERRUPT" });
    expect(s.audioPlaying).toBe(false);
    expect(s.status).toBe("available");
  });

  it("accumule les remarques non adressées, bornées à dix", () => {
    let s = start();
    for (let i = 0; i < 12; i++) {
      s = agentReducer(s, { type: "REMARK", id: `r${i}`, text: `Remarque ${i}`, createdAt: "t" });
    }
    expect(s.remarks).toHaveLength(10);
    expect(s.remarks[0]?.text).toBe("Remarque 2");
    expect(s.exchanges).toHaveLength(0);
  });

  it("consomme les remarques quand une question est posée", () => {
    let s = agentReducer(start(), { type: "REMARK", id: "r", text: "Avis", createdAt: "t" });
    s = ask(s, "Cédric, ton avis ?");
    expect(s.remarks).toEqual([]);
  });

  it("ignore une remarque vide", () => {
    const s = agentReducer(start(), { type: "REMARK", id: "r", text: "   ", createdAt: "t" });
    expect(s.remarks).toEqual([]);
  });
});

describe("agentReducer — présentation", () => {
  it("affiche le texte de présentation sans créer d'échange", () => {
    const s = agentReducer(start(), { type: "PRESENT", text: "Bonjour, je suis Cédric." });
    expect(s.presentation).toBe("Bonjour, je suis Cédric.");
    expect(s.exchanges).toHaveLength(0);
  });
});
