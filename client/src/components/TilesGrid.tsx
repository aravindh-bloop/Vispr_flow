import type { Lang, Phrase } from '../api';
import { CandidateCard } from './CandidateCard';

/** Core needs first; then the speaker's most used phrases. */
const CORE = ['I want water', 'I want food', 'I need the toilet', 'I am in pain', 'I need my medicine', 'Yes', 'No', 'I need help', 'I am tired', 'I want to sleep', 'Call my family', 'Thank you'];

export function pickTiles(phrases: Phrase[], n = 12): Phrase[] {
  const core = CORE.map((m) => phrases.find((p) => p.meaningEn === m)).filter((p): p is Phrase => Boolean(p));
  const rest = phrases.filter((p) => !core.includes(p)).sort((a, b) => b.useCount - a.useCount);
  return [...core, ...rest].slice(0, n);
}

/** 2 × 6 grid of big phrase tiles. Works offline from the cached phrase list. */
export function TilesGrid({ phrases, lang, onPick }: { phrases: Phrase[]; lang: Lang; onPick: (p: Phrase) => void }) {
  return (
    <div className="grid w-full grid-cols-2 gap-3">
      {pickTiles(phrases).map((p) => (
        <CandidateCard key={p.id} item={p} lang={lang} compact onClick={() => onPick(p)} />
      ))}
    </div>
  );
}
