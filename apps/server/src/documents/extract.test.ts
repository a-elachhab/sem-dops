import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { detectKind, extractDocumentText, MAX_EXTRACTED_CHARS } from "./extract.js";

describe("detectKind", () => {
  it("reconnaît les formats pris en charge, sans tenir compte de la casse", () => {
    expect(detectKind("note.TXT")).toBe("txt");
    expect(detectKind("rapport.pdf")).toBe("pdf");
    expect(detectKind("memo.docx")).toBe("docx");
    expect(detectKind("deck.pptx")).toBe("pptx");
  });

  it("refuse les autres formats", () => {
    expect(detectKind("budget.xlsx")).toBeNull();
    expect(detectKind("sans-extension")).toBeNull();
  });
});

describe("extractDocumentText — txt", () => {
  it("normalise les fins de ligne et les espaces", async () => {
    const { text, truncated } = await extractDocumentText(
      "txt",
      Buffer.from("Ligne  un\r\n\r\n\r\n\r\nLigne deux\t\tfin  "),
    );
    expect(text).toBe("Ligne un\n\nLigne deux fin");
    expect(truncated).toBe(false);
  });

  it("tronque un texte trop long et le signale", async () => {
    const big = "a".repeat(MAX_EXTRACTED_CHARS + 500);
    const { text, truncated } = await extractDocumentText("txt", Buffer.from(big));
    expect(text).toHaveLength(MAX_EXTRACTED_CHARS);
    expect(truncated).toBe(true);
  });
});

describe("extractDocumentText — pptx", () => {
  it("extrait le texte des diapositives dans l'ordre", async () => {
    const zip = new JSZip();
    zip.file(
      "ppt/slides/slide2.xml",
      '<p:sld><a:t>Deuxième</a:t><a:t>diapo &amp; test</a:t></p:sld>',
    );
    zip.file("ppt/slides/slide10.xml", "<p:sld><a:t>Dixième</a:t></p:sld>");
    zip.file("ppt/slides/slide1.xml", "<p:sld><a:t>Première</a:t></p:sld>");
    const data = await zip.generateAsync({ type: "nodebuffer" });

    const { text } = await extractDocumentText("pptx", data);
    const first = text.indexOf("Première");
    const second = text.indexOf("Deuxième");
    const tenth = text.indexOf("Dixième");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThan(first);
    expect(tenth).toBeGreaterThan(second);
    expect(text).toContain("diapo & test");
    expect(text).toContain("--- Diapositive 2 ---");
  });
});
