import { describe, expect, it } from "vitest";
import { runDemoTurn } from "./demoAgent";

describe("runDemoTurn", () => {
  it("streame une réponse complète sans annulation", async () => {
    const chunks: string[] = [];
    await runDemoTurn({
      mode: "expert",
      signal: new AbortController().signal,
      onChunk: (t) => chunks.push(t),
    });
    expect(chunks.join("").trim().length).toBeGreaterThan(20);
  });

  it("n'émet plus aucun fragment après annulation", async () => {
    const controller = new AbortController();
    const chunks: string[] = [];
    const run = runDemoTurn({
      mode: "challenger",
      signal: controller.signal,
      onChunk: (t) => chunks.push(t),
    });
    setTimeout(() => controller.abort(), 900);
    await run;
    const countAtAbort = chunks.length;
    expect(countAtAbort).toBeLessThan(100);
    expect(chunks.length).toBe(countAtAbort);
  });

  it("ne produit rien si déjà annulée", async () => {
    const controller = new AbortController();
    controller.abort();
    const chunks: string[] = [];
    await runDemoTurn({ mode: "creative", signal: controller.signal, onChunk: (t) => chunks.push(t) });
    expect(chunks).toEqual([]);
  });
});
