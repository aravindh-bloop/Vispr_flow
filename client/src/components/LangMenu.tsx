/**
 * Small language selector (top-right). The app switches language by itself from what it hears; choosing here is a
 * manual override that pauses auto-switching for 10 minutes. 4th mode: Tamil + English.
 */
import { useEffect, useState } from 'react';
import { MODE_NAMES, t } from '../i18n';
import type { UiMode } from '../language';
import { useApp } from '../state';

const MODES: UiMode[] = ['ta', 'en', 'hi', 'tg'];

export function LangMenu() {
  const { uiMode, setUiMode, langPausedUntil, uiLang, settings } = useApp();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const auto = now >= langPausedUntil;
  const [autoNative, autoEn] = t('langAuto', uiLang);
  return (
    <label className="flex shrink-0 flex-col items-end gap-0.5">
      <span className="sr-only">Language</span>
      <select
        aria-label="Language"
        value={uiMode}
        onChange={(e) => setUiMode(e.target.value as UiMode)}
        className="min-h-12 max-w-[8.5rem] rounded-xl border-2 border-paper/30 bg-panel px-1 text-[16px] font-bold text-paper"
      >
        {MODES.map((m) => (
          <option key={m} value={m}>
            {MODE_NAMES[m]}
          </option>
        ))}
      </select>
      {settings.autoLanguage && (
        <span className="text-[14px] opacity-70" aria-live="polite">
          {auto ? `🌐 ${autoNative ?? autoEn}` : `✋ ${Math.ceil((langPausedUntil - now) / 60_000)} min`}
        </span>
      )}
    </label>
  );
}
