import { describe, expect, it } from "vitest";
import { encodeWav } from "./wav";
import { EnergyVad } from "./vad";
import { flushRemainder, takeSentences } from "./sentences";
import { SpeechQueue } from "./speechQueue";
import { isAddressed, normalize } from "../lib/addressing";

describe("encodeWav", () => {
  it("produit un en-tête WAV PCM 16 bits mono 16 kHz valide", async () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1]);
    const blob = encodeWav(samples, 16000);
    const view = new DataView(await blob.arrayBuffer());
    const ascii = (o: number, n: number) =>
      String.fromCharCode(...Array.from({ length: n }, (_, i) => view.getUint8(o + i)));

    expect(ascii(0, 4)).toBe("RIFF");
    expect(ascii(8, 4)).toBe("WAVE");
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(samples.length * 2);
    expect(blob.size).toBe(44 + samples.length * 2);
  });

  it("borne les échantillons hors plage et conserve les signes", async () => {
    const blob = encodeWav(new Float32Array([2, -2]));
    const view = new DataView(await blob.arrayBuffer());
    expect(view.getInt16(44, true)).toBe(0x7fff);
    expect(view.getInt16(46, true)).toBe(-0x8000);
  });
});

describe("EnergyVad", () => {
  it("ignore un bref claquement sous la durée minimale", () => {
    const vad = new EnergyVad({ threshold: 0.1, minSpeechMs: 250, endSilenceMs: 500 });
    expect(vad.feed(0.5, 0)).toBeNull();
    expect(vad.feed(0.5, 100)).toBeNull();
    expect(vad.feed(0, 150)).toBeNull();
    expect(vad.isSpeaking).toBe(false);
  });

  it("signale le début puis la fin après un silence suffisant", () => {
    const vad = new EnergyVad({ threshold: 0.1, minSpeechMs: 200, endSilenceMs: 500 });
    expect(vad.feed(0.4, 0)).toBeNull();
    expect(vad.feed(0.4, 250)).toBe("speech-start");
    expect(vad.feed(0.4, 400)).toBeNull();
    expect(vad.feed(0, 500)).toBeNull();
    expect(vad.feed(0, 900)).toBe("speech-end");
    expect(vad.isSpeaking).toBe(false);
  });

  it("ne coupe pas une pause courte au milieu d'une phrase", () => {
    const vad = new EnergyVad({ threshold: 0.1, minSpeechMs: 100, endSilenceMs: 800 });
    vad.feed(0.4, 0);
    expect(vad.feed(0.4, 150)).toBe("speech-start");
    expect(vad.feed(0, 500)).toBeNull();
    expect(vad.feed(0.4, 700)).toBeNull();
    expect(vad.isSpeaking).toBe(true);
  });

  it("coupe de force un segment trop long", () => {
    const vad = new EnergyVad({ threshold: 0.1, minSpeechMs: 100, maxUtteranceMs: 1000, endSilenceMs: 5000 });
    vad.feed(0.4, 0);
    expect(vad.feed(0.4, 150)).toBe("speech-start");
    expect(vad.feed(0.4, 600)).toBeNull();
    expect(vad.feed(0.4, 1200)).toBe("speech-end");
  });
});

describe("takeSentences", () => {
  it("garde en attente le texte sans fin de phrase", () => {
    expect(takeSentences("Une réponse qui continue encore")).toEqual({
      sentences: [],
      rest: "Une réponse qui continue encore",
    });
  });

  it("extrait les phrases assez longues et regroupe les fragments courts", () => {
    const text = "Oui. Je pense que cette proposition mérite un vrai examen avant tout déploiement. Et ensuite ";
    const { sentences, rest } = takeSentences(text, 40);
    expect(sentences).toEqual(["Oui. Je pense que cette proposition mérite un vrai examen avant tout déploiement."]);
    expect(rest).toBe(" Et ensuite ");
  });

  it("ne coupe pas au milieu d'un nombre décimal", () => {
    const text = "Le taux est de 3.5 pour cent, ce qui reste faible.";
    const { sentences } = takeSentences(text, 10);
    expect(sentences).toEqual([text]);
  });
});

