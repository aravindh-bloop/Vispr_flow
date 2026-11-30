/**
 * Keyless rule-based parser for the caregiver's spoken setup, e.g.
 * "His name is Murugan, wife Lakshmi, son Karthik, speaks Tamil and English, lunch at 1, BP tablet at 8."
 * Handles English plus common Tamil/Hindi words. Whatever it misses, the caregiver fixes on the cards.
 */
import type { RoutineItem } from './decoder/types.js';

export type FamilyMember = { name: string; relation: string };
export type ProfileDraft = {
  name: string | null;
  family: FamilyMember[];
  languages: string[];
  routine: RoutineItem[];
};

const RELATIONS: Record<string, string> = {
  wife: 'wife',
  husband: 'husband',
  son: 'son',
  daughter: 'daughter',
  mother: 'mother',
  mom: 'mother',
  amma: 'mother',
  father: 'father',
  dad: 'father',
  appa: 'father',
  brother: 'brother',
  sister: 'sister',
  grandson: 'grandson',
  granddaughter: 'granddaughter',
  nurse: 'nurse',
  caregiver: 'caregiver',
  friend: 'friend',
  'daughter-in-law': 'daughter-in-law',
  'son-in-law': 'son-in-law',
  // Tamil
  மனைவி: 'wife',
  கணவர்: 'husband',
  மகன்: 'son',
  மகள்: 'daughter',
  அம்மா: 'mother',
  அப்பா: 'father',
  அண்ணன்: 'brother',
  தம்பி: 'brother',
  அக்கா: 'sister',
  தங்கை: 'sister',
  பேரன்: 'grandson',
  பேத்தி: 'granddaughter',
  // Hindi
  पत्नी: 'wife',
  पति: 'husband',
  बेटा: 'son',
  बेटी: 'daughter',
  माँ: 'mother',
  पिता: 'father',
  भाई: 'brother',
  बहन: 'sister',
};

const LANGUAGES: [RegExp, string][] = [
  [/\btamil\b|தமிழ்|तमिल/i, 'ta'],
  [/\bhindi\b|ஹிந்தி|இந்தி|हिंदी|हिन्दी/i, 'hi'],
  [/\benglish\b|ஆங்கிலம்|इंग्लिश|अंग्रेज़ी|अंग्रेजी/i, 'en'],
  [/\btelugu\b|தெலுங்கு|तेलुगु/i, 'te'],
  [/\bkannada\b|கன்னடம்|कन्नड़/i, 'kn'],
  [/\bmalayalam\b|மலையாளம்|मलयालम/i, 'ml'],
];

const MEALS: [RegExp, string][] = [
  [/\bbreakfast\b|காலை உணவு|टिफिन|नाश्ता/i, 'Breakfast'],
  [/\blunch\b|மதிய உணவு|மதியம்|दोपहर का खाना/i, 'Lunch'],
  [/\bdinner\b|\bsupper\b|இரவு உணவு|रात का खाना/i, 'Dinner'],
  [/\btea\b|\bcoffee\b|டீ|காபி|चाय/i, 'Tea'],
];

const NAME_STOP = new Set(['is', 'and', 'he', 'she', 'his', 'her', 'the', 'a', 'my', 'our', 'speaks', 'at', 'with']);
const WORD = String.raw`[\p{L}\p{M}]+`;
const TIME = String.raw`(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?|o'?clock|மணி|बजे)?`;

function titleCase(w: string): string {
  return /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w;
}

