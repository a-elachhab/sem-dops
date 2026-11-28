/**
 * Accès au micro et enregistrement. Ces fonctions dépendent des API navigateur :
 * elles ne sont pas testées unitairement et doivent être vérifiées dans un vrai navigateur.
 */

export class MicrophoneError extends Error {}

/** Demande le micro avec traitement de l'écho et du bruit. Lève MicrophoneError si refusé. */
export async function acquireMicrophone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new MicrophoneError("Micro indisponible : contexte non sécurisé ou navigateur non compatible.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch {
    throw new MicrophoneError("Accès au micro refusé. Autorisez le micro dans le navigateur.");
  }
}

export function releaseMicrophone(stream: MediaStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** Enregistre un segment de parole. `stop()` résout avec l'enregistrement brut. */
export class SegmentRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];

  constructor(private readonly stream: MediaStream) {}

  get isRecording(): boolean {
    return this.recorder?.state === "recording";
  }

  start(): void {
    if (this.isRecording) return;
    this.chunks = [];
    const mimeType = pickMimeType();
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.start();
  }

  stop(): Promise<Blob> {
    const recorder = this.recorder;
    if (!recorder || recorder.state === "inactive") {
      return Promise.resolve(new Blob([], { type: "audio/webm" }));
    }
    return new Promise((resolve) => {
      recorder.onstop = () => {
        const type = recorder.mimeType || "audio/webm";
        resolve(new Blob(this.chunks, { type }));
        this.chunks = [];
        this.recorder = null;
      };
      recorder.stop();
    });
  }
}

function pickMimeType(): string | undefined {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return candidates.find((type) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type));
}

/**
 * Mesure le niveau d'entrée (RMS 0..1) à intervalle régulier, pour l'indicateur visuel.
 * Retourne une fonction d'arrêt.
 */
export function monitorLevel(stream: MediaStream, onLevel: (level: number) => void, intervalMs = 80): () => void {
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);
  const data = new Float32Array(analyser.fftSize);

  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += v * v;
    // Mise à l'échelle douce : la parole normale doit remplir visiblement la jauge.
    const rms = Math.sqrt(sum / data.length);
    onLevel(Math.min(1, rms * 4));
  }, intervalMs);

  return () => {
    clearInterval(timer);
    source.disconnect();
    void context.close();
  };
}
