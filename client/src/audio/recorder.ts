/**
 * Patient voice recorder for dysarthric speech.
 * - Never cuts the speaker off: stops only after 4 s of silence *after* speech began, on tap, or at 60 s.
 * - Calibrates a noise floor in the first 500 ms; a loud room switches to tap-to-stop mode.
 * - Produces a 16 kHz mono PCM16 WAV, which both STT engines expect.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { encodeWav } from './wav';

export const RECORDER = {
  TICK_MS: 50,
  SILENCE_END_MS: 4000,
  MAX_MS: 60_000,
  NOISE_WINDOW_MS: 500,
  NOISY_RMS: 0.08,
  VOICE_FACTOR: 2.5,
  /** Floor for the voice threshold, so near-silent rooms (with noise suppression) still need real voice. */
  MIN_VOICE_RMS: 0.012,
  /** Silence longer than this shows "Still listening…". */
  PAUSE_NOTICE_MS: 700,
  /** Auto-listen: voice must last this long before recording starts. */
  AUTO_TRIGGER_MS: 150,
  /** Auto-listen: audio kept from just before the trigger so the first syllable isn't lost. */
  PREROLL_MS: 500,
  TARGET_RATE: 16_000,
} as const;

export type RecorderState = 'idle' | 'armed' | 'recording' | 'processing';
export type StopReason = 'silence' | 'tap' | 'max';
export type RecordingResult = {
  wav: Blob;
  durationMs: number;
  speechDetected: boolean;
  stopReason: StopReason;
};
export type StartOptions = { autoListen?: boolean; tapToStop?: boolean };

type EventMap = {
  state: RecorderState;
  level: number;
  noisy: { rms: number };
  pause: { silenceMs: number };
  resume: undefined;
  result: RecordingResult;
  error: Error;
};
type Listener<K extends keyof EventMap> = (payload: EventMap[K]) => void;

