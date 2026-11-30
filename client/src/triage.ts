/**
 * Pain / emergency triage (rule-based, keyless). Spoken follow-up questions, one at a time:
 *   1. Where?  2. How bad, 0–10?  3. If ≥ 7: "Is it getting worse?" and "Any trouble breathing, chest pain, or
 *   weakness on one side?"  → then the SPEAKER decides: "Yes, it's an emergency" / "No, I'm okay".
 * The app never decides alone; red flags only pre-highlight "Yes". Not a medical assessment.
 * Pure functions, unit-tested from server/tests/triage.test.ts.
 */
import type { Lang } from './api';
import { NUMBER_WORDS, type PAIN_AREAS } from './care';

export type Trigger = 'pain' | 'breathing' | 'fall' | 'help';
export type AreaId = (typeof PAIN_AREAS)[number]['id'] | 'none';
export type TriageState = { trigger: Trigger; area?: AreaId; level?: number; worse?: boolean; redFlag?: boolean };
export type Step = 'where' | 'level' | 'worse' | 'redflags' | 'decide';

export const TRIAGE = {
  /** At or above this, ask the two extra questions. */
  ASK_MORE_AT: 7,
  /** At or above this, "Yes" is pre-highlighted. */
  SEVERE_AT: 8,
} as const;

/** What started the check, from the emergency keyword / phrase the decoder found. */
export function triggerOf(text: string): Trigger {
  const t = text.toLowerCase();
  if (/breath|preate|musu|moochu|saans|sans|மூச்சு|सांस|साँस/.test(t)) return 'breathing';
  if (/\bfell\b|fall|\bfel\b|vizhu|vilu|விழு|gir|गिर/.test(t)) return 'fall';
  if (/help|udhavi|utavi|madad|matat|bachao|pacao|kaapa|kapa|உதவி|மதத்|मदद|बचाओ|காப்பா/.test(t)) return 'help';
  return 'pain';
}

/** The next question. Trouble breathing goes straight to the decision: no time spent on pain questions. */
export function nextStep(s: TriageState): Step {
  if (s.trigger === 'breathing') return 'decide';
  if (s.area === undefined) return 'where';
  if (s.area === 'none') return 'decide';
  if (s.level === undefined) return 'level';
  if (s.level >= TRIAGE.ASK_MORE_AT && s.worse === undefined) return 'worse';
  if (s.level >= TRIAGE.ASK_MORE_AT && s.redFlag === undefined) return 'redflags';
  return 'decide';
}

export type RedFlag = 'chest' | 'breathing' | 'red-flag-answer' | 'severe';

/** Reasons to pre-highlight "Yes" (the speaker still has to tap it). */
export function redFlags(s: TriageState): RedFlag[] {
  const f: RedFlag[] = [];
  if (s.area === 'chest') f.push('chest');
  if (s.trigger === 'breathing') f.push('breathing');
  if (s.redFlag === true) f.push('red-flag-answer');
  if (s.level !== undefined && s.level >= TRIAGE.SEVERE_AT) f.push('severe');
  return f;
}

/** Any red flag pre-highlights "Yes, emergency" (the speaker still decides). */
export const suggestEmergency = (s: TriageState) => redFlags(s).length > 0;

// ------------------------------------------------------------- voice answers

const YES = [
  'yes',
  'yeah',
  'yep',
  'yup',
  'ya',
  'haan',
  'han',
  'ha',
  'aama',
  'aamam',
  'ama',
  'ஆமா',
  'ஆமாம்',
  'ஆம்',
  'ஆமாங்க',
  'हाँ',
  'हां',
  'हा',
  'जी',
];
const NO = ['no', 'nope', 'nah', 'not', 'illa', 'illai', 'nahi', 'nahin', 'இல்ல', 'இல்லை', 'இல்லங்க', 'வேண்டாம்', 'नहीं', 'नही', 'ना'];

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** "yes" / "no" in any of the three languages; null if unclear or both. */
export function parseYesNo(text: string): boolean | null {
  const w = words(text);
  const y = w.some((x) => YES.includes(x));
  const n = w.some((x) => NO.includes(x));
  return y === n ? null : y;
}

