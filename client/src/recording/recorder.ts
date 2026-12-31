import { MAX_RECORDING_SECONDS } from '../../../shared/draft.ts';
import { type Recording, type RecordingInfo, keepPiece } from './storage.ts';

/**
 * Safari was tested with MP4. Chrome can do that, too, but then holds back ten seconds at a
 * time (measured on 2026-12-31), which would be lost if the app dies. Its WebM arrives evenly.
 */
const TYPES = navigator.vendor.startsWith('Apple') ? ['audio/mp4', 'audio/webm'] : ['audio/webm', 'audio/mp4'];
const PIECE = 3000;
const LEVEL_EVERY = 90;
/** Quieter than any room. The microphone is covered or gives nothing at all. */
const SILENCE = 0.004;

export type MicrophoneProblem = 'denied' | 'missing' | 'taken' | 'unsupported';

export class MicrophoneError extends Error {
  readonly problem: MicrophoneProblem;

  constructor(problem: MicrophoneProblem) {
    super(problem);
    this.problem = problem;
  }
}

interface Listeners {
  /** From 0 to 1, several times a second. */
  onLevel(level: number): void;
  onSeconds(seconds: number): void;
  /** Nothing but silence for a while, or sound again. */
  onSilence(isSilent: boolean): void;
  /** Something else took the microphone, for example a call. The recording is paused. */
  onInterrupted(): void;
  /** The phone does not keep the pieces. */
  onNotKept(): void;
  /** It ended without being asked to. */
  onEnd(reason: 'full' | 'lost'): void;
}

async function openMicrophone(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !TYPES.some((type) => MediaRecorder.isTypeSupported(type))) {
    throw new MicrophoneError('unsupported');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (reason) {
    const { name } = reason as DOMException;
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new MicrophoneError('missing');
    if (name === 'NotReadableError' || name === 'AbortError') throw new MicrophoneError('taken');
    throw new MicrophoneError('denied');
  }
}

/** One recording from the microphone. Every few seconds a piece of it is kept on the phone. */
export class Recorder {
  readonly #stream: MediaStream;
  readonly #recorder: MediaRecorder;
  readonly #listeners: Listeners;
  readonly #info: RecordingInfo;
  readonly #pieces: Blob[] = [];
  readonly #ended: Promise<void>;
  readonly #sound: AudioContext | undefined;
  #saving = Promise.resolve();
  #timer: ReturnType<typeof setInterval>;
  /** Milliseconds up to the last pause, and when the current stretch began. */
  #before = 0;
  #since: number | null = null;
  #isStopping = false;
  #quietSince = performance.now();
  #screen: WakeLockSentinel | undefined;

  /** Asks for the microphone if necessary. Must be called right within a tap. */
  static async start(userId: string, listeners: Listeners): Promise<Recorder> {
    // The iPhone only lets it run if it was created within the tap.
    let sound: AudioContext | undefined;
    try {
      sound = new AudioContext();
    } catch {
      // Then there is no level to see, everything else works.
    }
    try {
      return new Recorder(await openMicrophone(), userId, listeners, sound);
    } catch (reason) {
      void sound?.close();
      throw reason;
    }
  }