// Collects raw mic samples off the audio thread, batched to ~85 ms to keep message traffic low.
const WORKLET_SRC = `
class VisprTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(4096); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.buf[this.n++] = ch[i];
        if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('vispr-tap', VisprTap);
`;

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export class Recorder {
  // Keyed by event name; each set only ever holds listeners for that event (enforced by on/emit signatures).
  private listeners = new Map<keyof EventMap, Set<(payload: never) => void>>();
  private _state: RecorderState = 'idle';

  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private tap: AudioWorkletNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private timeData: Float32Array<ArrayBuffer> = new Float32Array(2048);

  private chunks: Float32Array[] = [];
  private chunkSamples = 0;
  private sampleRate = 48_000;

  private openedAt = 0;
  private recordStartedAt = 0;
  private calibration: number[] = [];
  private calibrated = false;
  private noiseFloor = 0;
  private tapToStop = false;
  private autoListen = false;
  private speechStarted = false;
  private lastVoiceAt = 0;
  private voicedSince = 0;
  private paused = false;

  get state(): RecorderState {
    return this._state;
  }

  on<K extends keyof EventMap>(event: K, fn: Listener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    const s = set as Set<Listener<K>>;
    s.add(fn);
    return () => s.delete(fn);
  }

  private emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    (this.listeners.get(event) as Set<Listener<K>> | undefined)?.forEach((fn) => fn(payload));
  }

  private setState(s: RecorderState): void {
    this._state = s;
    this.emit('state', s);
  }

  private get threshold(): number {
    // Before calibration finishes, require clearly audible voice.
    if (!this.calibrated) return 0.03;
    return Math.max(this.noiseFloor * RECORDER.VOICE_FACTOR, RECORDER.MIN_VOICE_RMS);
  }

  async start(opts: StartOptions = {}): Promise<void> {
    if (this._state !== 'idle') return;
    try {
      // Browsers only expose the microphone on https:// or localhost.
      if (!navigator.mediaDevices?.getUserMedia)
        throw Object.assign(new Error('Microphone needs a secure (https) page'), { name: 'InsecureContextError' });
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      this.ctx = new AudioContext();
      this.sampleRate = this.ctx.sampleRate;
      const url = URL.createObjectURL(new Blob([WORKLET_SRC], { type: 'application/javascript' }));
      await this.ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);

      const source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.timeData = new Float32Array(this.analyser.fftSize);
      this.tap = new AudioWorkletNode(this.ctx, 'vispr-tap');
      this.tap.port.onmessage = (e: MessageEvent<Float32Array>) => this.onChunk(e.data);
      const mute = this.ctx.createGain();
      mute.gain.value = 0; // keeps the graph pulled without playing the mic back
      source.connect(this.analyser);
      source.connect(this.tap).connect(mute).connect(this.ctx.destination);
      if (this.ctx.state === 'suspended') await this.ctx.resume();
    } catch (err) {
      this.teardown();
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
      return;
    }

    const now = performance.now();
    Object.assign(this, {
      chunks: [],
      chunkSamples: 0,
      openedAt: now,
      recordStartedAt: now,
      calibration: [],
      calibrated: false,
      noiseFloor: 0,
      tapToStop: Boolean(opts.tapToStop),
      autoListen: Boolean(opts.autoListen),
      speechStarted: false,
      lastVoiceAt: 0,
      voicedSince: 0,
      paused: false,
    });
    this.setState(this.autoListen ? 'armed' : 'recording');
    this.timer = setInterval(() => this.tick(), RECORDER.TICK_MS);
  }

  /** User tapped again. In auto-listen "armed" state this just disarms. */
  stop(): void {
    if (this._state === 'recording') void this.finish('tap');
    else if (this._state === 'armed') this.cancel();
  }

  cancel(): void {
    this.teardown();
    this.chunks = [];
    if (this._state !== 'idle') this.setState('idle');
  }

  private onChunk(chunk: Float32Array): void {
    this.chunks.push(chunk);
    this.chunkSamples += chunk.length;
    if (this._state === 'armed') {
      const keep = (RECORDER.PREROLL_MS / 1000) * this.sampleRate;
      while (this.chunks.length > 1 && this.chunkSamples - this.chunks[0].length >= keep) {
        this.chunkSamples -= this.chunks.shift()?.length ?? 0;
      }
    }
  }

  private rms(): number {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i++) sum += this.timeData[i] * this.timeData[i];
    return Math.sqrt(sum / this.timeData.length);
  }

  /** One audio frame (~every animation frame): level, noise check, auto-start, pauses and end of speech. */
  private tick(): void {
    const now = performance.now();
    const level = this.rms();
    this.emit('level', level);
    if (!this.calibrated) this.calibrate(level, now);
    const voiced = level > this.threshold;
    // Adapt slowly to the room so a fan switching on doesn't count as speech forever.
    if (!voiced && this.calibrated) this.noiseFloor = this.noiseFloor * 0.98 + level * 0.02;
    if (this._state === 'armed') return this.waitForVoice(voiced, now);
    if (this._state !== 'recording') return;
    if (voiced) this.heardVoice(now);
    else if (this.speechStarted && this.checkSilence(now)) return;
    if (now - this.recordStartedAt >= RECORDER.MAX_MS) void this.finish('max');
  }

  /** Noise check: first 500 ms, before speech. The median, so a word spoken early doesn't skew it. */
  private calibrate(level: number, now: number): void {
    this.calibration.push(level);
    if (now - this.openedAt < RECORDER.NOISE_WINDOW_MS) return;
    const floor = median(this.calibration);
    this.calibrated = true;
    this.noiseFloor = floor;
    if (floor > RECORDER.NOISY_RMS) {
      this.tapToStop = true;
      this.emit('noisy', { rms: floor });
    }
  }

  /** Auto-listen: start recording once voice has lasted AUTO_TRIGGER_MS. */
  private waitForVoice(voiced: boolean, now: number): void {
    this.voicedSince = voiced ? this.voicedSince || now : 0;
    if (!this.voicedSince || now - this.voicedSince < RECORDER.AUTO_TRIGGER_MS) return;
    this.recordStartedAt = now;
    this.speechStarted = true;
    this.lastVoiceAt = now;
    this.setState('recording');
  }

  private heardVoice(now: number): void {
    this.speechStarted = true;
    this.lastVoiceAt = now;
    if (!this.paused) return;
    this.paused = false;
    this.emit('resume', undefined);
  }

  /** "Still listening…" after a short pause; stop after SILENCE_END_MS (unless tap-to-stop). True when finished. */
  private checkSilence(now: number): boolean {
    const silenceMs = now - this.lastVoiceAt;
    if (silenceMs >= RECORDER.PAUSE_NOTICE_MS) {
      this.paused = true;
      this.emit('pause', { silenceMs });
    }
    if (silenceMs < RECORDER.SILENCE_END_MS || this.tapToStop) return false;
    void this.finish('silence');
    return true;
  }

  private async finish(reason: StopReason): Promise<void> {
    if (this._state !== 'recording') return;
    const speechDetected = this.speechStarted;
    const durationMs = performance.now() - this.recordStartedAt;
    const chunks = this.chunks;
    const rate = this.sampleRate;
    this.chunks = [];
    this.teardown();
    this.setState('processing');
    try {
      const pcm = concat(chunks);
      const resampled = await resample(pcm, rate, RECORDER.TARGET_RATE);
      const wav = new Blob([encodeWav(resampled, RECORDER.TARGET_RATE)], { type: 'audio/wav' });
      this.setState('idle');
      this.emit('result', { wav, durationMs, speechDetected, stopReason: reason });
    } catch (err) {
      this.setState('idle');
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    }
  }

  private teardown(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.tap?.port.close();
    this.tap?.disconnect();
    this.analyser?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close().catch(() => undefined);
    this.tap = this.analyser = this.stream = this.ctx = null;
  }
}

