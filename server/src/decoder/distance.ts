import { syllabify, type Syllable } from './syllables.js';

/** Edit costs tuned for dysarthria. */
export const COST = {
  DELETE_FINAL: 0.4, // dropped endings are very common
  DELETE_MIDDLE: 0.7,
  INSERT: 0.4, // repetitions, fillers ("uh"), extra words
  SAME_CONSONANT: 0.3,
  SAME_VOWEL: 0.5,
  CODA_ONLY: 0.15, // same onset+vowel, different final consonant (nu vs num)
  DIFFERENT: 1.0,
} as const;

export const SIM_WEIGHTS = { SYLLABLE: 0.7, JARO_WINKLER: 0.3 } as const;

function subCost(a: Syllable, b: Syllable): number {
  if (a.text === b.text) return 0;
  const sameC = a.onset === b.onset;
  const sameV = a.vowel === b.vowel;
  if (sameC && sameV) return COST.CODA_ONLY;
  if (sameC) return COST.SAME_CONSONANT;
  if (sameV) return COST.SAME_VOWEL;
  return COST.DIFFERENT;
}

/**
 * Weighted syllable edit distance from what was heard to the target phrase.
 * Target syllables still missing once every heard syllable is used count as "final" deletions.
 */
export function syllableDistance(heard: Syllable[], target: Syllable[]): number {
  const n = heard.length;
  const m = target.length;
  let prev = new Float64Array(m + 1);
  let cur = new Float64Array(m + 1);
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + (n === 0 ? COST.DELETE_FINAL : COST.DELETE_MIDDLE);
  for (let i = 1; i <= n; i++) {
    cur[0] = prev[0] + COST.INSERT;
    const del = i === n ? COST.DELETE_FINAL : COST.DELETE_MIDDLE;
    for (let j = 1; j <= m; j++) {
      cur[j] = Math.min(
        prev[j - 1] + subCost(heard[i - 1], target[j - 1]),
        prev[j] + COST.INSERT, // heard[i-1] is extra
        cur[j - 1] + del, // target[j-1] not heard
      );
    }
    [prev, cur] = [cur, prev];
  }
  return prev[m];
}

/** 1 − (syllable edit distance / longer length), in [0,1]. */
export function syllableSimilarity(heard: Syllable[], target: Syllable[]): number {
  const len = Math.max(heard.length, target.length);
  if (len === 0) return 0;
  return 1 - Math.min(1, syllableDistance(heard, target) / len);
}

/** Standard Jaro-Winkler (prefix scale 0.1, max prefix 4). */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length ? 1 : 0;
  if (!a.length || !b.length) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aHit = new Array<boolean>(a.length).fill(false);
  const bHit = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - window);
    const hi = Math.min(b.length - 1, i + window);
    for (let j = lo; j <= hi; j++) {
      if (!bHit[j] && a[i] === b[j]) {
        aHit[i] = bHit[j] = true;
        matches++;
        break;
      }
    }
  }
  if (!matches) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aHit[i]) continue;
    while (!bHit[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - transpositions / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** A pre-processed phonetic form, so the hot loop doesn't re-syllabify phrase texts. */
export type Form = { phonetic: string; compact: string; syllables: Syllable[] };

/** Pre-computes the compact and syllabified forms of a phonetic string. */
export function makeForm(phonetic: string): Form {
  return { phonetic, compact: phonetic.replace(/\s+/g, ''), syllables: syllabify(phonetic) };
}

/** Similarity in [0,1]: 0.7 × syllable similarity + 0.3 × character Jaro-Winkler. */
export function formSimilarity(heard: Form, target: Form): number {
  if (!heard.compact || !target.compact) return 0;
  return (
    SIM_WEIGHTS.SYLLABLE * syllableSimilarity(heard.syllables, target.syllables) +
    SIM_WEIGHTS.JARO_WINKLER * jaroWinkler(heard.compact, target.compact)
  );
}

/** Phonetic similarity of two phonetic strings in [0,1] (see formSimilarity). */
export function similarity(aPhonetic: string, bPhonetic: string): number {
  return formSimilarity(makeForm(aPhonetic), makeForm(bPhonetic));
}
