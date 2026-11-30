/**
 * Split a phonetic string into syllables (onset + vowel + coda).
 * Word breaks are ignored by default because slurred speech splits words anywhere ("tha nni venu").
 *   VCV  → V|CV      (ta|ni)
 *   VCCV → VC|CV     (tan|ri)
 *   trailing consonants become the last syllable's coda (ve|num)
 */
export type Syllable = { onset: string; vowel: string; coda: string; text: string };

const VOWEL_RUN = /^[aeiou]+$/;

/** Splits a phonetic string into syllables (onset + vowel run + coda); spaces are ignored. */
export function syllabify(phonetic: string): Syllable[] {
  const s = phonetic.replace(/\s+/g, '');
  const groups = s.match(/[aeiou]+|[^aeiou]+/g) ?? [];
  const out: Omit<Syllable, 'text'>[] = [];
  let onset = '';
  groups.forEach((g, i) => {
    if (VOWEL_RUN.test(g)) {
      out.push({ onset, vowel: g, coda: '' });
      onset = '';
      return;
    }
    const last = out[out.length - 1];
    if (!last) onset = g;
    else if (i === groups.length - 1) last.coda += g;
    else if (g.length === 1) onset = g;
    else {
      last.coda += g[0];
      onset = g.slice(1);
    }
  });
  if (onset) out.push({ onset, vowel: '', coda: '' }); // consonant-only input like "prks"
  return out.map((x) => ({ ...x, text: x.onset + x.vowel + x.coda }));
}

/** Syllables joined with "|" ("tha|nni"), for logs and the reasoning panel. */
export function syllableString(phonetic: string): string {
  return syllabify(phonetic)
    .map((s) => s.text)
    .join('|');
}
