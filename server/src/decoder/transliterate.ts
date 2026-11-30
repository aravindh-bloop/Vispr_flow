/**
 * Tamil + Devanagari → one shared, deliberately lossy phonetic Latin form.
 * Lossy on purpose: dysarthric speech blurs exactly the contrasts we merge
 * (voicing, aspiration, retroflex vs dental, vowel length), so two renderings
 * of the same intended word should land on the same string.
 */

type Table = Record<string, string>;

// ---------- Tamil (U+0B80–U+0BFF) ----------
const TA_VOWELS: Table = {
  அ: 'a',
  ஆ: 'aa',
  இ: 'i',
  ஈ: 'ii',
  உ: 'u',
  ஊ: 'uu',
  // Long ē/ō map to plain e/o: Latin "ee"/"oo" usually means ī/ū, so keeping them distinct avoids e→i drift.
  எ: 'e',
  ஏ: 'e',
  ஐ: 'ai',
  ஒ: 'o',
  ஓ: 'o',
  ஔ: 'au',
};
const TA_SIGNS: Table = {
  'ா': 'aa',
  'ி': 'i',
  'ீ': 'ii',
  'ு': 'u',
  'ூ': 'uu',
  'ெ': 'e',
  'ே': 'e',
  'ை': 'ai',
  'ொ': 'o',
  'ோ': 'o',
  'ௌ': 'au',
  'ௗ': 'au',
};
const TA_CONS: Table = {
  க: 'k',
  ங: 'ng',
  ச: 's',
  ஞ: 'ny',
  ட: 't',
  ண: 'n',
  த: 'th',
  ந: 'n',
  ப: 'p',
  ம: 'm',
  ய: 'y',
  ர: 'r',
  ல: 'l',
  வ: 'v',
  ழ: 'zh',
  ள: 'l',
  ற: 'r',
  ன: 'n',
  ஜ: 'j',
  ஷ: 'sh',
  ஸ: 's',
  ஹ: 'h',
  ஶ: 'sh',
};
const TA_PULLI = '்';
const TA_AYTHAM = 'ஃ'; // ஃப = f (as in ஃபேன் "fan"); otherwise a soft h

// ---------- Devanagari (U+0900–U+097F) ----------
const HI_VOWELS: Table = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ii',
  उ: 'u',
  ऊ: 'uu',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  ऑ: 'o',
  ऍ: 'e',
};
const HI_SIGNS: Table = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ii',
  'ु': 'u',
  'ू': 'uu',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e',
};
const HI_CONS: Table = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  ळ: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  // precomposed nukta letters
  क़: 'q',
  ख़: 'kh',
  ग़: 'g',
  ज़: 'z',
  ड़: 'r',
  ढ़: 'rh',
  फ़: 'f',
  य़: 'y',
};
const HI_VIRAMA = '्';
const HI_NUKTA = '़';
const HI_NUKTA_MAP: Table = { k: 'q', j: 'z', ph: 'f', d: 'r', dh: 'rh' };
const HI_EXTRA: Table = { 'ं': 'n', 'ँ': 'n', 'ः': 'h', '।': ' ', '॥': ' ' };

type ScriptName = 'ta' | 'hi';

/** Abugida → Latin with inherent-vowel handling (and Hindi word-final schwa deletion). */
export function transliterate(text: string): string {
  const chars = [...text.normalize('NFC')];
  let out = '';
  let pending: string | null = null; // consonant still waiting for its vowel
  let pendingScript: ScriptName = 'ta';

  const flush = (wordEnd: boolean) => {
    if (pending === null) return;
    // Hindi drops the inherent 'a' at word end (पानी→paanii, दर्द→dard); Tamil words end in pulli or a vowel sign anyway.
    out += pending + (wordEnd && pendingScript === 'hi' ? '' : 'a');
    pending = null;
  };

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === TA_AYTHAM) {
      flush(false);
      if (chars[i + 1] === 'ப') {
        pending = 'f';
        pendingScript = 'ta';
        i++;
      } else out += 'h';
    } else if (TA_CONS[ch] ?? HI_CONS[ch]) {
      flush(false);
      pending = TA_CONS[ch] ?? HI_CONS[ch];
      pendingScript = TA_CONS[ch] ? 'ta' : 'hi';
    } else if (TA_SIGNS[ch] ?? HI_SIGNS[ch]) {
      out += (pending ?? '') + (TA_SIGNS[ch] ?? HI_SIGNS[ch]);
      pending = null;
    } else if (ch === TA_PULLI || ch === HI_VIRAMA) {
      if (pending !== null) out += pending;
      pending = null;
    } else if (ch === HI_NUKTA) {
      if (pending !== null) pending = HI_NUKTA_MAP[pending] ?? pending;
    } else if (TA_VOWELS[ch] ?? HI_VOWELS[ch]) {
      flush(false);
      out += TA_VOWELS[ch] ?? HI_VOWELS[ch];
    } else if (HI_EXTRA[ch]) {
      flush(false);
      out += HI_EXTRA[ch];
    } else {
      flush(!/[\p{L}\p{M}]/u.test(ch));
      out += ch;
    }
  }
  flush(true);
  return out;
}

/** Ordered rewrite rules; order matters (digraphs before single letters). */
const RULES: [RegExp, string][] = [
  [/zh/g, 'l'],
  [/sh/g, 's'],
  [/ch/g, 's'],
  [/ph/g, 'f'],
  [/th/g, 't'],
  [/dh/g, 't'],
  [/kh/g, 'k'],
  [/gh/g, 'k'],
  [/bh/g, 'p'],
  [/jh/g, 'j'],
  [/rh/g, 'r'],
  [/([bcdfgjklmnpqrstvwxyz])h/g, '$1'], // drop aspiration after any consonant
  // Voicing and place contrasts dysarthria blurs; Tamil script doesn't mark voicing at all.
  [/d/g, 't'],
  [/g/g, 'k'],
  [/b/g, 'p'],
  [/w/g, 'v'],
  [/q/g, 'k'],
  [/c/g, 'k'],
  [/x/g, 'ks'],
  [/z/g, 's'],
  [/ee/g, 'i'],
  [/oo/g, 'u'],
  [/([a-z])\1+/g, '$1'], // nn→n, tt→t, aa→a, ii→i, uu→u
];

/** Lowercase Latin → normalised phonetic form. Non-letters become word breaks. */
export function normalizeLatin(text: string): string {
  let s = text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  s = s.replace(/[^a-z]+/g, ' ');
  for (const [re, rep] of RULES) s = s.replace(re, rep);
  return s.replace(/\s+/g, ' ').trim();
}

/** Any of Tamil / Devanagari / Latin (or a mix) → shared phonetic Latin. */
export function toPhonetic(text: string): string {
  return normalizeLatin(transliterate(text));
}
