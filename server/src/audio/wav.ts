/**
 * Minimal RIFF/WAVE parser. Accepts PCM16 or float32, downmixes to mono,
 * and requires 16 kHz (what the browser recorder produces and both STT engines expect).
 */
export class WavError extends Error {}

export type ParsedWav = { sampleRate: number; channels: number; samples: Float32Array };

export const TARGET_RATE = 16_000;

function tag(view: DataView, offset: number): string {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
}

type Fmt = { format: number; channels: number; sampleRate: number; bits: number; dataOffset: number; dataLength: number };

/** Walks the RIFF chunks for the format and the start/length of the audio data. */
function readChunks(view: DataView, byteLength: number): Fmt {
  const f: Fmt = { format: 0, channels: 0, sampleRate: 0, bits: 0, dataOffset: -1, dataLength: 0 };
  for (let off = 12; off + 8 <= byteLength;) {
    const id = tag(view, off);
    const size = view.getUint32(off + 4, true);
    const body = off + 8;
    if (id === 'fmt ') readFmt(view, body, size, f);
    else if (id === 'data') {
      f.dataOffset = body;
      f.dataLength = Math.min(size, byteLength - body); // tolerate streamed headers with bogus sizes
      break;
    }
    off = body + size + (size % 2); // chunks are word-aligned
  }
  return f;
}

function readFmt(view: DataView, body: number, size: number, f: Fmt): void {
  f.format = view.getUint16(body, true);
  f.channels = view.getUint16(body + 2, true);
  f.sampleRate = view.getUint32(body + 4, true);
  f.bits = view.getUint16(body + 14, true);
  if (f.format === 0xfffe && size >= 26) f.format = view.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE
}

/** Mixes interleaved PCM16 or float32 frames down to mono floats in [-1, 1]. */
function decodeSamples(view: DataView, f: Fmt, pcm16: boolean): Float32Array {
  const bytesPerSample = f.bits / 8;
  const frames = Math.floor(f.dataLength / (bytesPerSample * f.channels));
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < f.channels; c++) {
      const p = f.dataOffset + (i * f.channels + c) * bytesPerSample;
      sum += pcm16 ? view.getInt16(p, true) / 32768 : view.getFloat32(p, true);
    }
    samples[i] = sum / f.channels;
  }
  return samples;
}

/** Parses a PCM16 or float32 WAV (mono or mixed down), optionally requiring a sample rate. Throws WavError. */
export function parseWav(input: ArrayBuffer | Uint8Array, opts: { requireRate?: number } = { requireRate: TARGET_RATE }): ParsedWav {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 44 || tag(view, 0) !== 'RIFF' || tag(view, 8) !== 'WAVE') throw new WavError('not a RIFF/WAVE file');
  const f = readChunks(view, bytes.byteLength);
  if (f.dataOffset < 0 || f.channels === 0) throw new WavError('missing fmt or data chunk');
  const pcm16 = f.format === 1 && f.bits === 16;
  const f32 = f.format === 3 && f.bits === 32;
  if (!pcm16 && !f32) throw new WavError(`unsupported encoding (format ${f.format}, ${f.bits}-bit)`);
  if (opts.requireRate && f.sampleRate !== opts.requireRate) throw new WavError(`expected ${opts.requireRate} Hz, got ${f.sampleRate} Hz`);
  const samples = decodeSamples(view, f, pcm16);
  const { sampleRate, channels } = f;
  return { sampleRate, channels, samples };
}

export function durationSec(wav: ParsedWav): number {
  return wav.samples.length / wav.sampleRate;
}
