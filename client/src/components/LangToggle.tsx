import type { Lang } from '../api';
import { buzz } from '../haptics';
import { LANG_NAMES } from '../i18n';

const ORDER: Lang[] = ['ta', 'en', 'hi'];

/** Reply-language toggle: தமிழ் | English | हिंदी */
export function LangToggle({ value, onChange }: { value: Lang; onChange: (l: Lang) => void }) {
  return (
    <div role="radiogroup" aria-label="Reply language" className="flex w-full overflow-hidden rounded-3xl border-2 border-paper/40">
      {ORDER.map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={value === l}
          onClick={() => {
            buzz();
            onChange(l);
          }}
          className={`min-h-20 flex-1 text-[28px] font-bold ${value === l ? 'bg-paper text-ink' : 'bg-panel text-paper'}`}
        >
          {LANG_NAMES[l]}
        </button>
      ))}
    </div>
  );
}
