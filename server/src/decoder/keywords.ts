import { toPhonetic } from './transliterate.js';

/** Words that mean "something is wrong" in Tamil / Hindi / English, in any script. */
const EMERGENCY_WORDS = [
  'vali',
  'வலி',
  'dard',
  'दर्द',
  'help',
  'udhavi',
  'உதவி',
  'madad',
  'मदद',
  'bachao',
  'बचाओ',
  'kaapathunga',
  'காப்பாத்துங்க',
  'fell',
  'vizhundhuten',
  'விழுந்துட்டேன்',
  'gir gaya',
  'गिर गया',
  'gir gayi',
  'गिर गई',
  'breathe',
  'moochu',
  'மூச்சு',
  'saans',
  'सांस',
  'साँस',
];

const KEYWORDS = [...new Set(EMERGENCY_WORDS.map((w) => toPhonetic(w).replace(/\s+/g, '')))];

/**
 * Emergency keyword in a phonetic transcript? A keyword must START a word, or start a run of up to 3 words joined
 * together (slurred speech merges or splits words: "valikutu", "va li kutu"). It never matches inside another word
 * ("tart" — दर्द — must not fire on "start"). Short keywords (≤3 letters, e.g. "fel") must be a whole word.
 */
export function emergencyKeyword(phonetic: string): string | undefined {
  const words = phonetic.split(' ').filter(Boolean);
  const runs = words.map((_, i) => words.slice(i, i + 3).join(''));
  const whole = new Set(words);
  return KEYWORDS.find((k) => (k.length >= 4 ? runs.some((r) => r.startsWith(k)) : whole.has(k)));
}
