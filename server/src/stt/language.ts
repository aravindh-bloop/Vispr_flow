/**
 * Per-utterance language: Whisper's own language-token probabilities restricted to Tamil / Hindi / English, plus
 * a code-mixing check on the transcript (Tamil + English "Tanglish"). Whisper writes English words inside Tamil
 * speech either in Latin script or transliterated into Tamil script ("கோல்" = call); both count.
 */

export type SpokenLang = 'ta' | 'hi' | 'en';
export type Detection = { lang: SpokenLang; prob: number; probs: Record<SpokenLang, number>; mixed: boolean };

export const DETECT = {
  /** The UI only switches on detections at least this confident (client also needs 2 in a row). */
  CONFIDENT: 0.7,
  /**
   * Code-switched speech splits Whisper's language scores: Tamil and English each at least this likely
   * (measured: mixed clips 25/71, 52/38 and ~20/64 through the browser; clean single-language speech had ≤ 11% for the other).
   */
  SPLIT: 0.2,
} as const;

/**
 * Common English loanwords as they are written in Tamil script (how Whisper spells them in Tamil mode). Matched at
 * the start of a word, so suffixed forms count too: டாக்டரை, போன்ல, டிவில.
 */
const ENGLISH_IN_TAMIL = [
  'டாக்டர்', 'காபி', 'டீ', 'டிவி', 'போன்', 'கோல்', 'பாத்ரூம்', 'டாய்லெட்', 'ஹாஸ்பிடல்', 'ஹாஸ்பிட்டல்', 'டேப்லெட்', 'டேப்லட்',
  'மெடிசின்', 'பெட்', 'சேர்', 'லைட்', 'ஃபேன்', 'ஓகே', 'ஓக்கே', 'சாரி', 'ப்ளீஸ்', 'பிளீஸ்', 'தேங்க்ஸ்', 'பெயின்', 'பைன்', 'ஹெட்',
  'பிபி', 'சுகர்', 'பிராப்ளம்', 'ப்ராப்ளம்', 'ரூம்', 'டைம்', 'வாட்டர்', 'லஞ்ச்', 'டின்னர்', 'பிரேக்ஃபாஸ்ட்', 'மொபைல்', 'சார்ஜ்',
  'நியூஸ்', 'கிரிக்கெட்', 'மேட்ச்', 'சாங்', 'மியூசிக்', 'பிளாங்கெட்', 'ஷர்ட்', 'பஸ்', 'ஆபீஸ்', 'நர்ஸ்', 'அப்பாயின்ட்மென்ட்',
  'டெஸ்ட்', 'ரிப்போர்ட்', 'எமர்ஜென்சி', 'ஹெல்ப்', 'வெயிட்', 'ஸ்டாப்', 'ஃபீவர்', 'கோல்ட்', 'ஹாட்', 'சார்', 'மேடம்', 'டாடி',
  'மம்மி', 'பிரதர்', 'சிஸ்டர்', 'ஃப்ரெண்ட்', 'அர்ஜென்ட்', 'செக்', 'சூகர்', 'ஜூஸ்', 'பிஸ்கட்', 'பிரெட்', 'பில்லோ',
];

const TAMIL = /[\u0B80-\u0BFF]/;
const LATIN = /[a-z]/i;

/** Is this Tamil-script word an English loanword? */
function englishInTamil(word: string): boolean {
  return ENGLISH_IN_TAMIL.some((e) => word.startsWith(e));
}

/** Tamil + English in one utterance: Tamil words together with Latin words or English words in Tamil script. */
export function isTanglish(text: string): boolean {
  const words = text.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{M}]/gu, '')).filter(Boolean);
  const tamil = words.filter((w) => TAMIL.test(w) && !LATIN.test(w));
  const latin = words.filter((w) => LATIN.test(w)); // incl. English words with Tamil suffixes ("doctor-ஐ")
  if (!tamil.length) return false;
  if (latin.length) return true;
  const english = tamil.filter(englishInTamil).length;
  // At least one English word and at least one genuinely Tamil word.
  return english >= 1 && english < tamil.length;
}

/** Renormalise Whisper's language-token scores over ta/hi/en (Tamil is otherwise often split with Malayalam). */
export function restrictProbs(logits: Record<SpokenLang, number>, allowed: SpokenLang[] = ['ta', 'hi', 'en']): Record<SpokenLang, number> {
  const mx = Math.max(...allowed.map((l) => logits[l]));
  const ex = Object.fromEntries(allowed.map((l) => [l, Math.exp(logits[l] - mx)])) as Record<SpokenLang, number>;
  const z = Object.values(ex).reduce((a, b) => a + b, 0);
  return { ta: (ex.ta ?? 0) / z, hi: (ex.hi ?? 0) / z, en: (ex.en ?? 0) / z };
}

export function detection(probs: Record<SpokenLang, number>, transcript: string): Detection {
  const [lang, prob] = (Object.entries(probs) as [SpokenLang, number][]).sort((a, b) => b[1] - a[1])[0];
  const split = probs.ta >= DETECT.SPLIT && probs.en >= DETECT.SPLIT;
  const mixed = (lang === 'ta' || lang === 'en') && (isTanglish(transcript) || split);
  return { lang, prob: Math.round(prob * 1000) / 1000, probs, mixed };
}

/** From the transcript alone (cloud STT, or text input): script decides; Tamil+Latin = mixed. */
export function detectionFromText(text: string, fallback: SpokenLang): Detection {
  const lang: SpokenLang = TAMIL.test(text) ? 'ta' : /[ऀ-ॿ]/.test(text) ? 'hi' : LATIN.test(text) ? 'en' : fallback;
  const probs = { ta: lang === 'ta' ? 1 : 0, hi: lang === 'hi' ? 1 : 0, en: lang === 'en' ? 1 : 0 };
  return { lang, prob: 1, probs, mixed: isTanglish(text) };
}
