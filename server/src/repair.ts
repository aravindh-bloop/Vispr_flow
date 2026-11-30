/**
 * Sentence repair. Speakers after a stroke often speak telegraphically ("i sleep now", "water me"); the listener
 * should hear one complete, polite sentence with the SAME meaning.
 *   1. Phrase bank: content-word overlap (+ phonetic word matching) → that phrase's full sentence.
 *   2. Keyless rules per language for common telegraphic patterns.
 *   3. (understand.ts) With an LLM: a strict rewrite, accepted only if validateRepair() finds nothing added.
 * Pure functions; unit-tested in tests/repair.test.ts.
 */
import { similarity } from './decoder/distance.js';
import { toPhonetic } from './decoder/transliterate.js';
import type { PhraseRecord } from './decoder/types.js';
import { textsFor } from './phrase-texts.js';

export type RepairLang = 'en' | 'ta' | 'hi';
export type RepairResult = { sentence: string; rule: string };

export const REPAIR = {
  /** Telegraphic speech is short; longer sentences are spoken as heard. */
  MAX_INPUT_WORDS: 4,
  /** A repaired sentence must stay short (spec: under 12 words). */
  MAX_OUTPUT_WORDS: 12,
  /** Two words count as "the same word" at this phonetic similarity (or a shared 4-letter stem). */
  WORD_SIM: 0.8,
  STEM_LETTERS: 4,
} as const;

/** Grammar / politeness words: ignored when matching meaning, and allowed to be added by a repair. */
const FUNCTION_WORDS: Record<RepairLang, string[]> = {
  en: [
    'i',
    'me',
    'my',
    'mine',
    'you',
    'your',
    'we',
    'us',
    'it',
    'a',
    'an',
    'the',
    'to',
    'of',
    'in',
    'on',
    'at',
    'for',
    'with',
    'is',
    'am',
    'are',
    'be',
    'do',
    'want',
    'wanna',
    'need',
    'please',
    'can',
    'could',
    'would',
    'will',
    'like',
    'have',
    'has',
    'give',
    'get',
    'some',
    'and',
    'just',
    'im',
    "i'm",
    'gonna',
    'let',
    'lets',
  ],
  ta: [
    'நான்',
    'எனக்கு',
    'என்',
    'என்னை',
    'எனக்கும்',
    'நீ',
    'நீங்க',
    'நீங்கள்',
    'ஒரு',
    'வேணும்',
    'வேண்டும்',
    'கொடு',
    'கொடுங்க',
    'கொடுங்கள்',
    'தயவுசெய்து',
    'கொஞ்சம்',
    'ப்ளீஸ்',
  ],
  hi: [
    'मैं',
    'मुझे',
    'मेरा',
    'मेरी',
    'मेरे',
    'आप',
    'तुम',
    'एक',
    'है',
    'हूँ',
    'हूं',
    'हो',
    'को',
    'का',
    'की',
    'के',
    'में',
    'पर',
    'चाहिए',
    'चाहता',
    'चाहती',
    'दो',
    'दीजिए',
    'दीजिये',
    'कृपया',
    'थोड़ा',
    'भी',
    'ना',
  ],
};

/** Times: never invented, but carried over when the speaker said them. */
const ADVERBS: Record<'now' | 'later', Record<RepairLang, string[]>> = {
  now: { en: ['now'], ta: ['இப்போ', 'இப்ப', 'இப்போது'], hi: ['अभी'] },
  later: { en: ['later'], ta: ['அப்புறம்', 'அப்புறமா'], hi: ['बाद'] },
};
const ADVERB_SAY: Record<'now' | 'later', Record<RepairLang, string>> = {
  now: { en: 'now', ta: 'இப்போ', hi: 'अभी' },
  later: { en: 'later', ta: 'அப்புறம்', hi: 'बाद में' },
};

