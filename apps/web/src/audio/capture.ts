import { encodeWav, resampleLinear, TARGET_SAMPLE_RATE } from "./wav";

/**
 * Accès au micro et enregistrement. Ces fonctions dépendent des API navigateur :
 * elles ne sont pas testées unitairement et ont été vérifiées dans Chrome avec un micro factice.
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

/**
 * Enregistre les segments de parole en capturant directement les échantillons PCM du micro.
 * Pas de décodage de conteneur (WebM, MP4) : le résultat ne dépend pas du navigateur.
 * Une mémoire tampon garde en permanence les derniers instants de son : chaque segment commence
 * donc avant la détection de parole, et ne perd pas son premier mot.
 * `stop()` renvoie un WAV 16 kHz mono prêt pour la transcription.
 */
const PRE_ROLL_SECONDS = 0.7;

export class PcmRecorder {
  private readonly context: AudioContext;
  private readonly processor: ScriptProcessorNode;
  private readonly source: MediaStreamAudioSourceNode;
  private readonly silencer: GainNode;
  private readonly sampleRate: number;
  private readonly preRollLimit: number;
  private rolling: Float32Array[] = [];
  private rollingSamples = 0;
  private chunks: Float32Array[] = [];
  private recording = false;

  constructor(stream: MediaStream) {
    this.context = new AudioContext();
    // Un contexte créé hors geste utilisateur peut démarrer suspendu : il faut le reprendre explicitement.
    void this.context.resume();
    this.sampleRate = this.context.sampleRate;
    this.preRollLimit = Math.round(PRE_ROLL_SECONDS * this.sampleRate);
    this.source = this.context.createMediaStreamSource(stream);
    // ScriptProcessor est déprécié mais supporté partout ; un AudioWorklet pourra le remplacer.
    this.processor = this.context.createScriptProcessor(4096, 1, 1);
    // Sortie muette : le micro n'est jamais rejoué dans les haut-parleurs.
    this.silencer = this.context.createGain();
    this.silencer.gain.value = 0;

    this.processor.onaudioprocess = (event) => {
      const frame = new Float32Array(event.inputBuffer.getChannelData(0));
      if (this.recording) {
        this.chunks.push(frame);
        return;
      }
      this.rolling.push(frame);
      this.rollingSamples += frame.length;
      while (this.rollingSamples > this.preRollLimit && this.rolling.length > 0) {
        this.rollingSamples -= this.rolling.shift()?.length ?? 0;
      }
    };
    this.source.connect(this.processor);
    this.processor.connect(this.silencer);
    this.silencer.connect(this.context.destination);
  }

  get isRecording(): boolean {
    return this.recording;
  }

  start(): void {
    if (this.recording) return;
    // Le segment commence avec le tampon : le début de la parole est conservé.
    this.chunks = [...this.rolling];
    this.rolling = [];
    this.rollingSamples = 0;
    this.recording = true;
  }

  async stop(): Promise<Blob> {
    this.recording = false;
    const total = this.chunks.reduce((n, c) => n + c.length, 0);
    const samples = new Float32Array(total);
    let offset = 0;
    for (const chunk of this.chunks) {
      samples.set(chunk, offset);
      offset += chunk.length;
    }
    this.chunks = [];
    return encodeWav(resampleLinear(samples, this.sampleRate, TARGET_SAMPLE_RATE), TARGET_SAMPLE_RATE);
  }

  /** Libère le micro et le contexte audio. */
  dispose(): void {
    this.recording = false;
    this.processor.disconnect();
    this.source.disconnect();
    this.silencer.disconnect();
    void this.context.close();
  }
}

/**
 * Mesure le niveau d'entrée (RMS 0..1) à intervalle régulier, pour l'indicateur visuel.
 * Retourne une fonction d'arrêt.
 */
export function monitorLevel(stream: MediaStream, onLevel: (level: number) => void, intervalMs = 80): () => void {
  const context = new AudioContext();
  // Sans reprise explicite, le contexte peut rester suspendu : l'analyseur lirait alors du silence.
  void context.resume();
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
