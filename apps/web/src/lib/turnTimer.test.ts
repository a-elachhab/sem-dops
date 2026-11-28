import { describe, expect, it } from "vitest";
import { formatSeconds, TurnTimer } from "./turnTimer";

function fakeClock(start = 1000) {
  let t = start;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("TurnTimer", () => {
  it("mesure fin de parole → transcription → premier texte → premier son", () => {
    const clock = fakeClock();
    const timer = new TurnTimer(clock.now);

    timer.markSpeechEnd();
    clock.advance(400); // transcription
    timer.startRequest();
    clock.advance(700); // premier fragment
    timer.markFirstToken();
    clock.advance(300); // premier son
    timer.markFirstAudio();

    expect(timer.snapshot()).toEqual({ transcriptMs: 400, firstTokenMs: 700, firstAudioMs: 1400 });
  });

  it("pour une question écrite, la transcription n'existe pas et le départ est l'envoi", () => {
    const clock = fakeClock();
    const timer = new TurnTimer(clock.now);
    timer.startRequest();
    clock.advance(500);
    timer.markFirstToken();
    clock.advance(200);
    timer.markFirstAudio();

    expect(timer.snapshot()).toEqual({ transcriptMs: null, firstTokenMs: 500, firstAudioMs: 700 });
  });

  it("ne garde que la première mesure de chaque étape", () => {
    const clock = fakeClock();
    const timer = new TurnTimer(clock.now);
    timer.startRequest();
    clock.advance(100);
    timer.markFirstToken();
    clock.advance(900);
    timer.markFirstToken();
    expect(timer.snapshot()?.firstTokenMs).toBe(100);
  });

  it("consomme le début de tour vocal : le tour suivant ne le réutilise pas", () => {
    const clock = fakeClock();
    const timer = new TurnTimer(clock.now);
    timer.markSpeechEnd();
    clock.advance(300);
    timer.startRequest();
    timer.startRequest();
    expect(timer.snapshot()?.transcriptMs).toBeNull();
  });

  it("ne renvoie rien tant qu'aucun tour n'a démarré", () => {
    expect(new TurnTimer(fakeClock().now).snapshot()).toBeNull();
  });

  it("formate les durées en secondes françaises", () => {
    expect(formatSeconds(1800)).toBe("1,8 s");
    expect(formatSeconds(null)).toBe("—");
  });
});
