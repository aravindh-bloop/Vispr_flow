import { toPhonetic } from './transliterate.js';

/** Words that mean "something is wrong" in Tamil / Hindi / English, in any script. */
const EMERGENCY_WORDS = [
  'vali', 'வலி', 'dard', 'दर्द',
  'help', 'udhavi', 'உதவி', 'madad', 'मदद', 'bachao', 'बचाओ', 'kaapathunga', 'காப்பாத்துங்க',
  'fell', 'vizhundhuten', 'விழுந்துட்டேன்', 'gir gaya', 'गिर गया', 'gir gayi', 'गिर गई',
  'breathe', 'moochu', 'மூச்சு', 'saans', 'सांस', 'साँस',
];

const KEYWORDS = [...new Set(EMERGENCY_WORDS.map((w) => toPhonetic(w).replace(/\s+/g, '')))];

/**
 * Emergency keyword in a phonetic transcript? Long keywords match anywhere (slurred speech merges words:
 * "valikutu" contains "vali"); short ones (≤3 letters, e.g. "fel") must be a whole word to avoid false alarms.
 */
export function emergencyKeyword(phonetic: string): string | undefined {
  const compact = phonetic.replace(/\s+/g, '');
  const words = new Set(phonetic.split(' '));
  return KEYWORDS.find((k) => (k.length >= 4 ? compact.includes(k) : words.has(k)));
}
