import { describe, expect, it } from 'vitest';
// The browser encoder is pure TS, so we test it against the server parser: this is the real wire format.
import { encodeWav } from '../../client/src/audio/wav';
import { parseWav, WavError, durationSec } from '../src/audio/wav';

function sine(seconds: number, rate: number, hz = 220, amp = 0.5): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / rate);
  return out;
}

describe('WAV encoder → parser round trip', () => {
  it('produces a 16 kHz mono PCM16 file that parses back to the same samples', () => {
    const input = sine(1.5, 16_000);
    const bytes = encodeWav(input, 16_000);

    expect(bytes.byteLength).toBe(44 + input.length * 2);
    const wav = parseWav(bytes);
    expect(wav.sampleRate).toBe(16_000);
    expect(wav.channels).toBe(1);
    expect(wav.samples.length).toBe(input.length);
    expect(durationSec(wav)).toBeCloseTo(1.5, 5);

    let maxErr = 0;
    for (let i = 0; i < input.length; i++) maxErr = Math.max(maxErr, Math.abs(wav.samples[i] - input[i]));
    expect(maxErr).toBeLessThan(1 / 16_384); // within PCM16 quantisation
  });

  it('writes the header fields the STT engines check', () => {
    const v = new DataView(encodeWav(new Float32Array(10), 16_000));
    expect(v.getUint16(20, true)).toBe(1); // PCM
    expect(v.getUint16(22, true)).toBe(1); // mono
    expect(v.getUint32(24, true)).toBe(16_000);
    expect(v.getUint32(28, true)).toBe(32_000); // byte rate
    expect(v.getUint16(34, true)).toBe(16); // bits
  });

  it('clips out-of-range samples instead of wrapping', () => {
    const wav = parseWav(encodeWav(new Float32Array([2, -2, 0]), 16_000));
    expect(wav.samples[0]).toBeCloseTo(32767 / 32768, 4);
    expect(wav.samples[1]).toBe(-1);
    expect(wav.samples[2]).toBe(0);
  });

  it('handles empty recordings', () => {
    expect(parseWav(encodeWav(new Float32Array(0), 16_000)).samples.length).toBe(0);
  });
});

describe('parseWav validation', () => {
  it('rejects non-16 kHz audio', () => {
    expect(() => parseWav(encodeWav(sine(0.1, 44_100), 44_100))).toThrow(WavError);
  });

  it('rejects garbage', () => {
    expect(() => parseWav(new Uint8Array(100))).toThrow(WavError);
  });

  it('downmixes stereo and skips unknown chunks', () => {
    // Hand-built: RIFF, fmt (stereo PCM16 16k), a LIST chunk, then data with L=+0.5, R=-0.5 → mono 0
    const frames = 4;
    const buf = new ArrayBuffer(12 + 24 + 12 + 8 + frames * 4);
    const v = new DataView(buf);
    const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, 'RIFF');
    v.setUint32(4, buf.byteLength - 8, true);
    w(8, 'WAVE');
    w(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);
    v.setUint16(22, 2, true);
    v.setUint32(24, 16_000, true);
    v.setUint32(28, 64_000, true);
    v.setUint16(32, 4, true);
    v.setUint16(34, 16, true);
    w(36, 'LIST');
    v.setUint32(40, 4, true);
    w(44, 'INFO');
    w(48, 'data');
    v.setUint32(52, frames * 4, true);
    for (let i = 0; i < frames; i++) {
      v.setInt16(56 + i * 4, 16384, true);
      v.setInt16(58 + i * 4, -16384, true);
    }

    const wav = parseWav(buf);
    expect(wav.channels).toBe(2);
    expect([...wav.samples]).toEqual([0, 0, 0, 0]);
  });
});