function concat(chunks: Float32Array[]): Float32Array {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** Resample with OfflineAudioContext (proper anti-aliasing); linear fallback if the browser refuses. */
async function resample(input: Float32Array, from: number, to: number): Promise<Float32Array> {
  if (from === to || input.length === 0) return input;
  try {
    const length = Math.ceil((input.length * to) / from);
    const offline = new OfflineAudioContext(1, length, to);
    const buf = offline.createBuffer(1, input.length, from);
    buf.copyToChannel(input as Float32Array<ArrayBuffer>, 0);
    const src = offline.createBufferSource();
    src.buffer = buf;
    src.connect(offline.destination);
    src.start();
    return (await offline.startRendering()).getChannelData(0);
  } catch {
    const ratio = from / to;
    const out = new Float32Array(Math.floor(input.length / ratio));
    for (let i = 0; i < out.length; i++) {
      const x = i * ratio;
      const i0 = Math.floor(x);
      const i1 = Math.min(i0 + 1, input.length - 1);
      out[i] = input[i0] + (input[i1] - input[i0]) * (x - i0);
    }
    return out;
  }
}

/** React hook around one Recorder instance. */
export function useRecorder() {
  const recRef = useRef<Recorder | null>(null);
  const resultCb = useRef<((r: RecordingResult) => void) | null>(null);
  const [state, setState] = useState<RecorderState>('idle');
  const [level, setLevel] = useState(0);
  const [silenceMs, setSilenceMs] = useState(0);
  const [noisy, setNoisy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    const rec = new Recorder();
    recRef.current = rec;
    const offs = [
      rec.on('state', (s) => {
        setState(s);
        if (s !== 'recording') setSilenceMs(0);
      }),
      rec.on('level', setLevel),
      rec.on('pause', ({ silenceMs }) => setSilenceMs(silenceMs)),
      rec.on('resume', () => setSilenceMs(0)),
      rec.on('noisy', () => setNoisy(true)),
      rec.on('error', setError),
      rec.on('result', (r) => resultCb.current?.(r)),
    ];
    return () => {
      offs.forEach((off) => off());
      rec.cancel();
    };
  }, []);

  const start = useCallback((opts?: StartOptions) => {
    setError(null);
    setNoisy(false);
    return recRef.current?.start(opts) ?? Promise.resolve();
  }, []);
  const stop = useCallback(() => recRef.current?.stop(), []);
  const cancel = useCallback(() => recRef.current?.cancel(), []);
  const onResult = useCallback((cb: (r: RecordingResult) => void) => {
    resultCb.current = cb;
  }, []);

  return { state, level, silenceMs, noisy, error, start, stop, cancel, onResult };
}