/** Symptoms and medical words: never "repaired" by the keyless rules; LLM repairs of these are grammar-only. */
const SYMPTOMS: Record<RepairLang, string[]> = {
  en: [
    'pain',
    'hurt',
    'hurts',
    'hurting',
    'ache',
    'aching',
    'fever',
    'cough',
    'dizzy',
    'vomit',
    'vomiting',
    'sick',
    'bleeding',
    'blood',
    'breathe',
    'breath',
    'breathing',
    'chest',
    'headache',
    'cold',
    'numb',
    'weak',
  ],
  ta: ['வலி', 'வலிக்குது', 'வலிக்கிறது', 'காய்ச்சல்', 'இருமல்', 'மயக்கம்', 'வாந்தி', 'மூச்சு', 'ரத்தம்', 'நெஞ்சு'],
  hi: ['दर्द', 'बुखार', 'खांसी', 'खाँसी', 'चक्कर', 'उल्टी', 'सांस', 'साँस', 'खून', 'सीने', 'सीना'],
};
const MEDICAL = {
  en: ['medicine', 'tablet', 'tablets', 'pill', 'pills', 'doctor', 'dose', 'insulin', 'injection'],
  ta: ['மாத்திரை', 'மருந்து', 'டாக்டர்', 'ஊசி'],
  hi: ['दवा', 'दवाई', 'गोली', 'डॉक्टर', 'इंजेक्शन'],
} as const;

/** Single words that are answers or greetings, not requests ("yes" must never become "I need yes"). */
const INTERJECTIONS: Record<RepairLang, string[]> = {
  en: ['yes', 'no', 'ok', 'okay', 'hello', 'hi', 'thanks', 'thank', 'bye', 'sorry', 'please', 'help', 'stop', 'wait'],
  ta: ['ஆமா', 'ஆமாம்', 'இல்ல', 'இல்லை', 'சரி', 'வணக்கம்', 'நன்றி', 'போதும்', 'வேண்டாம்'],
  hi: ['हाँ', 'हां', 'नहीं', 'ठीक', 'नमस्ते', 'धन्यवाद', 'शुक्रिया', 'बस', 'रुको'],
};

/** English words that are verbs: "sleep" → "I want to sleep", never "I need sleep"; never "Please give me help". */
const EN_VERBS = [
  'sleep',
  'eat',
  'drink',
  'go',
  'sit',
  'stand',
  'walk',
  'rest',
  'pee',
  'poop',
  'bathe',
  'wash',
  'lie',
  'read',
  'pray',
  'talk',
  'call',
  'tell',
  'show',
  'bring',
  'take',
  'wake',
  'leave',
  'hold',
  'lift',
  'come',
  'play',
  'watch',
  'listen',
  'change',
  'move',
  'turn',
  'open',
  'close',
  'shower',
  'brush',
  'shave',
  'dress',
  'cook',
  'write',
];
/** "I <x> now": x must be an action, not an auxiliary or a feeling ("I feel cold now" stays as said). */
const EN_NOT_ACTION = [
  'am',
  'want',
  'need',
  'have',
  'can',
  'will',
  'would',
  'do',
  'did',
  'was',
  'feel',
  'like',
  'think',
  'love',
  'know',
  'see',
  'hear',
  'understand',
  'remember',
  'forgot',
  'miss',
  'hate',
  'hope',
  'mean',
  'must',
  'should',
  'could',
  'may',
];

/** Tamil / Hindi action words → "want to" form (small, explicit tables; anything else is treated as a noun). */
const TA_WANT: Record<string, string> = {
  தூங்கு: 'தூங்கணும்',
  சாப்பிடு: 'சாப்பிடணும்',
  குடி: 'குடிக்கணும்',
  போ: 'போகணும்',
  உட்காரு: 'உட்காரணும்',
  படு: 'படுக்கணும்',
  குளி: 'குளிக்கணும்',
  நட: 'நடக்கணும்',
  பேசு: 'பேசணும்',
  எழுந்திரு: 'எழுந்திருக்கணும்',
};
const HI_INFINITIVE: Record<string, string> = {
  सो: 'सोना',
  खा: 'खाना',
  पी: 'पीना',
  जा: 'जाना',
  बैठ: 'बैठना',
  लेट: 'लेटना',
  नहा: 'नहाना',
  चल: 'चलना',
  उठ: 'उठना',
  बात: 'बात करनी',
};
/** Hindi words ending in -ना that are nouns, not infinitives. */
const HI_NOUNS_IN_NA = ['खाना', 'पाना', 'गाना'];

/** Uncountable things take no article ("I need water"); other single nouns take a/an ("I need a blanket"). */
const EN_MASS = [
  'water',
  'food',
  'coffee',
  'tea',
  'milk',
  'juice',
  'rice',
  'bread',
  'soup',
  'medicine',
  'help',
  'air',
  'rest',
  'sugar',
  'salt',
  'ice',
  'money',
  'music',
  'silence',
  'privacy',
  'company',
  'light',
  'fruit',
  'oil',
  'cream',
  'lotion',
  'toilet',
];
function withArticle(noun: string): string {
  if (has(EN_MASS, noun) || /s$/.test(noun)) return noun;
  return `${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`;
}

