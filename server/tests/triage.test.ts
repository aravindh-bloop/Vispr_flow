import { describe, expect, it } from 'vitest';
import { decideMode, type Detected } from '../../client/src/language';
import {
  nextStep,
  parseArea,
  parseLevel,
  parseYesNo,
  redFlags,
  suggestEmergency,
  summaryText,
  triggerOf,
  type TriageState,
} from '../../client/src/triage';

describe('triage branches', () => {
  it('pain: where → how bad → (< 7) decide', () => {
    const s: TriageState = { trigger: 'pain' };
    expect(nextStep(s)).toBe('where');
    expect(nextStep({ ...s, area: 'head' })).toBe('level');
    expect(nextStep({ ...s, area: 'head', level: 5 })).toBe('decide');
  });
  it('≥ 7: two more questions, then decide', () => {
    const s: TriageState = { trigger: 'pain', area: 'head', level: 7 };
    expect(nextStep(s)).toBe('worse');
    expect(nextStep({ ...s, worse: true })).toBe('redflags');
    expect(nextStep({ ...s, worse: true, redFlag: false })).toBe('decide');
  });
  it('trouble breathing goes straight to the decision', () => expect(nextStep({ trigger: 'breathing' })).toBe('decide'));
  it('a fall with no pain anywhere goes to the decision', () => expect(nextStep({ trigger: 'fall', area: 'none' })).toBe('decide'));
  it('trigger from the keyword or phrase', () => {
    expect(triggerOf('keyword "vali"')).toBe('pain');
    expect(triggerOf('keyword "tart"')).toBe('pain');
    expect(triggerOf("I can't breathe")).toBe('breathing');
    expect(triggerOf('keyword "musu"')).toBe('breathing');
    expect(triggerOf('I fell')).toBe('fall');
    expect(triggerOf('I need help')).toBe('help');
  });
});

describe('red flags only pre-highlight "Yes"', () => {
  it('none for moderate head pain', () => expect(suggestEmergency({ trigger: 'pain', area: 'head', level: 5 })).toBe(false));
  it('chest, breathing, a "yes" to the red-flag question, or ≥ 8', () => {
    expect(redFlags({ trigger: 'pain', area: 'chest', level: 3 })).toEqual(['chest']);
    expect(redFlags({ trigger: 'breathing' })).toEqual(['breathing']);
    expect(redFlags({ trigger: 'pain', area: 'head', level: 7, worse: false, redFlag: true })).toEqual(['red-flag-answer']);
    expect(redFlags({ trigger: 'pain', area: 'leg', level: 8, worse: false, redFlag: false })).toEqual(['severe']);
  });
});

describe('voice answers in ta / hi / en', () => {
  it('yes / no', () => {
    for (const y of ['Yes', 'yeah it is', 'ஆமா', 'ஆமாம்', 'हाँ', 'aama']) expect(parseYesNo(y)).toBe(true);
    for (const n of ['No.', 'இல்ல', 'இல்லை', 'नहीं', 'illa']) expect(parseYesNo(n)).toBe(false);
    expect(parseYesNo('maybe')).toBeNull();
  });
  it('levels: digits and number words', () => {
    expect(parseLevel('8')).toBe(8);
    expect(parseLevel('seven out of ten')).toBe(7);
    expect(parseLevel('ஏழு')).toBe(7);
    expect(parseLevel('பத்துக்கு எட்டு')).toBe(8);
    expect(parseLevel('सात')).toBe(7);
    expect(parseLevel('very bad')).toBeNull();
  });
  it('areas, with Tamil/Hindi suffixes', () => {
    expect(parseArea('my head')).toBe('head');
    expect(parseArea('வயித்துல வலி')).toBe('stomach');
    expect(parseArea('नेंजு')).toBeNull();
    expect(parseArea('நெஞ்சில் வலி')).toBe('chest');
    expect(parseArea('पेट में')).toBe('stomach');
    expect(parseArea('no pain')).toBe('none');
  });
});

