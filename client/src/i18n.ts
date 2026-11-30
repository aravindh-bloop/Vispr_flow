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
  sayAgain: {
    en: "I didn't catch that. Please say it again, slowly.",
    ta: 'புரியவில்லை. மெதுவாக மீண்டும் சொல்லுங்கள்.',
    hi: 'समझ नहीं आया। धीरे से फिर बोलिए।',
  },
  notKnownYet: {
    en: "I heard you, but I don't know that one yet. Say it again, or tap a picture.",
    ta: 'கேட்டேன், ஆனால் அது இன்னும் தெரியாது. மீண்டும் சொல்லுங்கள் அல்லது படத்தைத் தட்டுங்கள்.',
    hi: 'सुन लिया, पर यह अभी नहीं पता। फिर बोलिए या तस्वीर दबाइए।',
  },
  orTapTile: { en: 'Or tap what you need', ta: 'அல்லது தேவையானதைத் தட்டுங்கள்', hi: 'या जो चाहिए उसे दबाएँ' },
  caregiverHelp: {
    en: 'Caregiver: say or type what they meant',
    ta: 'பராமரிப்பாளர்: அவர் சொன்னதைச் சொல்லுங்கள் அல்லது எழுதுங்கள்',
    hi: 'देखभालकर्ता: उनका मतलब बोलें या लिखें',
  },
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
  noVoice: {
    en: 'No voice for this language on this device — the text is shown large instead.',
    ta: 'இந்த மொழிக்கு குரல் இல்லை — எழுத்து பெரிதாகக் காட்டப்படுகிறது.',
    hi: 'इस भाषा की आवाज़ नहीं है — लिखा हुआ बड़ा दिखाया गया है।',
  },
  tiles: { en: 'Quick phrases', ta: 'விரைவு வாக்கியங்கள்', hi: 'झटपट वाक्य' },
  sos: { en: 'SOS', ta: 'அவசர உதவி', hi: 'आपात मदद' },
  restNow: { en: "Let's rest. Use the tiles.", ta: 'கொஞ்சம் ஓய்வெடுப்போம். படங்களைப் பயன்படுத்துங்கள்.', hi: 'थोड़ा आराम करें। टाइल्स इस्तेमाल करें।' },
  trySpeaking: { en: 'Try speaking again', ta: 'மீண்டும் பேசிப் பாருங்கள்', hi: 'फिर से बोलकर देखें' },
  cancel: { en: 'CANCEL', ta: 'ரத்து', hi: 'रद्द करें' },
  sendingHelp: {
    en: 'Sending help to {name} in {n}…',
    ta: '{name}-க்கு {n} வினாடியில் உதவி அனுப்பப்படும்…',
    hi: '{n} में {name} को मदद भेजी जाएगी…',
  },
  alertSpoken: { en: 'Alert. Sending help to {name}.', ta: 'அவசரம். {name}-க்கு உதவி அனுப்புகிறேன்.', hi: 'आपातकाल। {name} को मदद भेज रहे हैं।' },
  helpOnWay: {
    en: 'Help is on the way. {name} has been told.',
    ta: 'உதவி வருகிறது. {name}-க்கு தெரிவிக்கப்பட்டது.',
    hi: 'मदद आ रही है। {name} को बता दिया गया है।',
  },
  sendOnWhatsapp: { en: 'Send to {name} on WhatsApp', ta: '{name}-க்கு WhatsApp-ல் அனுப்புங்கள்', hi: '{name} को WhatsApp पर भेजें' },
  smsNotSetUp: {
    en: 'SMS is not set up, so the message has not been sent yet. Tap the green button to send it.',
    ta: 'SMS அமைக்கப்படவில்லை; செய்தி இன்னும் அனுப்பப்படவில்லை. பச்சை பொத்தானைத் தட்டுங்கள்.',
    hi: 'SMS सेट नहीं है, संदेश अभी नहीं गया। भेजने के लिए हरा बटन दबाएँ।',
  },
  offlineQueued: {
    en: "You're offline. The alert is saved and will be logged when the internet is back.",
    ta: 'இணையம் இல்லை. எச்சரிக்கை சேமிக்கப்பட்டது; இணையம் வந்ததும் பதிவாகும்.',
    hi: 'इंटरनेट नहीं है। अलर्ट सहेजा गया, इंटरनेट आने पर दर्ज होगा।',
  },
  imOkay: { en: "I'm okay now", ta: 'இப்போது நான் நலம்', hi: 'अब मैं ठीक हूँ' },
  cancelled: {
    en: 'Cancelled. No alert was sent.',
    ta: 'ரத்து செய்யப்பட்டது. எச்சரிக்கை அனுப்பப்படவில்லை.',
    hi: 'रद्द किया गया। कोई अलर्ट नहीं भेजा गया।',
  },
  conversation: { en: 'Call', ta: 'அழைப்பு', hi: 'कॉल' },
  progress: { en: 'Progress', ta: 'முன்னேற்றம்', hi: 'प्रगति' },
  speakerTalks: { en: 'Speaker talks', ta: 'நான் பேச', hi: 'मैं बोलूँ' },
  reply: { en: 'Reply', ta: 'பதில்', hi: 'जवाब' },
  callMode: { en: 'Call mode', ta: 'அழைப்பு', hi: 'कॉल मोड' },
  callNote: {
    en: 'Put your call on speaker. Vispr Flow speaks for you and shows what they say.',
    ta: 'அழைப்பை ஸ்பீக்கரில் வையுங்கள். Vispr Flow உங்களுக்காகப் பேசி, அவர்கள் சொல்வதைக் காட்டும்.',
    hi: 'कॉल स्पीकर पर रखें। Vispr Flow आपके लिए बोलेगा और उनकी बात दिखाएगा।',
  },
  shareTranscript: { en: 'Share transcript', ta: 'உரையைப் பகிர்', hi: 'बातचीत साझा करें' },
  serverDown: {
    en: "Couldn't reach the server. Tiles still work.",
    ta: 'சர்வரை அணுக முடியவில்லை. படங்கள் இன்னும் வேலை செய்யும்.',
    hi: 'सर्वर से जुड़ नहीं पाए। टाइल्स अब भी काम करती हैं।',
  },
  micBlocked: { en: 'The microphone is blocked.', ta: 'மைக்ரோஃபோன் தடுக்கப்பட்டுள்ளது.', hi: 'माइक्रोफ़ोन बंद है।' },
  micMissing: { en: 'No microphone was found.', ta: 'மைக்ரோஃபோன் கிடைக்கவில்லை.', hi: 'कोई माइक्रोफ़ोन नहीं मिला।' },
  micInsecure: {
    en: 'The microphone only works on a secure (https) page.',
    ta: 'மைக்ரோஃபோன் பாதுகாப்பான (https) பக்கத்தில் மட்டுமே வேலை செய்யும்.',
    hi: 'माइक्रोफ़ोन सिर्फ़ सुरक्षित (https) पेज पर चलता है।',
  },
  tryAgain: { en: 'Try again', ta: 'மீண்டும் முயலுங்கள்', hi: 'फिर कोशिश करें' },
  // Triage (pain / emergency check). Not a medical assessment.
  triageTitle: { en: "Let's check how you are", ta: 'எப்படி இருக்கீங்கன்னு பார்க்கலாம்', hi: 'देखते हैं आप कैसे हैं' },
  disclaimer: {
    en: 'Not a medical assessment. Call 108 if serious.',
    ta: 'இது மருத்துவ மதிப்பீடு அல்ல. தீவிரமாக இருந்தால் 108-ஐ அழையுங்கள்.',
    hi: 'यह चिकित्सा जाँच नहीं है। गंभीर हो तो 108 पर कॉल करें।',
  },
  call108: { en: 'Call 108', ta: '108-ஐ அழை', hi: '108 पर कॉल करें' },
  yes: { en: 'Yes', ta: 'ஆமா', hi: 'हाँ' },
  no: { en: 'No', ta: 'இல்ல', hi: 'नहीं' },
  noPain: { en: 'No pain', ta: 'வலி இல்லை', hi: 'दर्द नहीं' },
  answerByVoice: { en: 'Answer by voice', ta: 'குரலில் பதில் சொல்லுங்கள்', hi: 'बोलकर जवाब दें' },
  notCaught: { en: "I didn't catch that. Tap an answer.", ta: 'புரியவில்லை. ஒரு பதிலைத் தட்டுங்கள்.', hi: 'समझ नहीं आया। कोई जवाब दबाएँ।' },
  isEmergency: { en: 'Is this an emergency?', ta: 'இது அவசரமா?', hi: 'क्या यह आपातकाल है?' },
  yesEmergency: { en: "Yes, it's an emergency", ta: 'ஆமா, அவசரம்', hi: 'हाँ, आपातकाल है' },
  noOkay: { en: "No, I'm okay", ta: 'இல்ல, நான் நலமா இருக்கேன்', hi: 'नहीं, मैं ठीक हूँ' },
  looksSerious: { en: 'Your answers sound serious.', ta: 'உங்கள் பதில்கள் தீவிரமாகத் தெரிகின்றன.', hi: 'आपके जवाब गंभीर लगते हैं।' },
  noted: {
    en: "Okay. I've noted it for your family.",
    ta: 'சரி. உங்கள் குடும்பத்துக்காகக் குறித்து வைத்தேன்.',
    hi: 'ठीक है। मैंने आपके परिवार के लिए लिख लिया है।',
  },
  caregiverReceives: { en: '{name} receives:', ta: '{name} பெறுவது:', hi: '{name} को यह मिलेगा:' },
  langAuto: { en: 'Auto', ta: 'தானாக', hi: 'अपने-आप' },
} satisfies Record<string, Record<Lang, string>>;

