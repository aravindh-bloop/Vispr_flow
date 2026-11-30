import { describe, expect, it } from 'vitest';
import { collapseRepeats, trimSilence } from '../src/stt/postprocess';

describe('collapseRepeats', () => {
  it('collapses Whisper loop hallucinations seen in the wild', () => {
    expect(collapseRepeats(Array(40).fill('காம்மாம்').join(' '))).toBe('காம்மாம்');
    expect(collapseRepeats(`வாழ்க்கும் ${Array(30).fill('பார்த்துவிட்டும்').join(' ')}`)).toBe('வாழ்க்கும் பார்த்துவிட்டும்');
    expect(collapseRepeats('a b a b a b a b c')).toBe('a b c');
  });
  it('keeps natural doubles', () => {
    expect(collapseRepeats('water water please')).toBe('water water please');
    expect(collapseRepeats('தண்ணி வேணும்')).toBe('தண்ணி வேணும்');
  });
});

describe('trimSilence', () => {
  const rate = 16_000;
  const tone = (s: number) => Float32Array.from({ length: s * rate }, (_, i) => 0.3 * Math.sin(i / 5));
  const silence = (s: number) => new Float32Array(s * rate);
  const join = (...parts: Float32Array[]) => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  };

  it('drops the long silent tail the recorder keeps, with ~0.3 s padding', () => {
    const out = trimSilence(join(silence(1), tone(1), silence(4)), rate);
    expect(out.length / rate).toBeGreaterThan(1.5);
    expect(out.length / rate).toBeLessThan(1.7);
  });
  it('keeps pauses inside speech', () => {
    const out = trimSilence(join(tone(0.5), silence(2.5), tone(0.5), silence(4)), rate);
    expect(out.length / rate).toBeGreaterThan(3.4);
  });
  it('returns empty for pure silence', () => {
    expect(trimSilence(silence(2), rate).length).toBe(0);
  });
});
