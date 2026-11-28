/** UI labels. Every label is shown in the speaker's language plus English. */
export type Lang = 'en' | 'ta' | 'hi';

const labels = {
  speak: { en: 'Speak', ta: 'பேசுங்கள்', hi: 'बोलिए' },
  tapToSpeak: { en: 'Tap and speak', ta: 'தட்டி பேசுங்கள்', hi: 'दबाकर बोलिए' },
  listening: { en: 'Listening…', ta: 'கேட்கிறேன்…', hi: 'सुन रहा हूँ…' },
  stillListening: { en: 'Still listening… take your time', ta: 'இன்னும் கேட்கிறேன்… நிதானமாக', hi: 'अभी भी सुन रहा हूँ… आराम से' },
  waitingForVoice: { en: 'Waiting for your voice…', ta: 'உங்கள் குரலுக்காக காத்திருக்கிறேன்…', hi: 'आपकी आवाज़ का इंतज़ार…' },
  tooNoisy: { en: 'Too noisy. Hold the phone closer. Tap when done.', ta: 'சத்தம் அதிகம். போனை அருகில் வையுங்கள். முடிந்ததும் தட்டுங்கள்.', hi: 'बहुत शोर है। फ़ोन पास रखें। बोलकर दबाएँ।' },
  understanding: { en: 'Understanding…', ta: 'புரிந்துகொள்கிறேன்…', hi: 'समझ रहा हूँ…' },
  stop: { en: 'Done', ta: 'முடிந்தது', hi: 'हो गया' },
} satisfies Record<string, Record<Lang, string>>;

export type LabelKey = keyof typeof labels;

/** Returns [native, english]; native is null when the speaker's language is English. */
export function t(key: LabelKey, lang: Lang): [string | null, string] {
  const l = labels[key];
  return [lang === 'en' ? null : l[lang], l.en];
}
