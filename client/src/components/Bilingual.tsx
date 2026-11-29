import { t, type LabelKey, type Lang } from '../i18n';

/** A label in the speaker's language with English underneath (English only when the speaker's language is English). */
export function Bilingual({ k, lang, className = '' }: { k: LabelKey; lang: Lang; className?: string }) {
  const [native, english] = t(k, lang);
  return (
    <span className={className}>
      {native && <span className="block">{native}</span>}
      <span className={native ? 'block text-[0.75em] opacity-80' : 'block'}>{english}</span>
    </span>
  );
}