describe('caregiver summary: one paragraph, only what was answered', () => {
  const at = new Date(2026, 10, 30, 20, 42);
  const s: TriageState = { trigger: 'pain', area: 'head', level: 8, worse: true, redFlag: false };
  it('English (the spec example)', () => {
    expect(summaryText(s, { name: 'Murugan', at, lang: 'en', emergency: true })).toBe(
      'Murugan reported head pain, 8 out of 10, getting worse, no trouble breathing, chest pain or weakness on one side, at 8:42 pm. Murugan says it is an emergency.',
    );
  });
  it('Tamil and Hindi', () => {
    expect(summaryText(s, { name: 'முருகன்', at, lang: 'ta', emergency: true })).toBe(
      'முருகன் சொன்னது: தலை வலி, பத்துக்கு 8, வலி அதிகமாகிக்கொண்டே இருக்கிறது, மூச்சுத் திணறல், நெஞ்சு வலி, ஒரு பக்க பலவீனம் எதுவும் இல்லை, நேரம் 20:42. இது அவசரம் என்று முருகன் சொல்கிறார்.',
    );
    expect(summaryText(s, { name: 'मुरुगन', at, lang: 'hi', emergency: true })).toBe(
      'मुरुगन ने बताया: सिर में दर्द, दस में से 8, दर्द बढ़ रहा है, साँस की तकलीफ़, सीने में दर्द या एक तरफ़ कमज़ोरी नहीं है, समय 20:42। मुरुगन कहते हैं कि यह आपातकाल है।',
    );
  });
  it('a moderate pain the speaker says is fine: no invented details', () => {
    expect(summaryText({ trigger: 'pain', area: 'back', level: 4 }, { name: 'Murugan', at, lang: 'en', emergency: false })).toBe(
      'Murugan reported back pain, 4 out of 10, at 8:42 pm. Murugan says they are okay.',
    );
  });
  it('breathing and falls', () => {
    expect(summaryText({ trigger: 'breathing' }, { name: 'Murugan', at, lang: 'en', emergency: true })).toBe(
      'Murugan reported trouble breathing, at 8:42 pm. Murugan says it is an emergency.',
    );
    expect(summaryText({ trigger: 'fall', area: 'none' }, { name: 'Murugan', at, lang: 'en', emergency: false })).toBe(
      'Murugan said they fell, not hurt anywhere, at 8:42 pm. Murugan says they are okay.',
    );
  });
});

describe('automatic language switching', () => {
  const ta: Detected = { lang: 'ta', prob: 0.9, mixed: false };
  const hi: Detected = { lang: 'hi', prob: 0.95, mixed: false };
  const weak: Detected = { lang: 'hi', prob: 0.55, mixed: false };
  const mix: Detected = { lang: 'ta', prob: 0.99, mixed: true };
  it('switches only after 2 confident detections in a row', () => {
    expect(decideMode([hi], 'ta', 0, 0)).toBeNull();
    expect(decideMode([ta, hi], 'ta', 0, 0)).toBeNull();
    expect(decideMode([hi, hi], 'ta', 0, 0)).toBe('hi');
  });
  it('a short or slurred (low-confidence) clip never flips the UI', () => expect(decideMode([hi, weak], 'ta', 0, 0)).toBeNull());
  it('2 mixed Tamil + English utterances → Tamil + English mode', () => {
    expect(decideMode([mix, mix], 'ta', 0, 0)).toBe('tg');
    expect(decideMode([ta, ta], 'tg', 0, 0)).toBe('ta');
  });
  it('a manual choice pauses switching for 10 minutes', () => {
    expect(decideMode([hi, hi], 'ta', 1000, 1000 + 600_000)).toBeNull();
    expect(decideMode([hi, hi], 'ta', 1000 + 600_001, 1000 + 600_000)).toBe('hi');
  });
});