export type LabelKey = keyof typeof labels;

/**
 * "Tamil + English" mode: how Tamil speakers who mix English actually talk (Tanglish, in Latin script).
 * Labels without an entry fall back to Tamil. Spoken prompts stay in Tamil script for the Tamil voice.
 */
const TANGLISH: Partial<Record<LabelKey, string>> = {
  speak: 'Pesunga',
  tapToSpeak: 'Tap panni pesunga',
  listening: 'Kekkuren…',
  stillListening: 'Innum kekkuren… relax-a pesunga',
  waitingForVoice: 'Unga voice-kaga wait panren…',
  tooNoisy: 'Romba noise. Phone-a pakkathula vainga.',
  tapWhenDone: 'Mudinjadhum tap pannunga',
  understanding: 'Purinjikkuren…',
  stop: 'Stop',
  correct: 'Correct',
  wrong: 'Thappu',
  learned: 'Learn panniten',
  didYouMean: 'Idhu thaana?',
  noneOfThese: 'Idhula onnum illa',
  sayAgain: 'Innoru vaati sollunga',
  notKnownYet: 'Kettuchu, aana idhu innum theriyala. Thirumba sollunga, illa picture-a tap pannunga.',
  sayYes: 'Correct-anadhu light aagum bodhu "aama" sollunga',
  back: 'Back',
  settings: 'Settings',
  tiles: 'Quick phrases',
  sos: 'SOS',
  pain: 'Enga vali?',
  painHowMuch: 'Evlo vali?',
  conversation: 'Call',
  progress: 'Progress',
  reply: 'Reply',
  speakerTalks: 'Speaker pesuraanga',
  trainVoice: 'En voice-a train pannu',
  recentlySaid: 'Recent-a sonnadhu',
  saidAsHeard: 'Ketta maadhiriye sonnen',
  orDidYouMean: 'Illa idhu-va…',
  heardLabel: 'Kettadhu',
  sayingLabel: 'Solradhu',
  autoListenOn: 'Auto-listen ON',
  turnOff: 'Off pannu',
  background: 'TV illa vera yaaro pesuna maadhiri irundhuchu, adhanaala onnum sollala. Ready-na tap panni pesunga.',
  triageTitle: 'Eppadi irukeenganu paakalaam',
  disclaimer: 'Idhu medical assessment illa. Serious-a irundha 108-ku call pannunga.',
  call108: '108-ku call',
  yes: 'Aama',
  no: 'Illa',
  noPain: 'Vali illa',
  answerByVoice: 'Voice-la answer pannunga',
  notCaught: 'Puriyala. Oru answer-a tap pannunga.',
  isEmergency: 'Idhu emergency-a?',
  yesEmergency: 'Aama, emergency',
  noOkay: 'Illa, naan okay',
  looksSerious: 'Unga answers serious-a theriyudhu.',
  noted: 'Sari. Unga family-kaga note panniten.',
  caregiverReceives: '{name}-ku poradhu:',
  langAuto: 'Auto',
};

let tanglish = false;
/** Switch label display to Tamil + English (Tanglish). */
export function setTanglish(on: boolean): void {
  tanglish = on;
}

/** Returns [native, english]; native is null when the speaker's language is English. */
export function t(key: LabelKey, lang: Lang, vars?: Record<string, string | number>): [string | null, string] {
  const l = labels[key];
  const native = (lang === 'ta' && tanglish ? TANGLISH[key] : undefined) ?? l[lang];
  return [lang === 'en' ? null : fill(native, vars), fill(l.en, vars)];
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
/** Names for the four UI modes (the 4th is Tamil + English). */
export const MODE_NAMES = { ta: 'தமிழ்', en: 'English', hi: 'हिंदी', tg: 'Tamil + English' } as const;
