/** UI labels. Every label is shown in the speaker's language plus English. */
export type Lang = 'en' | 'ta' | 'hi';

const labels = {
  speak: { en: 'Speak', ta: 'பேசுங்கள்', hi: 'बोलिए' },
  tapToSpeak: { en: 'Tap and speak', ta: 'தட்டி பேசுங்கள்', hi: 'दबाकर बोलिए' },
} satisfies Record<string, Record<Lang, string>>;

export type LabelKey = keyof typeof labels;

/** Returns [native, english]; native is null when the speaker's language is English. */
export function t(key: LabelKey, lang: Lang): [string | null, string] {
  const l = labels[key];
  return [lang === 'en' ? null : l[lang], l.en];
}
