import { describe, expect, it } from "vitest";
import { parseNdjson } from "./api";

describe("parseNdjson", () => {
  it("découpe les événements complets et garde la fin incomplète", () => {
    const { events, rest } = parseNdjson(
      '{"type":"chunk","text":"Bon"}\n{"type":"chunk","text":"jour"}\n{"type":"do',
    );
    expect(events).toEqual([
      { type: "chunk", text: "Bon" },
      { type: "chunk", text: "jour" },
    ]);
    expect(rest).toBe('{"type":"do');
  });

  it("complète une ligne coupée entre deux paquets", () => {
    const first = parseNdjson('{"type":"chu');
    expect(first.events).toEqual([]);
    const second = parseNdjson(first.rest + 'nk","text":"ok"}\n');
    expect(second.events).toEqual([{ type: "chunk", text: "ok" }]);
  });

  it("ignore les lignes vides et non JSON sans casser le flux", () => {
    const { events } = parseNdjson('\nnon json\n{"type":"done"}\n');
    expect(events).toEqual([{ type: "done" }]);
  });
});