// ---------------------------------------------------------------- helpers

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s'’]/gu, ' ')
    .replace(/[’]/g, "'")
    .split(/\s+/)
    .filter(Boolean);
}

export function scriptLang(text: string): RepairLang {
  if (/[஀-௿]/.test(text)) return 'ta';
  if (/[ऀ-ॿ]/.test(text)) return 'hi';
  return 'en';
}

const has = (list: readonly string[], w: string) => list.includes(w);
const adverbOf = (w: string, lang: RepairLang): 'now' | 'later' | null =>
  has(ADVERBS.now[lang], w) ? 'now' : has(ADVERBS.later[lang], w) ? 'later' : null;

/** "Same word" across slurred / inflected forms: phonetic similarity, or a shared stem (sleep/sleeping, தூங்கு/தூங்கணும்). */
export function sameWord(a: string, b: string): boolean {
  const pa = toPhonetic(a).replace(/\s+/g, '');
  const pb = toPhonetic(b).replace(/\s+/g, '');
  if (!pa || !pb) return false;
  if (pa === pb) return true;
  const n = REPAIR.STEM_LETTERS;
  if (pa.length >= n && pb.length >= n && pa.slice(0, n) === pb.slice(0, n)) return true;
  return similarity(pa, pb) >= REPAIR.WORD_SIM;
}

/** Meaning-bearing words: not grammar, not now/later. */
export function contentWords(text: string, lang: RepairLang): string[] {
  return tokens(text).filter((w) => !has(FUNCTION_WORDS[lang], w) && !adverbOf(w, lang) && !(lang === 'hi' && w === 'में'));
}

export function isMedical(text: string, lang: RepairLang = scriptLang(text)): boolean {
  return tokens(text).some(
    (w) =>
      has(SYMPTOMS[lang], w) || has(MEDICAL[lang] as readonly string[], w) || SYMPTOMS[lang].some((s) => s.length >= 3 && w.startsWith(s)),
  );
}

