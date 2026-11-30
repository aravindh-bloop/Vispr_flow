import { describe, expect, it } from 'vitest';
import { textsFor } from '../src/phrase-texts';

describe('phrase texts per reply language', () => {
  it('starter phrases carry Tamil, Hindi and English', () => {
    expect(textsFor({ meaningEn: 'I want water', textNative: 'தண்ணி வேணும்', lang: 'ta' })).toEqual({
      en: 'I want water',
      ta: 'தண்ணி வேணும்',
      hi: 'पानी चाहिए',
    });
  });
  it('custom phrases use their stored translations', () => {
    expect(textsFor({ meaningEn: 'Hello', textNative: 'வணக்கம்', lang: 'ta', translations: { ta: 'வணக்கம்', hi: 'नमस्ते' } })).toEqual({
      en: 'Hello',
      ta: 'வணக்கம்',
      hi: 'नमस्ते',
    });
  });
  it('a missing language falls back to English (no hi key)', () => {
    expect(textsFor({ meaningEn: 'Hello', textNative: 'வணக்கம்', lang: 'ta', translations: { ta: 'வணக்கம்' } })).toEqual({
      en: 'Hello',
      ta: 'வணக்கம்',
    });
  });
  it('a caregiver edit overrides the built-in starter text', () => {
    expect(textsFor({ meaningEn: 'I want water', textNative: 'தண்ணீர் வேண்டும்', lang: 'ta', translations: { ta: 'தண்ணீர் வேண்டும்' } }).ta).toBe(
      'தண்ணீர் வேண்டும்',
    );
  });
});
