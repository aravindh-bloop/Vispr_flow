/**
 * Everyday intents for broken / telegraphic speech in English, Tamil (script or romanised) and Hindi, including
 * mixed Tamil + English ("thanni venum please", "sleep me", "TV podu"). One keyword is enough; the speaker hears
 * one complete, polite sentence in the listener's language. Intents that mirror a starter phrase reuse it, so
 * confirmations keep teaching the same phrase. Pure; unit-tested in tests/intents.test.ts.
 */
import type { RepairLang } from './repair.js';

export type Intent = {
  id: string;
  /** Keywords: exact word or word-start (Tamil/Hindi words carry suffixes; English "sleeping" → "sleep"). */
  keys: string[];
  say: Record<RepairLang, string>;
  /** Starter phrase with the same meaning (English meaning), reused when the speaker has it. */
  phrase?: string;
};

export const INTENTS: Intent[] = [
  {
    id: 'water',
    phrase: 'I want water',
    keys: ['water', 'thirsty', 'thanni', 'tanni', 'தண்ணி', 'தண்ணீர்', 'தாகம்', 'paani', 'pani', 'पानी', 'प्यास'],
    say: { en: 'I want water.', ta: 'தண்ணி வேணும்.', hi: 'मुझे पानी चाहिए।' },
  },
  {
    id: 'food',
    phrase: 'I want food',
    keys: ['food', 'eat', 'rice', 'saapadu', 'sapadu', 'saapaadu', 'சாப்பாடு', 'சாப்பிட', 'சோறு', 'khana', 'खाना', 'खाने'],
    say: { en: 'I want to eat.', ta: 'சாப்பாடு வேணும்.', hi: 'मुझे खाना चाहिए।' },
  },
  {
    id: 'hungry',
    phrase: 'I am hungry',
    keys: ['hungry', 'pasi', 'பசி', 'பசிக்குது', 'bhook', 'भूख'],
    say: { en: 'I am hungry.', ta: 'பசிக்குது.', hi: 'मुझे भूख लगी है।' },
  },
  {
    id: 'toilet',
    phrase: 'I need the toilet',
    keys: ['toilet', 'bathroom', 'pee', 'urine', 'washroom', 'பாத்ரூம்', 'டாய்லெட்', 'கழிவறை', 'bathroom', 'बाथरूम', 'शौचालय', 'टॉयलेट'],
    say: { en: 'I need to go to the toilet.', ta: 'பாத்ரூம் போகணும்.', hi: 'मुझे बाथरूम जाना है।' },
  },
  {
    id: 'medicine',
    phrase: 'I need my medicine',
    keys: ['medicine', 'tablet', 'pill', 'maathirai', 'mathirai', 'மாத்திரை', 'மருந்து', 'dawai', 'दवा', 'दवाई', 'गोली'],
    say: { en: 'I need my medicine.', ta: 'மாத்திரை வேணும்.', hi: 'मुझे मेरी दवाई चाहिए।' },
  },
  {
    id: 'sleep',
    phrase: 'I want to sleep',
    keys: ['sleep', 'sleepy', 'thookam', 'thoongu', 'தூக்கம்', 'தூங்க', 'தூங்கு', 'neend', 'नींद', 'सोना', 'सो'],
    say: { en: 'I want to sleep.', ta: 'தூங்கணும்.', hi: 'मुझे सोना है।' },
  },
  {
    id: 'tired',
    phrase: 'I am tired',
    keys: ['tired', 'weak', 'kalaippu', 'களைப்பு', 'களைப்பா', 'சோர்வு', 'thak', 'थक', 'थका', 'थकी'],
    say: { en: 'I am tired.', ta: 'களைப்பா இருக்கு.', hi: 'मैं थक गया हूँ।' },
  },
  {
    id: 'cold',
    phrase: 'I feel cold',
    keys: ['cold', 'kulir', 'குளிர்', 'குளிருது', 'thand', 'ठंड', 'ठंडी'],
    say: { en: 'I feel cold.', ta: 'குளிருது.', hi: 'मुझे ठंड लग रही है।' },
  },
  {
    id: 'blanket',
    keys: ['blanket', 'porvai', 'போர்வை', 'कंबल'],
    say: { en: 'Please give me a blanket.', ta: 'போர்வை கொடுங்க.', hi: 'कृपया कंबल दीजिए।' },
  },
  {
    id: 'hot',
    phrase: 'I feel hot',
    keys: ['hot', 'sweating', 'soodu', 'சூடு', 'வேர்க்குது', 'garmi', 'गर्मी'],
    say: { en: 'I feel hot.', ta: 'சூடா இருக்கு.', hi: 'मुझे गर्मी लग रही है।' },
  },
  {
    id: 'fan',
    phrase: 'Turn on the fan',
    keys: ['fan', 'ஃபேன்', 'பேன்', 'pankha', 'पंखा'],
    say: { en: 'Please turn on the fan.', ta: 'ஃபேன் போடுங்க.', hi: 'कृपया पंखा चला दीजिए।' },
  },
  {
    id: 'tv',
    phrase: 'Turn on the TV',
    keys: ['tv', 'television', 'டிவி', 'टीवी'],
    say: { en: 'Please turn on the TV.', ta: 'டிவி போடுங்க.', hi: 'कृपया टीवी चला दीजिए।' },
  },
  {
    id: 'light',
    keys: ['light', 'lights', 'லைட்', 'விளக்கு', 'बत्ती', 'लाइट'],
    say: { en: 'Please turn on the light.', ta: 'லைட் போடுங்க.', hi: 'कृपया लाइट जला दीजिए।' },
  },
  {
    id: 'family',
    phrase: 'Call my family',
    keys: ['family', 'call', 'phone', 'கூப்பிடு', 'கூப்பிடுங்க', 'போன்', 'kupidu', 'बुलाओ', 'फ़ोन', 'फोन'],
    say: { en: 'Please call my family.', ta: 'வீட்டுல எல்லாரையும் கூப்பிடுங்க.', hi: 'कृपया मेरे परिवार को बुलाइए।' },
  },
  {
    id: 'doctor',
    phrase: 'Call the doctor',
    keys: ['doctor', 'nurse', 'hospital', 'டாக்டர்', 'மருத்துவர்', 'ஆஸ்பத்திரி', 'डॉक्टर', 'अस्पताल'],
    say: { en: 'Please call the doctor.', ta: 'டாக்டரை கூப்பிடுங்க.', hi: 'कृपया डॉक्टर को बुलाइए।' },
  },
  {
    id: 'sit',
    phrase: 'I want to sit up',
    keys: ['sit', 'உட்கார', 'உட்காரு', 'बैठ', 'बैठना'],
    say: { en: 'I want to sit up.', ta: 'உட்காரணும்.', hi: 'मुझे बैठना है।' },
  },
  {
    id: 'lie',
    phrase: 'I want to lie down',
    keys: ['lie', 'bed', 'படு', 'படுக்க', 'लेट', 'लेटना'],
    say: { en: 'I want to lie down.', ta: 'படுக்கணும்.', hi: 'मुझे लेटना है।' },
  },
  {
    id: 'outside',
    phrase: 'I want to go outside',
    keys: ['outside', 'walk', 'veliya', 'வெளியே', 'வெளிய', 'நடக்க', 'बाहर', 'टहल'],
    say: { en: 'I want to go outside.', ta: 'வெளியே போகணும்.', hi: 'मुझे बाहर जाना है।' },
  },
  {
    id: 'home',
    keys: ['home', 'veedu', 'வீடு', 'வீட்டுக்கு', 'घर'],
    say: { en: 'I want to go home.', ta: 'வீட்டுக்கு போகணும்.', hi: 'मुझे घर जाना है।' },
  },
  {
    id: 'bath',
    keys: ['bath', 'shower', 'wash', 'kulikka', 'குளிக்க', 'குளி', 'नहाना', 'नहा'],
    say: { en: 'I want to take a bath.', ta: 'குளிக்கணும்.', hi: 'मुझे नहाना है।' },
  },
  {
    id: 'tea',
    keys: ['tea', 'coffee', 'milk', 'juice', 'kaapi', 'kapi', 'காபி', 'டீ', 'பால்', 'चाय', 'कॉफ़ी', 'कॉफी', 'दूध'],
    say: { en: 'I would like some tea or coffee, please.', ta: 'காபி அல்லது டீ வேணும்.', hi: 'मुझे चाय या कॉफ़ी चाहिए।' },
  },
  {
    id: 'thanks',
    phrase: 'Thank you',
    keys: ['thanks', 'thank', 'nandri', 'நன்றி', 'धन्यवाद', 'शुक्रिया'],
    say: { en: 'Thank you.', ta: 'நன்றி.', hi: 'धन्यवाद।' },
  },
];