function adverbsIn(text: string, lang: RepairLang): ('now' | 'later')[] {
  return [
    ...new Set(
      tokens(text)
        .map((w) => adverbOf(w, lang))
        .filter((a): a is 'now' | 'later' => a !== null),
    ),
  ];
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- 1. phrase bank

export type PhraseMatch = { phrase: PhraseRecord; sentence: string; coverage: number };

/**
 * The phrase whose content words are exactly what the speaker said (in the spoken language, or the English
 * meaning), e.g. "i sleep now" → "I want to sleep" (+ the "now" they said). Both directions must be covered, so
 * "I want to go outside" never matches "I want water". Returns null when nothing fits.
 */
export function phraseBankMatch(heard: string, lang: RepairLang, phrases: PhraseRecord[]): PhraseMatch | null {
  const said = contentWords(heard, lang);
  if (!said.length || tokens(heard).length > REPAIR.MAX_INPUT_WORDS + 2) return null;
  let best: PhraseMatch | null = null;
  for (const p of phrases) {
    const all = textsFor(p);
    const own = lang === 'en' ? p.meaningEn : (all[lang] ?? (scriptLang(p.textNative ?? '') === lang ? p.textNative : null));
    if (!own) continue;
    const target = contentWords(own, lang);
    if (!target.length) continue;
    const saidCovered = said.filter((w) => target.some((t) => sameWord(w, t))).length / said.length;
    const targetCovered = target.filter((t) => said.some((w) => sameWord(w, t))).length / target.length;
    const coverage = Math.min(saidCovered, targetCovered);
    if (coverage === 1 && (!best || target.length > contentWords(best.sentence, lang).length)) {
      best = { phrase: p, sentence: withAdverbs(own, heard, lang), coverage };
    }
  }
  return best;
}

/** Carry "now" / "later" from what was said into the phrase sentence, if the phrase lacks it. */
export function withAdverbs(sentence: string, heard: string, lang: RepairLang): string {
  const missing = adverbsIn(heard, lang).filter((a) => !adverbsIn(sentence, lang).includes(a));
  if (!missing.length) return sentence;
  const words = missing.map((a) => ADVERB_SAY[a][lang]).join(' ');
  const base = sentence.trim().replace(/[.!?।]+$/u, '');
  // English: append ("I want to sleep now"). Tamil / Hindi: time word up front reads naturally.
  return lang === 'en' ? `${base} ${words}` : `${words} ${base}`;
}

// ---------------------------------------------------------------- 2. keyless rules

/**
 * Common telegraphic patterns → one complete, polite sentence. Returns null when no rule applies (then the words
 * are spoken as heard). Symptom words are never rewritten here.
 */
export function ruleRepair(heard: string, lang: RepairLang): RepairResult | null {
  const w = tokens(heard);
  if (!w.length || w.length > REPAIR.MAX_INPUT_WORDS) return null;
  if (w.some((x) => has(SYMPTOMS[lang], x))) return null;
  const time = adverbsIn(heard, lang)[0];
  const core = w.filter((x) => !adverbOf(x, lang) && !(lang === 'hi' && x === 'में'));
  const rules = { en: englishRules, ta: tamilRules, hi: hindiRules }[lang];
  return rules(core, time);
}

type Adverb = ReturnType<typeof adverbsIn>[number];
const isContentWord = (lang: RepairLang, x: string) => !has(INTERJECTIONS[lang], x) && !has(FUNCTION_WORDS[lang], x);

/** English: "I <verb> now", "<noun> me", a bare known verb. */
function englishRules(core: string[], time: Adverb | undefined): RepairResult | null {
  const then = time ? ` ${time}` : '';
  // "I <verb> now" → "I want to <verb> now"
  if (core.length === 2 && core[0] === 'i' && time && !has(EN_NOT_ACTION, core[1])) {
    return { sentence: `I want to ${core[1]} ${time}.`, rule: 'en:i-verb-now' };
  }
  // "<noun> me" → "Please give me <noun>"
  if (core.length === 2 && core[1] === 'me' && !has(EN_VERBS, core[0]) && isContentWord('en', core[0])) {
    return { sentence: `Please give me ${withArticle(core[0])}${then}.`, rule: 'en:noun-me' };
  }
  // bare known verb → "I want to <verb>". (No "I need <word>" for unknown single words: a misheard word would
  // become a confident nonsense request. Everyday nouns are handled by intents.ts.)
  if (core.length === 1 && has(EN_VERBS, core[0])) return { sentence: `I want to ${core[0]}${then}.`, rule: 'en:bare-verb' };
  return null;
}

/** The other word of a two-word "<noun> me" / "me <noun>" phrase, or null. */
function otherThan(core: string[], me: string): string | null {
  if (core.length !== 2 || (core[0] !== me && core[1] !== me)) return null;
  return core[0] === me ? core[1] : core[0];
}

/** Tamil: "நான் <verb/noun> இப்போ", "<noun> எனக்கு", a bare known verb. */
function tamilRules(core: string[], time: Adverb | undefined): RepairResult | null {
  const now = time ? `${ADVERB_SAY[time].ta} ` : '';
  // "நான் <verb> இப்போ" → "நான் இப்போ <verb>-ணும்" ; "நான் <noun> இப்போ" → "எனக்கு இப்போ <noun> வேணும்"
  if (core.length === 2 && core[0] === 'நான்' && time && !has(INTERJECTIONS.ta, core[1])) {
    const v = TA_WANT[core[1]];
    return v
      ? { sentence: `நான் ${now}${v}.`, rule: 'ta:i-verb-now' }
      : { sentence: `எனக்கு ${now}${core[1]} வேணும்.`, rule: 'ta:i-noun-now' };
  }
  // "<noun> எனக்கு" / "எனக்கு <noun>" → "தயவுசெய்து எனக்கு <noun> கொடுங்க"
  const n = otherThan(core, 'எனக்கு');
  if (n && isContentWord('ta', n) && !TA_WANT[n]) return { sentence: `தயவுசெய்து எனக்கு ${now}${n} கொடுங்க.`, rule: 'ta:noun-me' };
  // bare known verb → "நான் <verb>-ணும்" (unknown single words are not turned into requests)
  if (core.length === 1 && TA_WANT[core[0]]) return { sentence: `நான் ${now}${TA_WANT[core[0]]}.`, rule: 'ta:bare-verb' };
  return null;
}

/** Hindi (gender-neutral forms: "मुझे … है / चाहिए"). */
function hindiRules(core: string[], time: Adverb | undefined): RepairResult | null {
  const now = time ? `${ADVERB_SAY[time].hi} ` : '';
  const infinitive = (x: string) => HI_INFINITIVE[x] ?? (x.endsWith('ना') && !has(HI_NOUNS_IN_NA, x) ? x : null);
  // "मैं <verb> अभी" → "मुझे अभी <verb>ना है" ; "मैं <noun> अभी" → "मुझे अभी <noun> चाहिए"
  if (core.length === 2 && core[0] === 'मैं' && time && !has(INTERJECTIONS.hi, core[1])) {
    const v = infinitive(core[1]);
    return v ? { sentence: `मुझे ${now}${v} है।`, rule: 'hi:i-verb-now' } : { sentence: `मुझे ${now}${core[1]} चाहिए।`, rule: 'hi:i-noun-now' };
  }
  // "<noun> मुझे" / "मुझे <noun>" → "कृपया मुझे <noun> दीजिए"
  const n = otherThan(core, 'मुझे');
  if (n && isContentWord('hi', n) && !HI_INFINITIVE[n]) return { sentence: `कृपया मुझे ${now}${n} दीजिए।`, rule: 'hi:noun-me' };
  // bare known verb → "मुझे <verb>ना है" (unknown single words are not turned into requests)
  if (core.length === 1 && HI_INFINITIVE[core[0]]) return { sentence: `मुझे ${now}${HI_INFINITIVE[core[0]]} है।`, rule: 'hi:bare-verb' };
  return null;
}

// ---------------------------------------------------------------- 3. LLM safety

/** Grammar-only additions allowed when the content is medical. */
const MEDICAL_GRAMMAR: Record<RepairLang, string[]> = {
  en: ['i', 'my', 'me', 'a', 'an', 'the', 'is', 'am', 'are', 'have', 'has', 'it', 'in', 'on', 'of', 'to', 'and'],
  ta: ['எனக்கு', 'நான்', 'என்', 'ஒரு'],
  hi: ['मुझे', 'मैं', 'मेरा', 'मेरी', 'मेरे', 'है', 'हूँ', 'हूं', 'हो', 'को', 'का', 'की', 'के', 'में', 'एक'],
};

export type RepairCheck = { ok: true } | { ok: false; reason: string };

/**
 * Accept a rewritten sentence only if it ADDS nothing: every meaning-bearing word must come from what was heard
 * (same word or inflection), no new numbers, no new capitalised names, at most 12 words. Politeness/grammar words
 * ("please", "I want", "give me") may be added — except for medical content, where only grammar words may be.
 */
/** A capitalised word in the rewrite (not sentence-initial, not "I") that wasn't heard: an added name. */
function addedName(heard: string, repaired: string): string | undefined {
  const inWords = new Set(tokens(heard));
  return repaired
    .split(/\s+/)
    .slice(1)
    .map((x) => x.replace(/[^\p{L}']/gu, ''))
    .filter((x) => /^\p{Lu}/u.test(x) && x !== 'I')
    .find((n) => !inWords.has(n.toLowerCase()));
}

/** Why one output word is not allowed, or null when it is (grammar, a heard word, or a heard time word). */
function wordProblem(w: string, heard: string, heardWords: string[], allowed: string[], lang: RepairLang, medical: boolean): string | null {
  if (/^\d+$/.test(w) || has(allowed, w) || (lang === 'hi' && w === 'में')) return null; // numbers: checked separately
  const time = adverbOf(w, lang);
  if (time) return adverbsIn(heard, lang).includes(time) ? null : `added time "${w}"`;
  if (heardWords.some((h) => sameWord(h, w))) return null;
  return `${medical ? 'medical: only grammar may change' : 'added'} "${w}"`;
}

export function validateRepair(heard: string, repaired: string, lang: RepairLang): RepairCheck {
  const out = tokens(repaired);
  if (!out.length) return { ok: false, reason: 'empty' };
  if (out.length > REPAIR.MAX_OUTPUT_WORDS) return { ok: false, reason: `too long (${out.length} words)` };
  const inDigits = new Set(heard.match(/\d+/g) ?? []);
  const newNumber = (repaired.match(/\d+/g) ?? []).find((d) => !inDigits.has(d));
  if (newNumber) return { ok: false, reason: `added number ${newNumber}` };
  const name = lang === 'en' ? addedName(heard, repaired) : undefined;
  if (name) return { ok: false, reason: `added name ${name}` };
  const medical = isMedical(heard, lang);
  const heardWords = tokens(heard);
  const allowed = medical ? MEDICAL_GRAMMAR[lang] : FUNCTION_WORDS[lang];
  for (const w of out) {
    const problem = wordProblem(w, heard, heardWords, allowed, lang, medical);
    if (problem) return { ok: false, reason: problem };
  }
  return { ok: true };
}

export const REPAIR_SYSTEM_PROMPT = [
  'You repair telegraphic speech from a person with a speech disorder (after a stroke) so a listener hears one',
  'complete, polite sentence with EXACTLY the same meaning.',
  'Rules:',
  '- Same meaning. NEVER add facts, names, people, places, symptoms, body parts, numbers, quantities, times or reasons.',
  '- Only add grammar and politeness words (e.g. "I want to", "please give me", "I need").',
  '- At most 12 words. One sentence.',
  '- If the words are about pain, symptoms, medicine or the body: fix grammar only; do not change or add any medical word.',
  '- If you are unsure what it means, return the words unchanged.',
  'Return: "heardLanguage" = the repaired sentence in the language of the heard words (native script);',
  '"listenerLanguage" = the same sentence in the listener\'s language (native script); "english" = it in English.',
].join('\n');

export const REPAIR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['heardLanguage', 'listenerLanguage', 'english'],
  properties: { heardLanguage: { type: 'string' }, listenerLanguage: { type: 'string' }, english: { type: 'string' } },
} as const;

export type LlmRepair = { heardLanguage: string; listenerLanguage: string; english: string };
export type LlmRepairer = (input: { heard: string; heardLang: RepairLang; listenerLang: RepairLang }) => Promise<LlmRepair | null>;

/**
 * Check an LLM repair before it may be spoken. The heard-language sentence is validated word by word; the
 * listener-language and English versions must also be short and add no numbers (they can't be word-checked
 * against a different language). Returns the version to speak, or why it was refused.
 */
export function acceptLlmRepair(
  heard: string,
  heardLang: RepairLang,
  listenerLang: RepairLang,
  r: LlmRepair,
): { ok: true; sentence: string; english: string } | { ok: false; reason: string } {
  const own = validateRepair(heard, r.heardLanguage, heardLang);
  if (!own.ok) return own;
  if (heardLang === 'en') {
    const en = validateRepair(heard, r.english, 'en');
    if (!en.ok) return en;
  }
  const inDigits = new Set(heard.match(/\d+/g) ?? []);
  for (const v of [r.listenerLanguage, r.english]) {
    if (tokens(v).length > REPAIR.MAX_OUTPUT_WORDS) return { ok: false, reason: 'translation too long' };
    const d = (v.match(/\d+/g) ?? []).find((x) => !inDigits.has(x));
    if (d) return { ok: false, reason: `translation added number ${d}` };
  }
  const sentence = listenerLang === heardLang ? r.heardLanguage.trim() : r.listenerLanguage.trim();
  return { ok: true, sentence: cap(sentence), english: cap(r.english.trim()) };
}

// ---------------------------------------------------------------- triage summary polish (LLM, optional)

/**
 * Accept an LLM-polished caregiver summary only if it adds nothing: every word must come from the template
 * paragraph (same word or inflection) or be a grammar word; no new numbers; at most a few words longer.
 */
export function validatePolish(original: string, polished: string, lang: RepairLang): RepairCheck {
  const out = tokens(polished);
  const src = tokens(original);
  if (!out.length) return { ok: false, reason: 'empty' };
  if (out.length > src.length + 6) return { ok: false, reason: 'longer than the original' };
  const inDigits = new Set(original.match(/\d+/g) ?? []);
  const d = (polished.match(/\d+/g) ?? []).find((x) => !inDigits.has(x));
  if (d) return { ok: false, reason: `added number ${d}` };
  for (const w of out) {
    if (/^\d+$/.test(w)) continue; // numbers: checked above (no new digits)
    if (has(MEDICAL_GRAMMAR[lang], w) || has(FUNCTION_WORDS[lang], w)) continue;
    if (!src.some((x) => sameWord(x, w))) return { ok: false, reason: `added "${w}"` };
  }
  return { ok: true };
}