describe("flushRemainder", () => {
  it("renvoie le reste non vide, ou null", () => {
    expect(flushRemainder("  fin sans ponctuation ")).toBe("fin sans ponctuation");
    expect(flushRemainder("   ")).toBeNull();
  });
});

function controlledDeps() {
  const events: string[] = [];
  const spoken: string[] = [];
  const deps = {
    synthesize: async (text: string, signal: AbortSignal) => {
      if (signal.aborted) throw new Error("aborted");
      spoken.push(text);
      return new Blob([text]);
    },
    play: async (_audio: Blob, signal: AbortSignal) => {
      await new Promise((r) => setTimeout(r, 1));
      if (signal.aborted) return;
      events.push("played");
    },
    onStart: () => events.push("start"),
    onEnd: () => events.push("end"),
    minChars: 5,
  };
  return { deps, events, spoken };
}

const tick = () => new Promise((r) => setTimeout(r, 30));

describe("SpeechQueue", () => {
  it("lit les phrases dans l'ordre et signale début et fin une seule fois", async () => {
    const { deps, events, spoken } = controlledDeps();
    const queue = new SpeechQueue(deps);
    queue.feed("Première phrase complète. Deuxième phrase ");
    queue.feed("et la fin.");
    queue.finish();
    await tick();

    expect(spoken).toEqual(["Première phrase complète.", "Deuxième phrase et la fin."]);
    expect(events.filter((e) => e === "start")).toHaveLength(1);
    expect(events.filter((e) => e === "end")).toHaveLength(1);
    expect(events.at(-1)).toBe("end");
  });

  it("stop() coupe la lecture et n'en lance plus aucune", async () => {
    const { deps, events, spoken } = controlledDeps();
    const queue = new SpeechQueue(deps);
    queue.feed("Phrase un assez longue. Phrase deux assez longue. Phrase trois assez longue. ");
    await new Promise((r) => setTimeout(r, 2));
    queue.stop();
    const atStop = spoken.length;
    queue.feed("Nouveau texte ignoré.");
    queue.finish();
    await tick();

    // Après stop, plus aucune synthèse ne part, même si du texte arrive encore.
    expect(spoken.length).toBe(atStop);
    expect(atStop).toBeLessThan(4);
    expect(events.filter((e) => e === "end")).toHaveLength(1);
    expect(spoken).not.toContain("Nouveau texte ignoré.");
  });

  it("continue la réponse si une phrase échoue", async () => {
    const errors: string[] = [];
    const { deps, spoken } = controlledDeps();
    const queue = new SpeechQueue({
      ...deps,
      synthesize: async (text: string) => {
        if (text.startsWith("Mauvaise")) throw new Error("TTS HTTP 502");
        spoken.push(text);
        return new Blob([text]);
      },
      onError: (m: string) => errors.push(m),
    });
    queue.feed("Mauvaise phrase assez longue. Bonne phrase assez longue. ");
    queue.finish();
    await tick();

    expect(errors).toEqual(["TTS HTTP 502"]);
    expect(spoken).toEqual(["Bonne phrase assez longue."]);
  });

  it("ne fait rien sans texte", async () => {
    const { deps, events } = controlledDeps();
    const queue = new SpeechQueue(deps);
    queue.finish();
    await tick();
    expect(events).toEqual([]);
  });
});

describe("isAddressed", () => {
  it("reconnaît le prénom en mot entier, avec ou sans accent et casse", () => {
    expect(isAddressed("Cédric, que penses-tu de ça ?", "Cédric")).toBe(true);
    expect(isAddressed("et toi cedric ?", "Cédric")).toBe(true);
    expect(isAddressed("CEDRIC challenge-nous", "Cédric")).toBe(true);
  });

  it("ignore les mots qui contiennent le prénom", () => {
    expect(isAddressed("Cédricienne de naissance", "Cédric")).toBe(false);
    expect(isAddressed("Une remarque sans prénom", "Cédric")).toBe(false);
  });

  it("normalise les accents", () => {
    expect(normalize("Cédric")).toBe("cedric");
  });
});

