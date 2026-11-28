import { extractText as extractPdfText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import JSZip from "jszip";

export const SUPPORTED_KINDS = ["txt", "pdf", "docx", "pptx"] as const;
export type DocumentKind = (typeof SUPPORTED_KINDS)[number];

/** Au-delà, le texte extrait est tronqué : le budget de contexte serait de toute façon dépassé. */
export const MAX_EXTRACTED_CHARS = 200_000;

export function detectKind(filename: string): DocumentKind | null {
  const ext = filename.split(".").pop()?.toLowerCase();
  return (SUPPORTED_KINDS as readonly string[]).includes(ext ?? "") ? (ext as DocumentKind) : null;
}

export interface ExtractedDocument {
  text: string;
  truncated: boolean;
}

/** Extrait le texte brut d'un document. Ne journalise jamais son contenu. */
export async function extractDocumentText(kind: DocumentKind, data: Buffer): Promise<ExtractedDocument> {
  const raw = await extractRaw(kind, data);
  const normalized = raw.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const truncated = normalized.length > MAX_EXTRACTED_CHARS;
  return {
    text: truncated ? normalized.slice(0, MAX_EXTRACTED_CHARS) : normalized,
    truncated,
  };
}

async function extractRaw(kind: DocumentKind, data: Buffer): Promise<string> {
  switch (kind) {
    case "txt":
      return data.toString("utf8");
    case "pdf": {
      const pdf = await getDocumentProxy(new Uint8Array(data));
      const { text } = await extractPdfText(pdf, { mergePages: true });
      return text;
    }
    case "docx": {
      const result = await mammoth.extractRawText({ buffer: data });
      return result.value;
    }
    case "pptx":
      return extractPptxText(data);
  }
}

/** Les diapositives sont dans ppt/slides/slideN.xml ; le texte est dans les balises <a:t>. */
async function extractPptxText(data: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(data);
  const slidePaths = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => slideNumber(a) - slideNumber(b));

  const slides: string[] = [];
  for (const path of slidePaths) {
    const xml = await zip.file(path)?.async("string");
    if (!xml) continue;
    const runs = [...xml.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => decodeXml(m[1] ?? ""));
    slides.push(`--- Diapositive ${slideNumber(path)} ---\n${runs.join(" ")}`);
  }
  return slides.join("\n\n");
}

function slideNumber(path: string): number {
  return Number(/slide(\d+)\.xml$/.exec(path)?.[1] ?? 0);
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