/** Extra spoken forms of 0–10 beyond care.ts NUMBER_WORDS (colloquial Tamil, Hindi spellings). */
const NUMBER_EXTRA: Record<string, number> = {
  ஒண்ணு: 1,
  ரெண்டு: 2,
  மூணு: 3,
  நாலு: 4,
  அஞ்சு: 5,
  ஏழு: 7,
  எட்டு: 8,
  பத்து: 10,
  பூஜ்யம்: 0,
  पांच: 5,
  छः: 6,
  छे: 6,
  सात: 7,
  आठ: 8,
  नौ: 9,
  दस: 10,
  शून्य: 0,
  zero: 0,
  nothing: 0,
};

/** First number 0–10 in what was said: digits, or number words in ta/hi/en ("seven out of ten" → 7). */
export function parseLevel(text: string): number | null {
  const lookup = new Map<string, number>(Object.entries(NUMBER_EXTRA));
  for (const l of ['en', 'ta', 'hi'] as Lang[]) NUMBER_WORDS[l].forEach((w, i) => lookup.set(w, i));
  for (const w of words(text)) {
    if (/^\d+$/.test(w)) {
      const n = Number(w);
      if (n >= 0 && n <= 10) return n;
      continue;
    }
    const known = lookup.get(w);
    if (known !== undefined) return known;
  }
  return null;
}

/** Spoken body-area words (all three languages, common synonyms) → area. */
/** Any character outside ASCII (Tamil, Devanagari…). */
const NON_ASCII = /[\u0080-\uFFFF]/;

const AREA_WORDS: Record<Exclude<AreaId, 'none'>, string[]> = {
  head: ['head', 'headache', 'forehead', 'தலை', 'தலைவலி', 'सिर', 'सर', 'माथा', 'thalai', 'sir'],
  chest: ['chest', 'heart', 'நெஞ்சு', 'நெஞ்சில்', 'மார்பு', 'सीना', 'सीने', 'छाती', 'दिल', 'nenju'],
  stomach: ['stomach', 'tummy', 'belly', 'abdomen', 'வயிறு', 'வயித்துல', 'வயிற்றில்', 'पेट', 'vayiru', 'pet'],
  back: ['back', 'spine', 'waist', 'முதுகு', 'இடுப்பு', 'पीठ', 'कमर', 'muthugu'],
  arm: ['arm', 'hand', 'shoulder', 'elbow', 'wrist', 'கை', 'தோள்', 'हाथ', 'बांह', 'कंधा', 'kai'],
  leg: ['leg', 'foot', 'feet', 'knee', 'ankle', 'கால்', 'முட்டி', 'पैर', 'टांग', 'घुटना', 'kaal'],
  throat: ['throat', 'neck', 'தொண்டை', 'கழுத்து', 'गला', 'गले', 'गर्दन'],
  tooth: ['tooth', 'teeth', 'mouth', 'jaw', 'பல்', 'வாய்', 'दांत', 'दाँत', 'मुंह'],
  general: ['body', 'everywhere', 'all', 'whole', 'உடம்பு', 'உடல்', 'शरीर', 'बदन'],
};
const NO_PAIN = ['no pain', 'nowhere', 'not hurt', 'வலி இல்ல', 'வலி இல்லை', 'எங்கும் இல்ல', 'दर्द नहीं', 'कहीं नहीं'];

/** Body area in what was said; 'none' for "no pain / nowhere"; null if unclear. */
export function parseArea(text: string): AreaId | null {
  const low = text.toLowerCase();
  if (NO_PAIN.some((p) => low.includes(p))) return 'none';
  const w = words(text);
  for (const [area, list] of Object.entries(AREA_WORDS) as [Exclude<AreaId, 'none'>, string[]][]) {
    // Tamil/Hindi words carry suffixes (வயித்துல, नेंजில்): match at the start of a word.
    if (w.some((x) => list.some((k) => x === k || (k.length >= 3 && NON_ASCII.test(k) && x.startsWith(k))))) return area;
  }
  return null;
}

