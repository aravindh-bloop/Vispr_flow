import { describe, expect, it } from 'vitest';
import { detection, detectionFromText, isTanglish, restrictProbs } from '../src/stt/language';

describe('per-utterance language', () => {
  it('Tamil is renormalised over ta/hi/en (Whisper often splits it with Malayalam)', () => {
    const p = restrictProbs({ ta: 2.0, hi: -3, en: 0 });
    expect(p.ta).toBeGreaterThan(0.85);
    expect(p.ta + p.hi + p.en).toBeCloseTo(1, 6);
  });
  it('Tamil + English: English words in Latin or in Tamil script, inside Tamil speech', () => {
    expect(isTanglish('நான் doctor-ஐ call பண்ணணும்')).toBe(true);
    expect(isTanglish('எனக்கு டாக்டர் வேணும்')).toBe(true);
    expect(isTanglish('போன்ல பேசணும்')).toBe(true);
  });
  it('plain Tamil is not mixed', () => {
    for (const t of ['தண்ணி வேண்டும்', 'நான் சாப்பிட போகிறேன்', 'எனக்கு வலிக்குது', 'மாத்திரை வேணும்', 'கதவை திறங்க', 'கால் வலிக்குது'])
      expect(isTanglish(t)).toBe(false);
  });
  it('split Tamil/English scores mean code-switching even when the transcript lost it', () => {
    expect(detection({ ta: 0.25, hi: 0.04, en: 0.71 }, 'I have a doctor.').mixed).toBe(true);
    expect(detection({ ta: 0.95, hi: 0.01, en: 0.04 }, 'தண்ணி வேண்டும்').mixed).toBe(false);
    expect(detection({ ta: 0.0, hi: 0.99, en: 0.01 }, 'पानी चाहिए')).toMatchObject({ lang: 'hi', mixed: false });
  });
  it('from a cloud transcript: script decides', () => {
    expect(detectionFromText('नमस्ते', 'ta').lang).toBe('hi');
    expect(detectionFromText('நான் doctor-ஐ பார்க்கணும்', 'ta')).toMatchObject({ lang: 'ta', mixed: true });
  });
});
