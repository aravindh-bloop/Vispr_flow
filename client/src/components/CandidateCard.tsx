import type { Candidate, Lang, Phrase } from '../api';
import { buzz } from '../haptics';

type Props = {
  item: (Pick<Candidate, 'icon' | 'texts' | 'meaningEn' | 'isEmergency'> & Partial<Pick<Candidate, 'freeText'>>) | Phrase;
  lang: Lang;
  highlighted?: boolean;
  onClick: () => void;
  confidence?: number;
  compact?: boolean;
};

export function phraseText(item: Pick<Phrase, 'texts' | 'meaningEn'>, lang: Lang): string {
  return item.texts[lang] ?? item.meaningEn;
}

/** Big tappable phrase card: icon + text in the reply language + English. */
export function CandidateCard({ item, lang, highlighted, onClick, confidence, compact }: Props) {
  const main = phraseText(item, lang);
  return (
    <button
      type="button"
      onClick={() => {
        buzz();
        onClick();
      }}
      className={`@container flex w-full min-w-0 rounded-[2rem] border transition-all active:scale-[0.99] ${
        compact ? 'min-h-20 flex-col items-center gap-1 px-3 py-3 text-center' : 'min-h-28 items-center gap-4 px-6 py-4 text-left'
      } ${highlighted ? 'border-transparent bg-saffron text-on-bright shadow-[0_12px_36px_-12px_rgba(255,130,40,0.6)]' : item.isEmergency ? 'border-danger/70 bg-panel' : 'glass'}`}
    >
      <span aria-hidden className={compact ? 'text-[40px]' : 'text-[56px]'}>
        {item.icon ?? '💬'}
      </span>
      {/* min-w-0 + anywhere-wrap: long Tamil words must wrap inside the card, never widen the page */}
      <span className="min-w-0 flex-1 [overflow-wrap:break-word]">
        <span
          className={`block font-bold ${compact ? 'text-[min(28px,15cqi)]' : 'text-[min(34px,11cqi)]'} leading-tight`}
          lang={main === item.meaningEn ? 'en' : lang}
        >
          {main}
        </span>
        {main !== item.meaningEn && (
          <span className={`block opacity-80 ${compact ? 'text-[min(22px,14cqi)]' : 'text-[24px]'}`}>{item.meaningEn}</span>
        )}
        {'freeText' in item && item.freeText && <span className="block text-[20px] opacity-70">✨ AI suggestion — new sentence</span>}
      </span>
      {confidence !== undefined && <span className="text-[20px] opacity-70">{Math.round(confidence * 100)}%</span>}
    </button>
  );
}