// ------------------------------------------------------------- questions (spoken, one at a time)

export const QUESTIONS: Record<Exclude<Step, 'decide'> | 'whereHurt' | 'decide', Record<Lang, string>> = {
  where: { en: 'Where does it hurt?', ta: 'எங்கே வலிக்குது?', hi: 'कहाँ दर्द है?' },
  whereHurt: { en: 'Are you hurt anywhere? Where?', ta: 'எங்காவது அடிபட்டதா? எங்கே?', hi: 'कहीं चोट लगी है? कहाँ?' },
  level: { en: 'How bad is it, from 0 to 10?', ta: '0 முதல் 10 வரை, எவ்வளவு வலிக்குது?', hi: '0 से 10 तक, कितना दर्द है?' },
  worse: { en: 'Is it getting worse?', ta: 'வலி அதிகமாகிக்கொண்டே இருக்கா?', hi: 'क्या दर्द बढ़ रहा है?' },
  redflags: {
    en: 'Any trouble breathing, chest pain, or weakness on one side?',
    ta: 'மூச்சுத் திணறல், நெஞ்சு வலி, அல்லது ஒரு பக்கம் பலவீனம் இருக்கா?',
    hi: 'क्या साँस लेने में तकलीफ़, सीने में दर्द, या एक तरफ़ कमज़ोरी है?',
  },
  decide: { en: 'Is this an emergency?', ta: 'இது அவசரமா?', hi: 'क्या यह आपातकाल है?' },
};

/** The question for a step, in the speaker's language. */
export function questionFor(step: Step, s: TriageState, lang: Lang): string {
  if (step === 'where') return QUESTIONS[s.trigger === 'pain' ? 'where' : 'whereHurt'][lang];
  return QUESTIONS[step][lang];
}

// ------------------------------------------------------------- caregiver summary

const AREA_PAIN: Record<Exclude<AreaId, 'none'>, Record<Lang, string>> = {
  head: { en: 'head pain', ta: 'தலை வலி', hi: 'सिर में दर्द' },
  chest: { en: 'chest pain', ta: 'நெஞ்சு வலி', hi: 'सीने में दर्द' },
  stomach: { en: 'stomach pain', ta: 'வயிறு வலி', hi: 'पेट में दर्द' },
  back: { en: 'back pain', ta: 'முதுகு வலி', hi: 'पीठ में दर्द' },
  arm: { en: 'arm pain', ta: 'கை வலி', hi: 'हाथ में दर्द' },
  leg: { en: 'leg pain', ta: 'கால் வலி', hi: 'पैर में दर्द' },
  throat: { en: 'throat pain', ta: 'தொண்டை வலி', hi: 'गले में दर्द' },
  tooth: { en: 'tooth pain', ta: 'பல் வலி', hi: 'दांत में दर्द' },
  general: { en: 'pain all over', ta: 'உடம்பு முழுக்க வலி', hi: 'पूरे शरीर में दर्द' },
};

const OPENING: Record<Trigger, Record<Lang, (n: string) => string>> = {
  pain: { en: (n) => `${n} reported`, ta: (n) => `${n} சொன்னது:`, hi: (n) => `${n} ने बताया:` },
  breathing: {
    en: (n) => `${n} reported trouble breathing`,
    ta: (n) => `${n} மூச்சுத் திணறல் என்று சொன்னார்`,
    hi: (n) => `${n} ने साँस लेने में तकलीफ़ बताई`,
  },
  fall: { en: (n) => `${n} said they fell`, ta: (n) => `${n} கீழே விழுந்ததாகச் சொன்னார்`, hi: (n) => `${n} ने बताया कि वे गिर गए` },
  help: { en: (n) => `${n} asked for help`, ta: (n) => `${n} உதவி கேட்டார்`, hi: (n) => `${n} ने मदद माँगी` },
};

