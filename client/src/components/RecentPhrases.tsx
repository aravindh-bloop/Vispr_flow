/** "Recently said": the speaker's last few phrases on this device, one tap to say again. */
import type { Lang, PhraseTexts } from '../api';
import { buzz } from '../haptics';
import { t } from '../i18n';

export type RecentItem = { phraseId: number | null; meaningEn: string; icon: string | null; texts: PhraseTexts };
const MAX = 4;
const key = (profileId: number) => `vf.recent.${profileId}`;

export function loadRecent(profileId: number): RecentItem[] {
  try {
    return (JSON.parse(localStorage.getItem(key(profileId)) ?? '[]') as RecentItem[]).slice(0, MAX);
  } catch {
    return [];
  }
}

export function pushRecent(profileId: number, item: RecentItem): RecentItem[] {
  const next = [item, ...loadRecent(profileId).filter((r) => r.meaningEn !== item.meaningEn)].slice(0, MAX);
  localStorage.setItem(key(profileId), JSON.stringify(next));
  return next;
}

export function RecentPhrases({
  items,
  lang,
  uiLang,
  onSay,
}: {
  items: RecentItem[];
  lang: Lang;
  uiLang: Lang;
  onSay: (r: RecentItem) => void;
}) {
  if (!items.length) return null;
  const [native, english] = t('recentlySaid', uiLang);
  return (
    <section aria-label={english} className="w-full">
      <h2 className="mb-2 text-[22px] font-semibold opacity-80">
        {native ? `${native} · ` : ''}
        {english}
      </h2>
      <div className="grid grid-cols-2 gap-2">
        {items.map((r) => {
          const text = r.texts[lang] ?? r.meaningEn;
          return (
            <button
              key={r.meaningEn}
              type="button"
              onClick={() => {
                buzz();
                onSay(r);
              }}
              className="@container flex min-h-20 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl text-center border-2 border-paper/15 bg-panel px-3 py-2 text-left active:scale-[0.98]"
            >
              <span aria-hidden className="text-[30px] leading-none">
                {r.icon ?? '💬'}
              </span>
              <span
                className="max-w-full text-[min(24px,14cqi)] font-bold leading-tight [overflow-wrap:break-word]"
                lang={text === r.meaningEn ? 'en' : lang}
              >
                {text}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
