import type { Lang, Phrase } from '../api';
import { buzz } from '../haptics';
import { t } from '../i18n';
import { CandidateCard } from './CandidateCard';

export const TILE_COUNT = 12; // 2 × 6, the last one is always SOS

/** Most-used phrases first; ties keep the seed order (phrase id). */
export function pickTiles(phrases: Phrase[], n = TILE_COUNT - 1): Phrase[] {
  return [...phrases].sort((a, b) => b.useCount - a.useCount || a.id - b.id).slice(0, n);
}

function SosTile({ lang, onClick }: { lang: Lang; onClick: () => void }) {
  const [native, english] = t('sos', lang);
  return (
    <button
      type="button"
      onClick={() => {
        buzz(80);
        onClick();
      }}
      className="flex min-h-[120px] flex-col items-center justify-center gap-1 rounded-3xl border-4 border-paper bg-danger px-3 py-3 text-center text-ink active:scale-[0.99]"
    >
      <span aria-hidden className="text-[44px]">🆘</span>
      {native && <span className="text-[28px] font-extrabold leading-tight">{native}</span>}
      <span className="text-[28px] font-extrabold leading-tight">{english}</span>
    </button>
  );
}

/** 2 × 6 grid of big phrase tiles + fixed SOS. Works offline from the cached phrase bank. */
export function TilesGrid({ phrases, lang, uiLang, onPick, onSos }: { phrases: Phrase[]; lang: Lang; uiLang: Lang; onPick: (p: Phrase) => void; onSos: () => void }) {
  return (
    <div className="grid w-full grid-cols-2 gap-3">
      {pickTiles(phrases).map((p) => (
        <div key={p.id} className="[&>button]:min-h-[120px]">
          <CandidateCard item={p} lang={lang} compact onClick={() => onPick(p)} />
        </div>
      ))}
      <SosTile lang={uiLang} onClick={onSos} />
    </div>
  );
}
