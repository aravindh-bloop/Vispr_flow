/** "How it decided" (Phase 2B §7): what was heard, how each card was scored, what the bandit knew. */
import type { ExplainCandidate, UnderstandResponse } from '../api';
import { t, type Lang } from '../i18n';

const pct = (x: number | null | undefined) => (x === null || x === undefined ? '—' : `${Math.round(x * 100)}%`);
const MATCH: Record<string, string> = {
  native: 'the phrase',
  'native-part': 'part of the phrase',
  meaning: 'the English meaning',
  'meaning-part': 'part of the English meaning',
  variant: 'a form you confirmed before',
};

export function ReasoningPanel({ res, lang, open }: { res: UnderstandResponse; lang: Lang; open: boolean }) {
  const [native, english] = t('howItDecided', lang);
  const fused = res.explain?.fused ?? null;
  return (
    <details open={open} className="w-full rounded-3xl border-2 border-paper/20 bg-panel p-4 text-[20px] [overflow-wrap:break-word]">
      <summary className="min-h-12 cursor-pointer py-2 text-[24px] font-bold">
        🔍 {native ? `${native} · ` : ''}
        {english}
      </summary>
      <div className="mt-2 flex flex-col gap-3">
        <p>
          Heard <b>“{res.heardText || '…'}”</b> ({res.sttEngine}) → sounds like{' '}
          <code className="rounded bg-ink px-1">{res.heardPhonetic || '—'}</code>
        </p>
        <p>
          Decision:{' '}
          <b>{res.route === 'speak' ? 'speak it (≥ 80%)' : res.route === 'pick' ? 'ask with 3 cards (50–80%)' : 'ask again (< 50%)'}</b> ·
          decoder: {res.decoderEngine === 'hybrid' ? 'AI + phonetic' : 'phonetic'}
          {res.emergency && ` · emergency (${res.emergencyReason})`}
          {res.bandit && ` · context ${res.bandit.contextKey}${res.bandit.explored ? ' · cards 2–3 explored' : ''}`}
        </p>
        {(res.explain?.phonetic ?? []).map((c: ExplainCandidate) => {
          const f = fused?.find((x) => x.phraseId === c.phraseId);
          return (
            <div key={c.phraseId} className="rounded-2xl bg-ink p-3">
              <p className="text-[22px] font-bold">
                {c.icon} {c.meaningEn} — {pct(f?.confidence ?? c.confidence)}
              </p>
              <p>
                Sound match {pct(c.similarity)} with {MATCH[c.match.kind] ?? c.match.kind}{' '}
                {c.match.kind.endsWith('-part') ? `(sounds like “${c.match.text}”)` : `“${c.match.text}”`} · above chance {pct(c.evidence)}
              </p>
              <p>
                Context ×{c.prior.multiplier.toFixed(2)}
                {c.prior.reasons.length ? ` (${c.prior.reasons.join('; ')})` : ''}
              </p>
              {c.posterior && (
                <p>
                  {c.posterior.pulls > 0
                    ? `Learned reliability ${pct(c.posterior.mean)} from ${c.posterior.pulls} answer${c.posterior.pulls === 1 ? '' : 's'} in this context`
                    : `Learned reliability ${pct(c.posterior.mean)} (nothing confirmed in this context yet${c.posterior.mean !== 0.5 ? '; from other contexts' : ''})`}
                </p>
              )}
              {f && (
                <p>
                  AI {pct(f.llmConfidence)} + phonetic {pct(f.phoneticConfidence)}
                  {f.medicalCapped ? ' · health topic: capped at 79% so you confirm' : ''}
                </p>
              )}
            </div>
          );
        })}
        {fused
          ?.filter((f) => f.freeText)
          .map((f, i) => (
            <div key={`free-${i}`} className="rounded-2xl bg-ink p-3">
              <p className="text-[22px] font-bold">
                💬 {f.textEn} — {pct(f.confidence)}
              </p>
              <p>
                New sentence from the AI decoder (not in the phrase bank): 85% of its {pct(f.llmConfidence)}
                {f.medicalCapped ? ' · health topic: capped at 79%' : ''}
              </p>
            </div>
          ))}
      </div>
    </details>
  );
}
