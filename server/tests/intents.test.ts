import { describe, expect, it } from 'vitest';
import { matchIntent } from '../src/intents';
import { englishLoanwords } from '../src/stt/language';
import { understandText } from '../src/understand';
import { AFTERNOON, freshSpeaker } from './helpers';

const say = (heard: string, lang: 'en' | 'ta' | 'hi' = 'en') => matchIntent(heard)?.sentence(lang) ?? null;

describe('everyday intents from broken speech', () => {
  it('English telegraphic', () => {
    expect(say('sleep me')).toBe('I want to sleep.');
    expect(say('water please')).toBe('I want water.');
    expect(say('toilet go')).toBe('I need to go to the toilet.');
    expect(say('tv on')).toBe('Please turn on the TV.');
    expect(say('coffee me')).toBe('I would like some coffee, please.');
    expect(say('blanket me')).toBe('Please give me a blanket.');
    expect(say('call doctor')).toBe('Please call the doctor.');
  });
  it('Tamil, romanised Tamil and Tamil + English mixed', () => {
    expect(say('தண்ணி', 'ta')).toBe('தண்ணி வேணும்.');
    expect(say('thanni venum please', 'ta')).toBe('தண்ணி வேணும்.');
    expect(say('thanni venum please', 'en')).toBe('I want water.');
    expect(say('தூக்கம் வருது', 'ta')).toBe('தூங்கணும்.');
    expect(say('டிவி போடு', 'ta')).toBe('டிவி போடுங்க.');
    expect(say('kaapi', 'ta')).toBe('காபி வேணும்.');
  });
  it('Hindi', () => {
    expect(say('पानी', 'hi')).toBe('मुझे पानी चाहिए।');
    expect(say('नींद आ रही', 'hi')).toBe('मुझे सोना है।');
  });
  it('no intent: answers, unrelated words, long sentences, two different needs', () => {
    expect(say('yes')).toBeNull();
    expect(say('the teacher came')).toBeNull();
    expect(say('I am going to the market to buy some fruits today')).toBeNull();
    expect(say('water and tv')).toBeNull();
  });
  it('end to end: reuses the starter phrase, in the listener’s language', () => {
    const s = freshSpeaker();
    const r = understandText(s, {
      profileId: s.profileId,
      heardText: 'thanni venum please',
      localMinutes: AFTERNOON,
      spokenLang: 'ta',
      replyLang: 'ta',
    });
    expect(r.route).toBe('say');
    expect(r.candidates[0]).toMatchObject({ meaningEn: 'I want water', text: 'தண்ணி வேணும்.', repairBy: 'phrase' });
  });
});

describe('mixed transcripts: English words in English', () => {
  it('known loanwords, with Tamil suffixes kept', () => {
    expect(englishLoanwords('தண்ணி வேணும் ப்ளீஸ்')).toBe('தண்ணி வேணும் please');
    expect(englishLoanwords('நான் டாக்டரை பார்க்கணும்')).toBe('நான் doctor-ஐ பார்க்கணும்');
    expect(englishLoanwords('போன்ல பேசணும்')).toBe('phone-ல பேசணும்');
    expect(englishLoanwords('டிவி போடுங்க.')).toBe('TV போடுங்க.');
    expect(englishLoanwords('தண்ணி வேண்டும்')).toBe('தண்ணி வேண்டும்');
  });
});

describe('a misheard single word is not spoken', () => {
  it('shows "didn’t catch that" instead of a nonsense sentence', () => {
    const s = freshSpeaker();
    const r = understandText(s, {
      profileId: s.profileId,
      heardText: 'பாலைக்காட்டு',
      localMinutes: AFTERNOON,
      spokenLang: 'ta',
      replyLang: 'ta',
    });
    expect(r.route).not.toBe('say');
    expect(r.candidates.some((c) => c.asHeard || c.repairBy === 'rule')).toBe(false);
  });
  it('everyday single words still work ("blanket", "போர்வை")', () => {
    expect(matchIntent('blanket')?.sentence('en')).toBe('Please give me a blanket.');
    expect(matchIntent('போர்வை')?.sentence('ta')).toBe('போர்வை கொடுங்க.');
  });
});

describe('temperature + drink/food is one request', () => {
  it('any order, any of the three languages', () => {
    expect(say('water cold me')).toBe('Please give me cold water.');
    expect(say('cold water')).toBe('Please give me cold water.');
    expect(say('hot coffee please')).toBe('Please give me hot coffee.');
    expect(say('soodu saapadu', 'ta')).toBe('தயவுசெய்து சூடான சாப்பாடு கொடுங்க.');
    expect(say('ठंडा पानी', 'hi')).toBe('कृपया मुझे ठंडा पानी दीजिए।');
    expect(say('cold tea', 'hi')).toBe('कृपया मुझे ठंडी चाय दीजिए।');
  });
  it('temperature alone, or with a non-item, is not a request', () => {
    expect(say('cold')).toBe('I feel cold.');
    expect(say('cold tv')).toBeNull();
  });
});
