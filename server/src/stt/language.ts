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
  'டாக்டர்',
  'காபி',
  'டீ',
  'டிவி',
  'போன்',
  'கோல்',
  'பாத்ரூம்',
  'டாய்லெட்',
  'ஹாஸ்பிடல்',
  'ஹாஸ்பிட்டல்',
  'டேப்லெட்',
  'டேப்லட்',
  'மெடிசின்',
  'பெட்',
  'சேர்',
  'லைட்',
  'ஃபேன்',
  'ஓகே',
  'ஓக்கே',
  'சாரி',
  'ப்ளீஸ்',
  'பிளீஸ்',
  'தேங்க்ஸ்',
  'பெயின்',
  'பைன்',
  'ஹெட்',
  'பிபி',
  'சுகர்',
  'பிராப்ளம்',
  'ப்ராப்ளம்',
  'ரூம்',
  'டைம்',
  'வாட்டர்',
  'லஞ்ச்',
  'டின்னர்',
  'பிரேக்ஃபாஸ்ட்',
  'மொபைல்',
  'சார்ஜ்',
  'நியூஸ்',
  'கிரிக்கெட்',
  'மேட்ச்',
  'சாங்',
  'மியூசிக்',
  'பிளாங்கெட்',
  'ஷர்ட்',
  'பஸ்',
  'ஆபீஸ்',
  'நர்ஸ்',
  'அப்பாயின்ட்மென்ட்',
  'டெஸ்ட்',
  'ரிப்போர்ட்',
  'எமர்ஜென்சி',
  'ஹெல்ப்',
  'வெயிட்',
  'ஸ்டாப்',
  'ஃபீவர்',
  'கோல்ட்',
  'ஹாட்',
  'சார்',
  'மேடம்',
  'டாடி',
  'மம்மி',
  'பிரதர்',
  'சிஸ்டர்',
  'ஃப்ரெண்ட்',
  'அர்ஜென்ட்',
  'செக்',
  'சூகர்',
  'ஜூஸ்',
  'பிஸ்கட்',
  'பிரெட்',
  'பில்லோ',
];

const TAMIL = /[\u0B80-\u0BFF]/;
const LATIN = /[a-z]/i;

/** Is this Tamil-script word an English loanword? */
function englishInTamil(word: string): boolean {
  return ENGLISH_IN_TAMIL.some((e) => word.startsWith(e));
}

/** Tamil + English in one utterance: Tamil words together with Latin words or English words in Tamil script. */
export function isTanglish(text: string): boolean {
  const words = text
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{M}]/gu, ''))
    .filter(Boolean);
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

/** Language probabilities + transcript → the detected language, its probability, and whether Tamil + English was mixed. */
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

/** English loanwords as Whisper writes them in Tamil script → English, for display ("டாக்டர்" → "doctor"). */
const LOAN_EN: Record<string, string> = {
  டாக்டர்: 'doctor',
  காபி: 'coffee',
  டிவி: 'TV',
  போன்: 'phone',
  கோல்: 'call',
  பாத்ரூம்: 'bathroom',
  டாய்லெட்: 'toilet',
  ஹாஸ்பிடல்: 'hospital',
  ஹாஸ்பிட்டல்: 'hospital',
  டேப்லெட்: 'tablet',
  டேப்லட்: 'tablet',
  மெடிசின்: 'medicine',
  லைட்: 'light',
  ஃபேன்: 'fan',
  ஓகே: 'okay',
  ஓக்கே: 'okay',
  சாரி: 'sorry',
  ப்ளீஸ்: 'please',
  பிளீஸ்: 'please',
  தேங்க்ஸ்: 'thanks',
  பெயின்: 'pain',
  ஹெட்: 'head',
  பிபி: 'BP',
  சுகர்: 'sugar',
  டைம்: 'time',
  வாட்டர்: 'water',
  லஞ்ச்: 'lunch',
  டின்னர்: 'dinner',
  மொபைல்: 'mobile',
  நியூஸ்: 'news',
  பஸ்: 'bus',
  நர்ஸ்: 'nurse',
  எமர்ஜென்சி: 'emergency',
  ஹெல்ப்: 'help',
  வெயிட்: 'wait',
  ஸ்டாப்: 'stop',
  ஃபீவர்: 'fever',
  ஜூஸ்: 'juice',
  பிஸ்கட்: 'biscuit',
  பிரெட்: 'bread',
  டெஸ்ட்: 'test',
  ரிப்போர்ட்: 'report',
  ஆபீஸ்: 'office',
};

/** A suffix cut from a Tamil word starts with a vowel sign or virama: make it a standalone vowel ("ை" → "ஐ"). */
const VOWEL_SIGN: Record<string, string> = {
  'ா': 'ஆ',
  'ி': 'இ',
  'ீ': 'ஈ',
  'ு': 'உ',
  'ூ': 'ஊ',
  'ெ': 'எ',
  'ே': 'ஏ',
  'ை': 'ஐ',
  'ொ': 'ஒ',
  'ோ': 'ஓ',
  'ௌ': 'ஔ',
};
function tamilSuffix(sfx: string): string {
  if (sfx.startsWith('்')) return sfx.slice(1);
  const first = sfx[0];
  return VOWEL_SIGN[first] ? VOWEL_SIGN[first] + sfx.slice(1) : sfx;
}

/**
 * Mixed Tamil + English for display: English words in English, Tamil words in Tamil. Whisper (in Tamil mode)
 * writes English loanwords in Tamil script; known ones are shown in English, keeping a Tamil case suffix
 * ("டாக்டரை" → "doctor-ஐ"). Unknown words are left as they are. Display only; decoding uses the original.
 */
export function englishLoanwords(text: string): string {
  return text
    .split(/(\s+)/)
    .map((tok) => {
      const m = tok.match(/^([஀-௿]+)(\W*)$/u);
      if (!m) return tok;
      const [, word, punct] = m;
      for (const [ta, en] of Object.entries(LOAN_EN)) {
        if (word === ta) return en + punct;
        // Tamil stems drop the final virama before a suffix: டாக்டர் + ஐ → டாக்டரை.
        const stem = ta.endsWith('்') ? ta.slice(0, -1) : ta;
        if (word.startsWith(stem) && word.length > stem.length && word.length - stem.length <= 3)
          return `${en}-${tamilSuffix(word.slice(stem.length))}${punct}`;
      }
      return tok;
    })
    .join('');
}