describe("SpeechQueue — pipeline et latence", () => {
  it("synthétise la phrase suivante pendant la lecture de la courante", async () => {
    const log: string[] = [];
    const queue = new SpeechQueue({
      synthesize: async (text) => {
        log.push(`synth:${text.slice(0, 6)}`);
        await new Promise((r) => setTimeout(r, 10));
        return new Blob([text]);
      },
      play: async (_audio, signal) => {
        log.push("play:start");
        await new Promise((r) => setTimeout(r, 30));
        if (!signal.aborted) log.push("play:end");
      },
      onStart: () => log.push("start"),
      onEnd: () => log.push("end"),
      minChars: 5,
    });
    queue.feed("Première phrase assez longue. Deuxième phrase assez longue. ");
    queue.finish();
    await new Promise((r) => setTimeout(r, 150));

    // La deuxième synthèse démarre avant la fin de la première lecture.
    const secondSynth = log.findIndex((e, i) => e.startsWith("synth:") && i > 0);
    const firstPlayEnd = log.indexOf("play:end");
    expect(secondSynth).toBeGreaterThan(-1);
    expect(secondSynth).toBeLessThan(firstPlayEnd);
    expect(log.at(-1)).toBe("end");
  });

  it("démarre sur la première phrase courte sans attendre une longueur de confort", async () => {
    const spoken: string[] = [];
    const queue = new SpeechQueue({
      synthesize: async (text) => {
        spoken.push(text);
        return new Blob([text]);
      },
      play: async () => {},
      onStart: () => {},
      onEnd: () => {},
      minChars: 60,
      firstMinChars: 10,
    });
    queue.feed("Oui, bien sûr. Ensuite le reste de la réponse continue longtemps");
    await new Promise((r) => setTimeout(r, 10));
    expect(spoken).toEqual(["Oui, bien sûr."]);
  });
});

describe("resampleLinear", () => {
  it("ramène 48 kHz à 16 kHz en gardant un tiers des échantillons", async () => {
    const { resampleLinear } = await import("./wav");
    const input = new Float32Array(4800).fill(0.5);
    const output = resampleLinear(input, 48000, 16000);
    expect(output.length).toBe(1600);
    expect(output[0]).toBeCloseTo(0.5);
    expect(output[1599]).toBeCloseTo(0.5);
  });

  it("ne change rien si les fréquences sont identiques", async () => {
    const { resampleLinear } = await import("./wav");
    const input = new Float32Array([0.1, -0.2, 0.3]);
    expect(resampleLinear(input, 16000, 16000)).toBe(input);
  });
});

describe("isAddressed — variantes de transcription", () => {
  it("reconnaît les variantes proches du prénom produites par la transcription", () => {
    expect(isAddressed("Cedrik, tu en penses quoi ?", "Cédric")).toBe(true);
    expect(isAddressed("Sédrick, ton avis ?", "Cédric")).toBe(true);
    expect(isAddressed("Dis Cedricc quelque chose", "Cédric")).toBe(true);
  });

  it("n'accepte pas des mots différents du prénom", () => {
    expect(isAddressed("Cadre de travail pour le pilote", "Cédric")).toBe(false);
    expect(isAddressed("Je pense que la cédule est courte", "Cédric")).toBe(false);
  });
});

describe("isAddressed — pas de faux positifs sur des mots courants", () => {
  it("n'interpelle pas sur des mots proches mais différents", () => {
    expect(isAddressed("il faut un cadre clair pour le pilote", "Cédric")).toBe(false);
    expect(isAddressed("le crédit du projet est limité", "Cédric")).toBe(false);
    expect(isAddressed("on a une cédule serrée", "Cédric")).toBe(false);
  });
});