function hhmm(h: number, m: number): string {
  return `${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Hour → 24 h, using am/pm when given, else what's plausible for that meal ("lunch at 1" → 13:00). */
/** "lunch at 1" means 13:00: without am/pm, afternoon/evening meals are read as pm. */
function guessPm(h: number, kind: string): number {
  if (kind === 'Lunch' && h >= 1 && h <= 4) return h + 12;
  if ((kind === 'Dinner' || kind === 'Tea') && h >= 1 && h <= 11) return h + 12;
  return h;
}

/** Hour with an am/pm suffix (or a guess from the meal when there is none) → 24-hour hour. */
function to24h(h: number, suffix: string, kind: string): number {
  if (suffix === 'pm') return h < 12 ? h + 12 : h;
  if (suffix === 'am') return h === 12 ? 0 : h;
  if (!suffix.startsWith('a') && !suffix.startsWith('p') && h <= 12) return guessPm(h, kind);
  return h;
}

function toTime(hStr: string, mStr: string | undefined, suffix: string | undefined, kind: string): string | null {
  const h = Number(hStr);
  const m = mStr ? Number(mStr) : 0;
  if (h > 23 || m > 59) return null;
  return hhmm(to24h(h, (suffix ?? '').toLowerCase().replace(/\./g, ''), kind), m);
}

export function parseProfileSpeech(text: string): ProfileDraft {
  const t = text.replace(/\s+/g, ' ').trim();
  const draft: ProfileDraft = { name: null, family: [], languages: [], routine: [] };

  // Name
  const nameRe = new RegExp(String.raw`(?:name is|named|called|this is|பெயர்|नाम)\s+(${WORD})`, 'iu');
  const nm = nameRe.exec(t) ?? new RegExp(String.raw`(${WORD})\s+(?:என்பது பெயர்|नाम है)`, 'iu').exec(t);
  if (nm && !NAME_STOP.has(nm[1].toLowerCase())) draft.name = titleCase(nm[1]);

  // Family: "wife Lakshmi", "son is Karthik", "மகன் கார்த்திக்"
  const rels = Object.keys(RELATIONS)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const famRe = new RegExp(String.raw`(?:^|[^\p{L}])(${rels})(?:'s name)?\s+(?:is\s+|named\s+)?(${WORD})`, 'giu');
  for (const m of t.matchAll(famRe)) {
    const name = m[2];
    if (NAME_STOP.has(name.toLowerCase())) continue;
    const relation = RELATIONS[m[1].toLowerCase()] ?? RELATIONS[m[1]];
    if (!draft.family.some((f) => f.name.toLowerCase() === name.toLowerCase())) draft.family.push({ name: titleCase(name), relation });
  }

  // Languages, in the order mentioned
  draft.languages = LANGUAGES.map(([re, code]) => ({ code, at: t.search(re) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((x) => x.code);

  // Meals: "lunch at 1", "dinner around 8 pm", "1 மணி மதிய உணவு" (meal word before the time)
  for (const [re, label] of MEALS) {
    const m = new RegExp(String.raw`(?:${re.source})[^\d,;.]{0,15}?${TIME}`, 'iu').exec(t);
    const time = m && toTime(m[1], m[2], m[3], label);
    if (time) draft.routine.push({ type: 'meal', label, time });
  }

  // Medicine: "BP tablet at 8", "insulin at 9 pm", "sugar medicine 8 am", "மாத்திரை 8 மணி"
  const medRe = new RegExp(
    String.raw`((?:${WORD}\s+){0,2}?(?:tablets?|medicines?|pills?|insulin|meds|மாத்திரை|மருந்து|दवाई|दवा|गोली))[^\d,;]{0,12}?${TIME}`,
    'giu',
  );
  for (const m of t.matchAll(medRe)) {
    const name = m[1].replace(/^(?:and|his|her|the|takes?|a)\s+/i, '').trim();
    const time = toTime(m[2], m[3], m[4], 'Medicine');
    if (time) draft.routine.push({ type: 'medicine', name: name.length > 1 ? name : 'Medicine', time });
  }
  return draft;
}

/** Text the app reads back for confirmation. */
export function describeDraft(d: ProfileDraft): string {
  const lang: Record<string, string> = { ta: 'Tamil', hi: 'Hindi', en: 'English', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam' };
  const fmt = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
  };
  const parts = [
    d.name ?? 'Name not heard',
    d.family.length ? `Family: ${d.family.map((f) => f.name).join(', ')}` : '',
    d.languages.length ? d.languages.map((l) => lang[l] ?? l).join(' and ') : '',
    d.routine.map((r) => `${r.type === 'meal' ? r.label : r.name} ${fmt(r.time)}`).join(', '),
  ].filter(Boolean);
  return `${parts.join('. ')}. Is this right?`;
}