/** Specific drink words override the generic tea/coffee sentence. */
const DRINK: Record<string, Record<RepairLang, string>> = {
  coffee: { en: 'I would like some coffee, please.', ta: 'காபி வேணும்.', hi: 'मुझे कॉफ़ी चाहिए।' },
  tea: { en: 'I would like some tea, please.', ta: 'டீ வேணும்.', hi: 'मुझे चाय चाहिए।' },
  milk: { en: 'I would like some milk, please.', ta: 'பால் வேணும்.', hi: 'मुझे दूध चाहिए।' },
  juice: { en: 'I would like some juice, please.', ta: 'ஜூஸ் வேணும்.', hi: 'मुझे जूस चाहिए।' },
};
const DRINK_WORDS: Record<string, keyof typeof DRINK> = {
  coffee: 'coffee',
  kaapi: 'coffee',
  kapi: 'coffee',
  காபி: 'coffee',
  कॉफ़ी: 'coffee',
  कॉफी: 'coffee',
  tea: 'tea',
  டீ: 'tea',
  चाय: 'tea',
  milk: 'milk',
  பால்: 'milk',
  दूध: 'milk',
  juice: 'juice',
};

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

/** Exact word, or word-start for longer keys: Tamil/Hindi suffixes (தண்ணியா), English inflections (sleeping).
 *  Short English keys (tea, eat, hot, sit) must be whole words, so "teacher" is not "tea". */
