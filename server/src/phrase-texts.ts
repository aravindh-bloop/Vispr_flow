import type { PhraseRecord } from './decoder/types.js';
import { STARTER_PHRASES } from './starter-phrases.js';

export type PhraseTexts = { en: string; ta?: string; hi?: string };

const byMeaning = new Map(STARTER_PHRASES.map((p) => [p.meaningEn.toLowerCase(), p]));

/** The phrase in every language we know: starter phrases carry ta/hi/en; custom ones their own text + English. */
export function textsFor(
  p: Pick<PhraseRecord, 'meaningEn' | 'textNative' | 'lang'> & { translations?: PhraseRecord['translations'] },
): PhraseTexts {
  const starter = byMeaning.get(p.meaningEn.toLowerCase());
  const texts: PhraseTexts = { en: p.meaningEn, ...(starter ? { ta: starter.ta, hi: starter.hi } : {}) };
  if (p.translations?.ta) texts.ta = p.translations.ta;
  if (p.translations?.hi) texts.hi = p.translations.hi;
  if (p.textNative && (p.lang === 'ta' || p.lang === 'hi')) texts[p.lang] = p.textNative;
  return texts;
}
