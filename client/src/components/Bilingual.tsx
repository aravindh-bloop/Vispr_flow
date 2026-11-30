import { t, type LabelKey, type Lang } from '../i18n';

/** A label in the speaker's language with English underneath (English only when the speaker's language is English). */
export function Bilingual({
  k,
  lang,
  className = '',
  vars,
}: {
  k: LabelKey;
  lang: Lang;
  className?: string;
  vars?: Record<string, string | number>;
}) {
  const [native, english] = t(k, lang, vars);
  return (
    <span className={className}>
      {native && (
        <span className="block" lang={lang}>
          {native}
        </span>
      )}
      <span className={native ? 'block text-[0.75em] opacity-80' : 'block'} lang="en">
        {english}
      </span>
    </span>
  );
}
