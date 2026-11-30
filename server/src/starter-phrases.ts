/** The 24 starter phrases every new profile gets (Tamil + Hindi + English), and the demo speaker. */
export type StarterPhrase = {
  key: string;
  meaningEn: string;
  ta: string;
  hi: string;
  icon: string;
  category: 'food' | 'medicine' | 'care' | 'body' | 'rest' | 'social' | 'answer' | 'emergency' | 'comfort';
  isEmergency?: boolean;
};

export const STARTER_PHRASES: StarterPhrase[] = [
  { key: 'water', meaningEn: 'I want water', ta: 'தண்ணி வேணும்', hi: 'पानी चाहिए', icon: '💧', category: 'food' },
  { key: 'food', meaningEn: 'I want food', ta: 'சாப்பாடு வேணும்', hi: 'खाना चाहिए', icon: '🍚', category: 'food' },
  { key: 'toilet', meaningEn: 'I need the toilet', ta: 'பாத்ரூம் போகணும்', hi: 'बाथरूम जाना है', icon: '🚻', category: 'care' },
  { key: 'medicine', meaningEn: 'I need my medicine', ta: 'மாத்திரை வேணும்', hi: 'दवाई चाहिए', icon: '💊', category: 'medicine' },
  { key: 'pain', meaningEn: 'I am in pain', ta: 'வலிக்குது', hi: 'दर्द हो रहा है', icon: '🤕', category: 'body' },
  { key: 'tired', meaningEn: 'I am tired', ta: 'களைப்பா இருக்கு', hi: 'थकान हो रही है', icon: '😩', category: 'body' },
  { key: 'hot', meaningEn: 'I feel hot', ta: 'சூடா இருக்கு', hi: 'गर्मी लग रही है', icon: '🥵', category: 'body' },
  { key: 'cold', meaningEn: 'I feel cold', ta: 'குளிருது', hi: 'ठंड लग रही है', icon: '🥶', category: 'body' },
  { key: 'sleep', meaningEn: 'I want to sleep', ta: 'தூக்கம் வருது', hi: 'नींद आ रही है', icon: '😴', category: 'rest' },
  { key: 'family', meaningEn: 'Call my family', ta: 'வீட்டுல எல்லாரையும் கூப்பிடுங்க', hi: 'घरवालों को बुलाओ', icon: '📞', category: 'social' },
  { key: 'yes', meaningEn: 'Yes', ta: 'ஆமா', hi: 'हाँ', icon: '✅', category: 'answer' },
  { key: 'no', meaningEn: 'No', ta: 'இல்ல', hi: 'नहीं', icon: '❌', category: 'answer' },
  { key: 'thanks', meaningEn: 'Thank you', ta: 'நன்றி', hi: 'धन्यवाद', icon: '🙏', category: 'answer' },
  { key: 'help', meaningEn: 'I need help', ta: 'உதவி வேணும்', hi: 'मदद चाहिए', icon: '🆘', category: 'emergency', isEmergency: true },
  { key: 'fell', meaningEn: 'I fell down', ta: 'கீழே விழுந்துட்டேன்', hi: 'मैं गिर गया', icon: '🚨', category: 'emergency', isEmergency: true },
  {
    key: 'breathe',
    meaningEn: "I can't breathe",
    ta: 'மூச்சு விட முடியல',
    hi: 'साँस नहीं आ रही',
    icon: '🫁',
    category: 'emergency',
    isEmergency: true,
  },
  { key: 'sit', meaningEn: 'I want to sit up', ta: 'உட்காரணும்', hi: 'बैठना है', icon: '🪑', category: 'rest' },
  { key: 'lie', meaningEn: 'I want to lie down', ta: 'படுக்கணும்', hi: 'लेटना है', icon: '🛏️', category: 'rest' },
  { key: 'tv', meaningEn: 'Turn on the TV', ta: 'டிவி போடுங்க', hi: 'टीवी चलाओ', icon: '📺', category: 'comfort' },
  { key: 'fan', meaningEn: 'Turn on the fan', ta: 'ஃபேன் போடுங்க', hi: 'पंखा चलाओ', icon: '🌀', category: 'comfort' },
  { key: 'outside', meaningEn: 'I want to go outside', ta: 'வெளியே போகணும்', hi: 'बाहर जाना है', icon: '🌳', category: 'comfort' },
  { key: 'doctor', meaningEn: 'Call the doctor', ta: 'டாக்டரை கூப்பிடுங்க', hi: 'डॉक्टर को बुलाओ', icon: '🩺', category: 'care' },
  { key: 'hungry', meaningEn: 'I am hungry', ta: 'பசிக்குது', hi: 'भूख लगी है', icon: '😋', category: 'food' },
  { key: 'okay', meaningEn: 'I am okay', ta: 'நான் நல்லா இருக்கேன்', hi: 'मैं ठीक हूँ', icon: '👍', category: 'answer' },
];

export const DEMO_PROFILE = {
  name: 'Murugan',
  family: [
    { name: 'Lakshmi', relation: 'wife' },
    { name: 'Karthik', relation: 'son' },
  ],
  languages: ['ta', 'en'],
  replyLang: 'ta',
  region: 'Madurai',
  routine: [
    { type: 'medicine', name: 'BP tablet', time: '08:00' },
    { type: 'meal', label: 'Lunch', time: '13:00' },
  ],
  caregiverName: 'Lakshmi',
  caregiverPhone: '',
};

/** Murugan's slurred forms, already confirmed by Lakshmi, so the demo shows learned behaviour from minute one. */
export const DEMO_VARIANTS: { key: string; heard: string; confirmed: number }[] = [
  { key: 'water', heard: 'tha nni', confirmed: 4 },
  { key: 'water', heard: 'aani venu', confirmed: 2 },
  { key: 'water', heard: 'தண்ணி வே', confirmed: 3 },
  { key: 'food', heard: 'saapaa', confirmed: 2 },
  { key: 'toilet', heard: 'baath', confirmed: 3 },
  { key: 'medicine', heard: 'maathi', confirmed: 2 },
  { key: 'medicine', heard: 'மாத்தி வேணு', confirmed: 2 },
  { key: 'pain', heard: 'vali', confirmed: 3 },
  { key: 'pain', heard: 'vaiku', confirmed: 2 },
  { key: 'yes', heard: 'aam', confirmed: 4 },
  { key: 'no', heard: 'ill', confirmed: 3 },
  { key: 'sleep', heard: 'thookka', confirmed: 2 },
  { key: 'family', heard: 'lakshmi kupdu', confirmed: 2 },
  { key: 'doctor', heard: 'daakta', confirmed: 2 },
  { key: 'tv', heard: 'tivi potu', confirmed: 2 },
];
