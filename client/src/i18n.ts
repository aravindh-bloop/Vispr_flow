/** UI labels. Every label is shown in the speaker's language plus English. */
export type Lang = 'en' | 'ta' | 'hi';

const labels = {
  speak: { en: 'Speak', ta: 'பேசுங்கள்', hi: 'बोलिए' },
  tapToSpeak: { en: 'Tap and speak', ta: 'தட்டி பேசுங்கள்', hi: 'दबाकर बोलिए' },
  listening: { en: 'Listening…', ta: 'கேட்கிறேன்…', hi: 'सुन रहा हूँ…' },
  stillListening: { en: 'Still listening… take your time', ta: 'இன்னும் கேட்கிறேன்… நிதானமாக', hi: 'अभी भी सुन रहा हूँ… आराम से' },
  waitingForVoice: { en: 'Waiting for your voice…', ta: 'உங்கள் குரலுக்காக காத்திருக்கிறேன்…', hi: 'आपकी आवाज़ का इंतज़ार…' },
  tooNoisy: { en: 'Too noisy. Hold the phone closer.', ta: 'சத்தம் அதிகம். போனை அருகில் வையுங்கள்.', hi: 'बहुत शोर है। फ़ोन पास रखें।' },
  tapWhenDone: { en: 'Tap when done', ta: 'முடிந்ததும் தட்டுங்கள்', hi: 'बोलकर दबाएँ' },
  understanding: { en: 'Understanding…', ta: 'புரிந்துகொள்கிறேன்…', hi: 'समझ रहा हूँ…' },
  stop: { en: 'Done', ta: 'முடிந்தது', hi: 'हो गया' },
  correct: { en: 'Correct', ta: 'சரி', hi: 'सही' },
  wrong: { en: 'Wrong', ta: 'தவறு', hi: 'गलत' },
  learned: { en: 'Learned ✓', ta: 'கற்றுக்கொண்டேன் ✓', hi: 'सीख लिया ✓' },
  didYouMean: { en: 'Did you mean…', ta: 'இதுவா…', hi: 'क्या यह…' },
  noneOfThese: { en: 'None of these', ta: 'இவை எதுவும் இல்லை', hi: 'इनमें से कोई नहीं' },
  sayAgain: { en: "I didn't catch that. Please say it again, slowly.", ta: 'புரியவில்லை. மெதுவாக மீண்டும் சொல்லுங்கள்.', hi: 'समझ नहीं आया। धीरे से फिर बोलिए।' },
  notKnownYet: { en: "I heard you, but I don't know that one yet. Say it again, or tap a picture.", ta: 'கேட்டேன், ஆனால் அது இன்னும் தெரியாது. மீண்டும் சொல்லுங்கள் அல்லது படத்தைத் தட்டுங்கள்.', hi: 'सुन लिया, पर यह अभी नहीं पता। फिर बोलिए या तस्वीर दबाइए।' },
  orTapTile: { en: 'Or tap what you need', ta: 'அல்லது தேவையானதைத் தட்டுங்கள்', hi: 'या जो चाहिए उसे दबाएँ' },
  caregiverHelp: { en: 'Caregiver: say or type what they meant', ta: 'பராமரிப்பாளர்: அவர் சொன்னதைச் சொல்லுங்கள் அல்லது எழுதுங்கள்', hi: 'देखभालकर्ता: उनका मतलब बोलें या लिखें' },
  save: { en: 'Save', ta: 'சேமி', hi: 'सेव करें' },
  sayYes: { en: 'Say your "yes" when the right one lights up', ta: 'சரியானது ஒளிரும்போது "ஆமா" சொல்லுங்கள்', hi: 'सही वाला चमके तो "हाँ" बोलिए' },
  emergency: { en: 'Emergency', ta: 'அவசரம்', hi: 'आपातकाल' },
  back: { en: 'Back', ta: 'பின்செல்', hi: 'वापस' },
  setup: { en: 'Setup', ta: 'அமைப்பு', hi: 'सेटअप' },
  noVoice: { en: 'No voice for this language on this device — the text is shown large instead.', ta: 'இந்த மொழிக்கு குரல் இல்லை — எழுத்து பெரிதாகக் காட்டப்படுகிறது.', hi: 'इस भाषा की आवाज़ नहीं है — लिखा हुआ बड़ा दिखाया गया है।' },
} satisfies Record<string, Record<Lang, string>>;

export type LabelKey = keyof typeof labels;

/** Returns [native, english]; native is null when the speaker's language is English. */
export function t(key: LabelKey, lang: Lang): [string | null, string] {
  const l = labels[key];
  return [lang === 'en' ? null : l[lang], l.en];
}

/** One string for speaking: in the given language. */
export function say(key: LabelKey, lang: Lang): string {
  return labels[key][lang];
}

export function asLang(code: string | undefined): Lang {
  return code === 'ta' || code === 'hi' ? code : 'en';
}

export const LANG_NAMES: Record<Lang, string> = { ta: 'தமிழ்', en: 'English', hi: 'हिंदी' };
