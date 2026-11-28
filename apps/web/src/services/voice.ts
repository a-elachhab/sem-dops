import { ApiError } from "./api";

/** Transcrit un WAV 16 kHz mono via le serveur. Le texte seul revient. */
export async function transcribeWav(wav: Blob, language: string): Promise<string> {
  const res = await fetch(`/api/voice/transcribe?language=${encodeURIComponent(language)}`, {
    method: "POST",
    headers: { "Content-Type": "audio/wav" },
    body: wav,
  });
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  const data = (await res.json()) as { text?: string };
  return (data.text ?? "").trim();
}

/** Demande la synthèse d'un texte. Renvoie l'audio MP3. */
export async function synthesizeSpeech(text: string, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch("/api/voice/synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text }),
    signal,
  });
  if (!res.ok) throw new ApiError(await errorMessage(res), res.status);
  return res.blob();
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string };
    return body.message ?? `Erreur HTTP ${res.status}`;
  } catch {
    return `Erreur HTTP ${res.status}`;
  }
}
