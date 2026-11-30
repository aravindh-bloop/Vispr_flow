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

export function parseWav(input: ArrayBuffer | Uint8Array, opts: { requireRate?: number } = { requireRate: TARGET_RATE }): ParsedWav {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 44 || tag(view, 0) !== 'RIFF' || tag(view, 8) !== 'WAVE') throw new WavError('not a RIFF/WAVE file');

  let format = 0,
    channels = 0,
    sampleRate = 0,
    bits = 0;
  let dataOffset = -1,
    dataLength = 0;
  for (let off = 12; off + 8 <= bytes.byteLength;) {
    const id = tag(view, off);
    const size = view.getUint32(off + 4, true);
    const body = off + 8;
    if (id === 'fmt ') {
      format = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      bits = view.getUint16(body + 14, true);
      if (format === 0xfffe && size >= 26) format = view.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE
    } else if (id === 'data') {
      dataOffset = body;
      dataLength = Math.min(size, bytes.byteLength - body); // tolerate streamed headers with bogus sizes
      break;
    }
    off = body + size + (size % 2); // chunks are word-aligned
  }

  if (dataOffset < 0 || channels === 0) throw new WavError('missing fmt or data chunk');
  const pcm16 = format === 1 && bits === 16;
  const f32 = format === 3 && bits === 32;
  if (!pcm16 && !f32) throw new WavError(`unsupported encoding (format ${format}, ${bits}-bit)`);
  if (opts.requireRate && sampleRate !== opts.requireRate) throw new WavError(`expected ${opts.requireRate} Hz, got ${sampleRate} Hz`);

  const bytesPerSample = bits / 8;
  const frames = Math.floor(dataLength / (bytesPerSample * channels));
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      const p = dataOffset + (i * channels + c) * bytesPerSample;
      sum += pcm16 ? view.getInt16(p, true) / 32768 : view.getFloat32(p, true);
    }
    samples[i] = sum / channels;
  }
  return { sampleRate, channels, samples };
}

export function durationSec(wav: ParsedWav): number {
  return wav.samples.length / wav.sampleRate;
}
