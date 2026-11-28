import { describe, expect, it } from "vitest";
import { FakeLLMProvider, FakeSTTProvider, FakeTTSProvider } from "./fakes.js";

async function collect<T>(iter: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iter) out.push(item);
  return out;
}

describe("FakeLLMProvider", () => {
  it("streame la réponse mot par mot", async () => {
    const llm = new FakeLLMProvider("un deux trois");
    const chunks = await collect(
      llm.stream({ system: "", messages: [{ role: "user", content: "x" }] }),
    );
    expect(chunks.join("").trim()).toBe("un deux trois");
    expect(chunks.length).toBe(3);
  });

  it("s'arrête dès que la requête est annulée (interruption)", async () => {
    const llm = new FakeLLMProvider("un deux trois quatre");
    const controller = new AbortController();
    controller.abort();
    const chunks = await collect(
      llm.stream({
        system: "",
        messages: [],
        signal: controller.signal,
      }),
    );
    expect(chunks).toEqual([]);
  });
});

describe("FakeSTTProvider", () => {
  it("renvoie une transcription finale après consommation du flux", async () => {
    const stt = new FakeSTTProvider("bonjour");
    async function* audio() {
      yield new Uint8Array([1, 2]);
      yield new Uint8Array([3]);
    }
    const events = await collect(stt.transcribe(audio(), { language: "fr-FR" }));
    expect(events).toEqual([{ type: "final", text: "bonjour" }]);
  });
});

describe("FakeTTSProvider", () => {
  it("produit de l'audio pour un texte", async () => {
    const tts = new FakeTTSProvider();
    const chunks = await collect(tts.synthesize("salut", { voiceId: "v" }));
    expect(chunks.length).toBe(1);
    expect(new TextDecoder().decode(chunks[0])).toBe("salut");
  });
});