  private constructor(stream: MediaStream, userId: string, listeners: Listeners, sound: AudioContext | undefined) {
    this.#stream = stream;
    this.#listeners = listeners;
    this.#sound = sound;
    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type))!;
    this.#recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48_000 });
    this.#info = {
      id: crypto.randomUUID(),
      userId,
      type: (this.#recorder.mimeType || mimeType).split(';')[0]!,
      startedAt: Date.now(),
      seconds: 0,
    };
    this.#recorder.ondataavailable = ({ data }) => this.#keep(data);
    this.#ended = new Promise((resolve) => {
      this.#recorder.onstop = () => {
        resolve();
        if (!this.#isStopping) listeners.onEnd('lost');
      };
    });
    const [track] = stream.getAudioTracks();
    // A call on the iPhone mutes the microphone. What follows would be silence.
    track!.onmute = () => {
      if (this.#recorder.state !== 'recording') return;
      this.pause();
      listeners.onInterrupted();
    };
    document.addEventListener('visibilitychange', this.#onVisibility);
    this.#recorder.start(PIECE);
    this.#since = performance.now();
    this.#timer = setInterval(this.#measure(), LEVEL_EVERY);
    void this.#keepScreenOn();
  }

  get seconds(): number {
    return (this.#before + (this.#since === null ? 0 : performance.now() - this.#since)) / 1000;
  }

  pause(): void {
    if (this.#recorder.state !== 'recording') return;
    this.#before = this.seconds * 1000;
    this.#since = null;
    // The app may be closed during the pause.
    this.#recorder.requestData();
    this.#recorder.pause();
    this.#listeners.onLevel(0);
    void this.#screen?.release();
  }

  /** False if the microphone is gone and only a new recording helps. */
  resume(): boolean {
    if (this.#recorder.state !== 'paused' || this.#stream.getAudioTracks()[0]?.readyState !== 'live') return false;
    this.#recorder.resume();
    this.#since = performance.now();
    this.#quietSince = performance.now();
    void this.#sound?.resume();
    void this.#keepScreenOn();
    return true;
  }

  /** Ends it and returns the whole recording. */
  async stop(): Promise<Recording> {
    this.#isStopping = true;
    this.#before = this.seconds * 1000;
    this.#since = null;
    clearInterval(this.#timer);
    document.removeEventListener('visibilitychange', this.#onVisibility);
    if (this.#recorder.state !== 'inactive') this.#recorder.stop();
    await this.#ended;
    this.#stream.getTracks().forEach((track) => track.stop());
    void this.#sound?.close();
    void this.#screen?.release();
    await this.#saving;
    return { ...this.#info, seconds: this.#before / 1000, audio: new Blob(this.#pieces, { type: this.#info.type }) };
  }

  #keep(piece: Blob): void {
    if (piece.size === 0) return;
    const index = this.#pieces.push(piece) - 1;
    const info = { ...this.#info, seconds: this.seconds };
    this.#saving = this.#saving.then(() => keepPiece(info, index, piece)).catch(() => this.#listeners.onNotKept());
  }

  #measure(): () => void {
    let level = () => 0.5;
    let isSilent = false;
    if (this.#sound) {
      const analyser = this.#sound.createAnalyser();
      analyser.fftSize = 1024;
      this.#sound.createMediaStreamSource(this.#stream).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      level = () => {
        analyser.getFloatTimeDomainData(samples);
        return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      };
    }
    return () => {
      const { seconds } = this;
      this.#listeners.onSeconds(seconds);
      if (this.#recorder.state !== 'recording') return;
      const now = level();
      if (now > SILENCE || this.#sound?.state !== 'running') this.#quietSince = performance.now();
      const isQuiet = performance.now() - this.#quietSince > 5000;
      if (isQuiet !== isSilent) this.#listeners.onSilence((isSilent = isQuiet));
      // Speech is between 0.01 and 0.2. The root makes quiet voices visible, too.
      this.#listeners.onLevel(Math.min(Math.sqrt(now) * 2.2, 1));
      if (seconds >= MAX_RECORDING_SECONDS) {
        this.pause();
        this.#listeners.onEnd('full');
      }
    };
  }

  readonly #onVisibility = () => {
    if (document.hidden) {
      // Perhaps the last chance to keep something.
      if (this.#recorder.state === 'recording') this.#recorder.requestData();
    } else if (this.#recorder.state === 'recording') void this.#keepScreenOn();
  };

  async #keepScreenOn(): Promise<void> {
    try {
      // Given back by the browser whenever the app is not visible.
      this.#screen = await navigator.wakeLock?.request('screen');
    } catch {
      // Low battery for example. The recording goes on.
    }
  }
}