const PHRASES = {
  level: { en: (x: number) => `${x} out of 10`, ta: (x: number) => `பத்துக்கு ${x}`, hi: (x: number) => `दस में से ${x}` },
  worse: { en: 'getting worse', ta: 'வலி அதிகமாகிக்கொண்டே இருக்கிறது', hi: 'दर्द बढ़ रहा है' },
  notWorse: { en: 'not getting worse', ta: 'வலி அதிகமாகவில்லை', hi: 'दर्द नहीं बढ़ रहा' },
  redYes: {
    en: 'has trouble breathing, chest pain or weakness on one side',
    ta: 'மூச்சுத் திணறல், நெஞ்சு வலி அல்லது ஒரு பக்க பலவீனம் இருக்கிறது',
    hi: 'साँस की तकलीफ़, सीने में दर्द या एक तरफ़ कमज़ोरी है',
  },
  redNo: {
    en: 'no trouble breathing, chest pain or weakness on one side',
    ta: 'மூச்சுத் திணறல், நெஞ்சு வலி, ஒரு பக்க பலவீனம் எதுவும் இல்லை',
    hi: 'साँस की तकलीफ़, सीने में दर्द या एक तरफ़ कमज़ोरी नहीं है',
  },
  notHurt: { en: 'not hurt anywhere', ta: 'எங்கும் அடிபடவில்லை', hi: 'कहीं चोट नहीं लगी' },
  at: { en: (t: string) => `at ${t}`, ta: (t: string) => `நேரம் ${t}`, hi: (t: string) => `समय ${t}` },
  yes: {
    en: (n: string) => `${n} says it is an emergency.`,
    ta: (n: string) => `இது அவசரம் என்று ${n} சொல்கிறார்.`,
    hi: (n: string) => `${n} कहते हैं कि यह आपातकाल है।`,
  },
  no: {
    en: (n: string) => `${n} says they are okay.`,
    ta: (n: string) => `தான் நலமாக இருப்பதாக ${n} சொல்கிறார்.`,
    hi: (n: string) => `${n} कहते हैं कि वे ठीक हैं।`,
  },
} as const;

/** "8:42 pm" (en) / "20:42" (ta, hi). */
export function clockTime(d: Date, lang: Lang): string {
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return lang === 'en' ? `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}` : `${String(h).padStart(2, '0')}:${m}`;
}

/**
 * One short paragraph the caregiver hears in one go, built only from the answers given — nothing inferred.
 * e.g. "Murugan reported head pain, 8 out of 10, getting worse, no trouble breathing, chest pain or weakness on one
 * side, at 8:42 pm. Murugan says it is an emergency."
 */
export function summaryText(s: TriageState, o: { name: string; at: Date; lang: Lang; emergency: boolean }): string {
  const L = o.lang;
  const parts: string[] = [];
  const opening = OPENING[s.trigger][L](o.name);
  if (s.area && s.area !== 'none') parts.push(AREA_PAIN[s.area][L]);
  else if (s.area === 'none' && s.trigger !== 'pain') parts.push(PHRASES.notHurt[L]);
  if (s.level !== undefined) parts.push(PHRASES.level[L](s.level));
  if (s.worse !== undefined) parts.push(s.worse ? PHRASES.worse[L] : PHRASES.notWorse[L]);
  if (s.redFlag !== undefined) parts.push(s.redFlag ? PHRASES.redYes[L] : PHRASES.redNo[L]);
  parts.push(PHRASES.at[L](clockTime(o.at, L)));
  const sep = s.trigger === 'pain' ? ' ' : ', ';
  const first = `${opening}${parts.length ? sep : ''}${parts.join(', ')}`;
  const end = L === 'hi' ? '।' : '.';
  return `${first}${end} ${(o.emergency ? PHRASES.yes : PHRASES.no)[L](o.name)}`;
}

/** A spoken answer to the current question → the state change, or null when it wasn't understood. */
export function answerFromSpeech(step: Step, text: string): Partial<TriageState> | null {
  if (step === 'where') {
    const area = parseArea(text);
    return area ? { area } : null;
  }
  if (step === 'level') {
    const level = parseLevel(text);
    return level === null ? null : { level };
  }
  if (step === 'worse' || step === 'redflags') {
    const yn = parseYesNo(text);
    if (yn === null) return null;
    return step === 'worse' ? { worse: yn } : { redFlag: yn };
  }
  return null;
}