const NON_ASCII = /[\u0080-\uFFFF]/;
const hit = (w: string, k: string) => w === k || ((NON_ASCII.test(k) ? k.length >= 3 : k.length >= 4) && w.startsWith(k));

/** Short utterances only: a long sentence is the speaker's own words (said as heard, or AI-repaired). */
export const MAX_INTENT_WORDS = 6;

/**
 * Temperature + a drink or food ("water cold me", "hot coffee", "சூடு சாப்பாடு") is one request, not two needs:
 * "Please give me cold water." Hindi adjectives agree with the noun's gender.
 */
type Temp = 'cold' | 'hot';
type Item = 'water' | 'coffee' | 'tea' | 'milk' | 'juice' | 'food';
const TEMP_OF_INTENT: Record<string, Temp> = { cold: 'cold', hot: 'hot' };
const ITEM_WORDS: Record<RepairLang, Record<Item, string>> = {
  en: { water: 'water', coffee: 'coffee', tea: 'tea', milk: 'milk', juice: 'juice', food: 'food' },
  ta: { water: 'தண்ணி', coffee: 'காபி', tea: 'டீ', milk: 'பால்', juice: 'ஜூஸ்', food: 'சாப்பாடு' },
  hi: { water: 'पानी', coffee: 'कॉफ़ी', tea: 'चाय', milk: 'दूध', juice: 'जूस', food: 'खाना' },
};
const HI_FEMININE = new Set<Item>(['coffee', 'tea']);
const TEMP_WORDS: Record<Exclude<RepairLang, 'hi'>, Record<Temp, string>> = {
  en: { cold: 'cold', hot: 'hot' },
  ta: { cold: 'குளிர்ந்த', hot: 'சூடான' },
};

export function temperatureRequest(temp: Temp, item: Item, lang: RepairLang): string {
  const noun = ITEM_WORDS[lang][item];
  if (lang === 'hi') {
    const adj = temp === 'cold' ? (HI_FEMININE.has(item) ? 'ठंडी' : 'ठंडा') : 'गरम';
    return `कृपया मुझे ${adj} ${noun} दीजिए।`;
  }
  const adj = TEMP_WORDS[lang][temp];
  return lang === 'en' ? `Please give me ${adj} ${noun}.` : `தயவுசெய்து ${adj} ${noun} கொடுங்க.`;
}

/** The item for an intent: water, food, or the specific drink named (tea intent covers all drinks). */
function itemOf(intent: Intent, w: string[]): Item | undefined {
  if (intent.id === 'water') return 'water';
  if (intent.id === 'food' || intent.id === 'hungry') return 'food';
  if (intent.id === 'tea') return (w.map((x) => DRINK_WORDS[x]).find(Boolean) as Item | undefined) ?? 'tea';
  return undefined;
}

/** Two intents that are really one: a temperature word qualifying a drink or food. */
function temperatureCompound(found: Intent[], w: string[]): { intent: Intent; sentence: (lang: RepairLang) => string } | null {
  if (found.length !== 2) return null;
  const tempIntent = found.find((i) => TEMP_OF_INTENT[i.id]);
  const other = found.find((i) => i !== tempIntent);
  if (!tempIntent || !other) return null;
  const item = itemOf(other, w);
  if (!item) return null;
  const temp = TEMP_OF_INTENT[tempIntent.id];
  const intent: Intent = { id: `${temp}-${item}`, keys: [], say: { en: '', ta: '', hi: '' } };
  return { intent, sentence: (lang) => temperatureRequest(temp, item, lang) };
}

/** The one everyday intent in a short utterance, or null (none, or two different intents = ambiguous). */
export function matchIntent(heard: string): { intent: Intent; sentence: (lang: RepairLang) => string } | null {
  const w = words(heard);
  if (!w.length || w.length > MAX_INTENT_WORDS) return null;
  const found = INTENTS.filter((i) => w.some((x) => i.keys.some((k) => hit(x, k))));
  const compound = temperatureCompound(found, w);
  if (compound) return compound;
  // "family" keys include "call": prefer the more specific doctor intent when both match ("call doctor").
  const specific = found.length > 1 && found.some((i) => i.id === 'doctor') ? found.filter((i) => i.id !== 'family') : found;
  if (specific.length !== 1) return null;
  const intent = specific[0];
  const drink = intent.id === 'tea' ? w.map((x) => DRINK_WORDS[x]).find(Boolean) : undefined;
  return { intent, sentence: (lang) => (drink ? DRINK[drink][lang] : intent.say[lang]) };
}
