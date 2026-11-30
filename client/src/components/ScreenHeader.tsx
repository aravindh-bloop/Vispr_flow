/** Consistent screen header: bilingual title, optional subtitle, and a large labelled way back. */
import type { ReactNode } from 'react';
import { t, type LabelKey, type Lang } from '../i18n';
import { useApp, type Screen } from '../state';
import { BigButton } from './BigButton';
import { LangMenu } from './LangMenu';

export function ScreenHeader({
  title,
  lang,
  subtitle,
  back = 'speak',
  children,
}: {
  title: LabelKey;
  lang: Lang;
  subtitle?: ReactNode;
  back?: Screen;
  children?: ReactNode;
}) {
  const { go } = useApp();
  const [native, english] = t(title, lang);
  const [backNative] = t('back', lang);
  return (
    <header className="@container mx-auto flex w-full max-w-3xl flex-col gap-3 px-5 pt-4">
      <div className="flex items-center gap-3">
        <h1 className="min-w-0 flex-1 leading-tight [overflow-wrap:break-word]">
          {native && (
            <span className="block font-display text-[clamp(28px,9cqi,40px)] leading-none" lang={lang}>
              {native}
            </span>
          )}
          <span
            className={
              native
                ? 'block text-[clamp(16px,5.5cqi,20px)] font-medium opacity-70'
                : 'block font-display text-[clamp(28px,9cqi,40px)] leading-none'
            }
          >
            {english}
          </span>
          {subtitle && <span className="block text-[20px] font-normal opacity-70">{subtitle}</span>}
        </h1>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <LangMenu />
          <BigButton
            variant="secondary"
            className="min-h-14 shrink-0 rounded-full px-5 py-2 text-[22px]"
            onClick={() => go(back)}
            aria-label={back === 'speak' ? 'Back to Speak' : 'Back'}
          >
            <span aria-hidden className="block text-[30px] leading-none">
              ←
            </span>
            <span className="block text-[18px] font-semibold">{backNative ?? 'Back'}</span>
          </BigButton>
        </div>
      </div>
      {children}
    </header>
  );
}
