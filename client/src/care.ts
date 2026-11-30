/** Pain areas and the sentences spoken for them, plus the local calendar day used by the care log. */
import type { Lang } from './api';

export type PainArea = { id: string; icon: string; name: Record<Lang, string>; say: Record<Lang, string> };

export const PAIN_AREAS: PainArea[] = [
  {
    id: 'head',
    icon: '🤕',
    name: { en: 'Head', ta: 'தலை', hi: 'सिर' },
    say: { en: 'My head hurts', ta: 'தலை வலிக்குது', hi: 'सिर में दर्द है' },
  },
  {
    id: 'chest',
    icon: '💓',
    name: { en: 'Chest', ta: 'நெஞ்சு', hi: 'सीना' },
    say: { en: 'My chest hurts', ta: 'நெஞ்சு வலிக்குது', hi: 'सीने में दर्द है' },
  },
  {
    id: 'stomach',
    icon: '🤢',
    name: { en: 'Stomach', ta: 'வயிறு', hi: 'पेट' },
    say: { en: 'My stomach hurts', ta: 'வயிறு வலிக்குது', hi: 'पेट में दर्द है' },
  },
  {
    id: 'back',
    icon: '🧍',
    name: { en: 'Back', ta: 'முதுகு', hi: 'पीठ' },
    say: { en: 'My back hurts', ta: 'முதுகு வலிக்குது', hi: 'पीठ में दर्द है' },
  },
  {
    id: 'arm',
    icon: '💪',
    name: { en: 'Arm / hand', ta: 'கை', hi: 'हाथ' },
    say: { en: 'My arm hurts', ta: 'கை வலிக்குது', hi: 'हाथ में दर्द है' },
  },
  {
    id: 'leg',
    icon: '🦵',
    name: { en: 'Leg / foot', ta: 'கால்', hi: 'पैर' },
    say: { en: 'My leg hurts', ta: 'கால் வலிக்குது', hi: 'पैर में दर्द है' },
  },
  {
    id: 'throat',
    icon: '🗣️',
    name: { en: 'Throat', ta: 'தொண்டை', hi: 'गला' },
    say: { en: 'My throat hurts', ta: 'தொண்டை வலிக்குது', hi: 'गले में दर्द है' },
  },
  {
    id: 'tooth',
    icon: '🦷',
    name: { en: 'Tooth / mouth', ta: 'பல்', hi: 'दांत' },
    say: { en: 'My tooth hurts', ta: 'பல் வலிக்குது', hi: 'दांत में दर्द है' },
  },
  {
    id: 'general',
    icon: '😣',
    name: { en: 'All over', ta: 'உடம்பு முழுக்க', hi: 'पूरे शरीर में' },
    say: { en: 'I am in pain', ta: 'உடம்பு வலிக்குது', hi: 'पूरे शरीर में दर्द है' },
  },
];

export const PAIN_FACES = ['😀', '🙂', '🙂', '😐', '😐', '😟', '😟', '😣', '😣', '😭', '😭'];

/** The speaker's own calendar day, YYYY-MM-DD. */
export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Numbers 0–10 as words: TTS voices read digits unreliably inside Tamil/Hindi sentences. */
export const NUMBER_WORDS: Record<Lang, string[]> = {
  ta: ['பூஜ்ஜியம்', 'ஒன்று', 'இரண்டு', 'மூன்று', 'நான்கு', 'ஐந்து', 'ஆறு', 'ஏழு', 'எட்டு', 'ஒன்பது', 'பத்து'],
  hi: ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस'],
  en: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'],
};
