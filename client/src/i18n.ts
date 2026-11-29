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
  settings: { en: 'Settings', ta: 'அமைப்புகள்', hi: 'सेटिंग्स' },
  pain: { en: 'Where does it hurt?', ta: 'எங்கே வலிக்குது?', hi: 'कहाँ दर्द है?' },
  painHowMuch: { en: 'How much does it hurt?', ta: 'எவ்வளவு வலிக்குது?', hi: 'कितना दर्द है?' },
  painLevel: { en: 'My pain is {n} out of 10', ta: 'வலி பத்துக்கு {n}', hi: 'दर्द दस में से {n} है' },
  painSkip: { en: 'Just say where', ta: 'இடம் மட்டும் சொல்லு', hi: 'सिर्फ़ जगह बताएँ' },
  chestWarn: { en: 'Chest pain can be serious.', ta: 'நெஞ்சு வலி ஆபத்தானதாக இருக்கலாம்.', hi: 'सीने का दर्द गंभीर हो सकता है।' },
  reminderMed: { en: 'Time for your medicine: {name}', ta: 'மாத்திரை நேரம்: {name}', hi: 'दवाई का समय: {name}' },
  reminderMeal: { en: 'Time for {name}', ta: 'சாப்பாட்டு நேரம்: {name}', hi: 'खाने का समय: {name}' },
  taken: { en: 'Taken', ta: 'எடுத்தாச்சு', hi: 'ले ली' },
  eaten: { en: 'Done', ta: 'சாப்பிட்டாச்சு', hi: 'खा लिया' },
  later: { en: 'Later', ta: 'அப்புறம்', hi: 'बाद में' },
  skip: { en: 'Skip', ta: 'வேண்டாம்', hi: 'छोड़ें' },
  typeToSpeak: { en: 'Type to speak', ta: 'தட்டச்சு செய்து பேசு', hi: 'लिखकर बोलें' },
  allPhrases: { en: 'All phrases', ta: 'எல்லா சொற்றொடர்களும்', hi: 'सभी वाक्य' },
  background: {
    en: 'That sounded like a TV or other people, so nothing was said. Tap and speak when you are ready.',
    ta: 'அது டிவி அல்லது வேறு யாரோ பேசியது போல இருந்தது, அதனால் எதுவும் சொல்லவில்லை. தயாரானதும் தட்டி பேசுங்கள்.',
    hi: 'यह टीवी या किसी और की आवाज़ लगी, इसलिए कुछ नहीं बोला। तैयार हों तो दबाकर बोलिए।',
  },
  autoListenOn: { en: 'Auto-listen is on', ta: 'தானாகக் கேட்பது இயக்கத்தில்', hi: 'अपने-आप सुनना चालू है' },
  turnOff: { en: 'Turn off', ta: 'நிறுத்து', hi: 'बंद करें' },
  heardLabel: { en: 'Heard', ta: 'கேட்டது', hi: 'सुना' },
  sayingLabel: { en: 'Saying', ta: 'சொல்வது', hi: 'बोल रहे हैं' },
  saidAsHeard: { en: 'Said as heard', ta: 'கேட்டபடியே சொன்னது', hi: 'जैसा सुना वैसा कहा' },
  orDidYouMean: { en: 'Or did you mean…', ta: 'அல்லது இதுவா…', hi: 'या आपका मतलब…' },
  trainVoice: { en: 'Train my voice', ta: 'என் குரலைப் பழக்கு', hi: 'मेरी आवाज़ सिखाएँ' },
  recentlySaid: { en: 'Recently said', ta: 'சமீபத்தில் சொன்னது', hi: 'हाल में कहा' },
  phrases: { en: 'Phrases', ta: 'சொற்றொடர்கள்', hi: 'वाक्य' },
  howItDecided: { en: 'How it decided', ta: 'எப்படி முடிவு செய்தது', hi: 'कैसे तय किया' },
  noVoice: { en: 'No voice for this language on this device — the text is shown large instead.', ta: 'இந்த மொழிக்கு குரல் இல்லை — எழுத்து பெரிதாகக் காட்டப்படுகிறது.', hi: 'इस भाषा की आवाज़ नहीं है — लिखा हुआ बड़ा दिखाया गया है।' },
  tiles: { en: 'Tiles', ta: 'படங்கள்', hi: 'टाइल्स' },
  sos: { en: 'SOS', ta: 'அவசர உதவி', hi: 'आपात मदद' },
  restNow: { en: "Let's rest. Use the tiles.", ta: 'கொஞ்சம் ஓய்வெடுப்போம். படங்களைப் பயன்படுத்துங்கள்.', hi: 'थोड़ा आराम करें। टाइल्स इस्तेमाल करें।' },
  trySpeaking: { en: 'Try speaking again', ta: 'மீண்டும் பேசிப் பாருங்கள்', hi: 'फिर से बोलकर देखें' },
  cancel: { en: 'CANCEL', ta: 'ரத்து', hi: 'रद्द करें' },
  sendingHelp: { en: 'Sending help to {name} in {n}…', ta: '{name}-க்கு {n} வினாடியில் உதவி அனுப்பப்படும்…', hi: '{n} में {name} को मदद भेजी जाएगी…' },
  alertSpoken: { en: 'Alert. Sending help to {name}.', ta: 'அவசரம். {name}-க்கு உதவி அனுப்புகிறேன்.', hi: 'आपातकाल। {name} को मदद भेज रहे हैं।' },
  helpOnWay: { en: 'Help is on the way. {name} has been told.', ta: 'உதவி வருகிறது. {name}-க்கு தெரிவிக்கப்பட்டது.', hi: 'मदद आ रही है। {name} को बता दिया गया है।' },
  sendOnWhatsapp: { en: 'Send to {name} on WhatsApp', ta: '{name}-க்கு WhatsApp-ல் அனுப்புங்கள்', hi: '{name} को WhatsApp पर भेजें' },
  smsNotSetUp: { en: 'SMS is not set up, so the message has not been sent yet. Tap the green button to send it.', ta: 'SMS அமைக்கப்படவில்லை; செய்தி இன்னும் அனுப்பப்படவில்லை. பச்சை பொத்தானைத் தட்டுங்கள்.', hi: 'SMS सेट नहीं है, संदेश अभी नहीं गया। भेजने के लिए हरा बटन दबाएँ।' },
  offlineQueued: { en: "You're offline. The alert is saved and will be logged when the internet is back.", ta: 'இணையம் இல்லை. எச்சரிக்கை சேமிக்கப்பட்டது; இணையம் வந்ததும் பதிவாகும்.', hi: 'इंटरनेट नहीं है। अलर्ट सहेजा गया, इंटरनेट आने पर दर्ज होगा।' },
  imOkay: { en: "I'm okay now", ta: 'இப்போது நான் நலம்', hi: 'अब मैं ठीक हूँ' },
  cancelled: { en: 'Cancelled. No alert was sent.', ta: 'ரத்து செய்யப்பட்டது. எச்சரிக்கை அனுப்பப்படவில்லை.', hi: 'रद्द किया गया। कोई अलर्ट नहीं भेजा गया।' },
  conversation: { en: 'Conversation', ta: 'உரையாடல்', hi: 'बातचीत' },
  progress: { en: 'Progress', ta: 'முன்னேற்றம்', hi: 'प्रगति' },
  speakerTalks: { en: 'Speaker talks', ta: 'நான் பேச', hi: 'मैं बोलूँ' },
  reply: { en: 'Reply', ta: 'பதில்', hi: 'जवाब' },
  callMode: { en: 'Call mode', ta: 'அழைப்பு', hi: 'कॉल मोड' },
  callNote: { en: 'Put your call on speaker. Vispr Flow speaks for you and shows what they say.', ta: 'அழைப்பை ஸ்பீக்கரில் வையுங்கள். Vispr Flow உங்களுக்காகப் பேசி, அவர்கள் சொல்வதைக் காட்டும்.', hi: 'कॉल स्पीकर पर रखें। Vispr Flow आपके लिए बोलेगा और उनकी बात दिखाएगा।' },
  shareTranscript: { en: 'Share transcript', ta: 'உரையைப் பகிர்', hi: 'बातचीत साझा करें' },
  serverDown: { en: "Couldn't reach the server. Tiles still work.", ta: 'சர்வரை அணுக முடியவில்லை. படங்கள் இன்னும் வேலை செய்யும்.', hi: 'सर्वर से जुड़ नहीं पाए। टाइल्स अब भी काम करती हैं।' },
  micBlocked: { en: 'The microphone is blocked.', ta: 'மைக்ரோஃபோன் தடுக்கப்பட்டுள்ளது.', hi: 'माइक्रोफ़ोन बंद है।' },
  micMissing: { en: 'No microphone was found.', ta: 'மைக்ரோஃபோன் கிடைக்கவில்லை.', hi: 'कोई माइक्रोफ़ोन नहीं मिला।' },
  micInsecure: { en: 'The microphone only works on a secure (https) page.', ta: 'மைக்ரோஃபோன் பாதுகாப்பான (https) பக்கத்தில் மட்டுமே வேலை செய்யும்.', hi: 'माइक्रोफ़ोन सिर्फ़ सुरक्षित (https) पेज पर चलता है।' },
  tryAgain: { en: 'Try again', ta: 'மீண்டும் முயலுங்கள்', hi: 'फिर कोशिश करें' },
} satisfies Record<string, Record<Lang, string>>;

export type LabelKey = keyof typeof labels;

/** Returns [native, english]; native is null when the speaker's language is English. */
export function t(key: LabelKey, lang: Lang, vars?: Record<string, string | number>): [string | null, string] {
  const l = labels[key];
  return [lang === 'en' ? null : fill(l[lang], vars), fill(l.en, vars)];
}

/** Fill {placeholders}. */
export function fill(text: string, vars: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** One string for speaking: in the given language. */
export function say(key: LabelKey, lang: Lang, vars?: Record<string, string | number>): string {
  return fill(labels[key][lang], vars);
}

export function asLang(code: string | undefined): Lang {
  return code === 'ta' || code === 'hi' ? code : 'en';
}

export const LANG_NAMES: Record<Lang, string> = { ta: 'தமிழ்', en: 'English', hi: 'हिंदी' };
