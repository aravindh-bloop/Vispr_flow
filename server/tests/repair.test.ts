import { describe, expect, it } from 'vitest';
import { applyFeedback } from '../src/learning';
import { acceptLlmRepair, phraseBankMatch, ruleRepair, validateRepair, type LlmRepairer } from '../src/repair';
import { understand, understandText } from '../src/understand';
import { AFTERNOON, freshSpeaker } from './helpers';

const say = (lang: 'en' | 'ta' | 'hi', heard: string) => ruleRepair(heard, lang)?.sentence ?? null;

describe('keyless repair rules — English', () => {
  it('"I <verb> now" → "I want to <verb> now"', () => expect(say('en', 'i walk now')).toBe('I want to walk now.'));
  it('"<noun> me" → "Please give me <noun>" (with the right article)', () => {
    expect(say('en', 'coffee me')).toBe('Please give me coffee.');
    expect(say('en', 'blanket me')).toBe('Please give me a blanket.');
  });
  it('bare known verb → "I want to <verb>"; an unknown single word is not turned into a request', () => {
    expect(say('en', 'sleep')).toBe('I want to sleep.');
    expect(say('en', 'falakatu')).toBeNull(); // a mishearing must not become "I need a falakatu"
  });
  it('leaves answers, feelings, symptoms, verbs-with-me and long sentences alone', () => {
    expect(say('en', 'yes')).toBeNull();
    expect(say('en', 'i feel cold now')).toBeNull();
    expect(say('en', 'pain')).toBeNull();
    expect(say('en', 'call me')).toBeNull();
    expect(say('en', 'I am going to eat my lunch now')).toBeNull();
  });
});

describe('keyless repair rules — Tamil', () => {
  it('"நான் <verb> இப்போ" → want-form with the time kept', () => expect(say('ta', 'நான் தூங்கு இப்போ')).toBe('நான் இப்போ தூங்கணும்.'));
  it('"<noun> எனக்கு" → polite request', () => expect(say('ta', 'காபி எனக்கு')).toBe('தயவுசெய்து எனக்கு காபி கொடுங்க.'));
  it('bare known verb → want-form; an unknown single word is not turned into a request', () => {
    expect(say('ta', 'குடி')).toBe('நான் குடிக்கணும்.');
    expect(say('ta', 'பாலைக்காட்டு')).toBeNull();
  });
  it('leaves answers and symptoms alone', () => {
    expect(say('ta', 'ஆமா')).toBeNull();
    expect(say('ta', 'வலி')).toBeNull();
  });
});

describe('keyless repair rules — Hindi (gender-neutral)', () => {
  it('"मैं <verb> अभी" → "मुझे अभी <verb>ना है"', () => expect(say('hi', 'मैं सो अभी')).toBe('मुझे अभी सोना है।'));
  it('"<noun> मुझे" → polite request', () => expect(say('hi', 'चाय मुझे')).toBe('कृपया मुझे चाय दीजिए।'));
  it('bare known verb → "मुझे <verb>ना है"; an unknown single word is not turned into a request', () => {
    expect(say('hi', 'सो')).toBe('मुझे सोना है।');
    expect(say('hi', 'कलाकट')).toBeNull();
  });
  it('leaves answers and symptoms alone', () => {
    expect(say('hi', 'हाँ')).toBeNull();
    expect(say('hi', 'दर्द')).toBeNull();
  });
});

describe('phrase bank first', () => {
  const { repo, profileId } = freshSpeaker();
  const phrases = repo.listPhrases(profileId);
  it('"i sleep now" → the saved phrase, keeping "now"', () => {
    expect(phraseBankMatch('i sleep now', 'en', phrases)?.sentence).toBe('I want to sleep now');
  });
  it('Tamil and Hindi telegraphic forms find their phrase', () => {
    expect(phraseBankMatch('தண்ணி எனக்கு', 'ta', phrases)?.phrase.meaningEn).toBe('I want water');
    expect(phraseBankMatch('पानी मुझे', 'hi', phrases)?.phrase.meaningEn).toBe('I want water');
  });
  it('a different request never matches ("go outside" is not "water")', () => {
    expect(phraseBankMatch('I want to go outside now please', 'en', phrases)?.phrase.meaningEn).not.toBe('I want water');
  });
  it('end to end: spoken as the full phrase, marked as repaired from what was heard', () => {
    const s = freshSpeaker();
    const r = understandText(s, { profileId: s.profileId, heardText: 'i sleep now', localMinutes: AFTERNOON, spokenLang: 'en' });
    expect(r.route).toBe('say');
    expect(r.candidates[0]).toMatchObject({ text: 'I want to sleep now', repairedFrom: 'i sleep now', repairBy: 'phrase' });
    expect(r.candidates[0].phraseId).not.toBeNull();
  });
});

describe('LLM safety: a repair may add grammar and politeness, nothing else', () => {
  it('accepts a polite, complete sentence with the same meaning', () => {
    expect(validateRepair('coffee me', 'Could you please give me some coffee?', 'en').ok).toBe(true);
    expect(validateRepair('i sleep now', 'I want to sleep now.', 'en').ok).toBe(true);
  });
  it('rejects added names, numbers, times, symptoms, facts and long sentences', () => {
    expect(validateRepair('coffee me', 'Lakshmi, please give me coffee.', 'en')).toMatchObject({ ok: false });
    expect(validateRepair('coffee me', 'Please give me 2 coffees.', 'en')).toMatchObject({ ok: false });
    expect(validateRepair('coffee me', 'Please give me coffee now.', 'en')).toMatchObject({ ok: false });
    expect(validateRepair('tired', 'I am tired and I have a headache.', 'en')).toMatchObject({ ok: false });
    expect(validateRepair('coffee me', 'Please give me hot coffee with sugar.', 'en')).toMatchObject({ ok: false });
    expect(validateRepair('coffee me', 'I would like you to please give me a cup of coffee now if you can.', 'en')).toMatchObject({
      ok: false,
    });
  });
  it('medical content: grammar only', () => {
    expect(validateRepair('chest pain', 'I have chest pain.', 'en').ok).toBe(true);
    expect(validateRepair('chest pain', 'Please call the doctor, I have chest pain.', 'en')).toMatchObject({ ok: false });
    expect(validateRepair('medicine me', 'Please give me my medicine.', 'en')).toMatchObject({ ok: false });
  });
  it('Tamil / Hindi: same checks in the heard language', () => {
    expect(validateRepair('காபி எனக்கு', 'எனக்கு காபி கொடுங்க', 'ta').ok).toBe(true);
    expect(validateRepair('காபி எனக்கு', 'எனக்கு சூடான காபி கொடுங்க', 'ta')).toMatchObject({ ok: false });
    expect(validateRepair('चाय मुझे', 'कृपया मुझे चाय दीजिए', 'hi').ok).toBe(true);
    expect(validateRepair('चाय मुझे', 'कृपया मुझे दो कप चाय दीजिए', 'hi')).toMatchObject({ ok: false });
  });
  it('a translation for another listener may not add numbers or run long', () => {
    expect(
      acceptLlmRepair('காபி எனக்கு', 'ta', 'en', {
        heardLanguage: 'எனக்கு காபி கொடுங்க',
        listenerLanguage: 'Please give me coffee.',
        english: 'Please give me coffee.',
      }),
    ).toMatchObject({ ok: true, sentence: 'Please give me coffee.' });
    expect(
      acceptLlmRepair('காபி எனக்கு', 'ta', 'en', {
        heardLanguage: 'எனக்கு காபி கொடுங்க',
        listenerLanguage: 'Please give me 2 coffees.',
        english: 'Please give me 2 coffees.',
      }),
    ).toMatchObject({ ok: false });
  });
});

describe('LLM repair in the pipeline', () => {
  const scripted = (out: Awaited<ReturnType<LlmRepairer>>): LlmRepairer & { calls: number } => {
    const f = Object.assign(
      async () => {
        f.calls++;
        return out;
      },
      { calls: 0 },
    );
    return f;
  };
  it('a safe rewrite is spoken', async () => {
    const s = freshSpeaker();
    const repairer = scripted({
      heardLanguage: 'Could you please open the window?',
      listenerLanguage: 'Could you please open the window?',
      english: 'Could you please open the window?',
    });
    const r = await understand(
      { ...s, repairer },
      { profileId: s.profileId, heardText: 'window open', localMinutes: AFTERNOON, spokenLang: 'en', replyLang: 'en' },
    );
    expect(r.candidates[0]).toMatchObject({ text: 'Could you please open the window?', repairBy: 'ai', repairedFrom: 'window open' });
  });
  it('a rewrite that adds content is refused; the keyless result stands', async () => {
    const s = freshSpeaker();
    const repairer = scripted({
      heardLanguage: 'Lakshmi, please give me hot coffee.',
      listenerLanguage: 'x',
      english: 'Lakshmi, please give me hot coffee.',
    });
    const r = await understand(
      { ...s, repairer },
      { profileId: s.profileId, heardText: 'coffee me', localMinutes: AFTERNOON, spokenLang: 'en', replyLang: 'en' },
    );
    // Keyless result stands (here the everyday "coffee" intent), not the AI's added name and "hot".
    expect(r.candidates[0]).toMatchObject({ text: 'I would like some coffee, please.', repairBy: 'rule' });
  });
  it('the model is not asked when a saved phrase already fits', async () => {
    const s = freshSpeaker();
    const repairer = scripted({ heardLanguage: 'x', listenerLanguage: 'x', english: 'x' });
    const r = await understand(
      { ...s, repairer },
      { profileId: s.profileId, heardText: 'i sleep now', localMinutes: AFTERNOON, spokenLang: 'en' },
    );
    expect(r.candidates[0].repairBy).toBe('phrase');
    expect(repairer.calls).toBe(0);
  });
});

describe('✓ saves the repaired sentence as the speaker’s phrase', () => {
  it('with the heard text as its speech form, so it is found next time', () => {
    const s = freshSpeaker();
    const r = understandText(s, { profileId: s.profileId, heardText: 'blanket me', localMinutes: AFTERNOON, spokenLang: 'en' });
    const c = r.candidates[0];
    expect(c.text).toBe('Please give me a blanket.');
    const fb = applyFeedback(s, {
      utteranceId: r.utteranceId,
      phraseId: null,
      outcome: 'confirmed',
      freeText: { en: c.meaningEn, native: c.texts.en },
    });
    const saved = s.repo.listPhrases(s.profileId).find((p) => p.id === fb.phraseId)!;
    expect(saved.meaningEn).toBe('Please give me a blanket.');
    expect(saved.variants.map((v) => v.heardText)).toContain('blanket me');
    const again = understandText(s, { profileId: s.profileId, heardText: 'blanket me', localMinutes: AFTERNOON, spokenLang: 'en' });
    expect(again.candidates[0].phraseId).toBe(saved.id);
  });
});

import { validatePolish } from '../src/repair';

describe('caregiver summary polish never adds content', () => {
  const t = 'Murugan reported head pain, 8 out of 10, getting worse, at 8:42 pm. Murugan says it is an emergency.';
  it('accepts reworded text with the same facts', () => {
    expect(
      validatePolish(t, 'Murugan has head pain, 8 out of 10, and it is getting worse (at 8:42 pm). Murugan says it is an emergency.', 'en')
        .ok,
    ).toBe(true);
  });
  it('rejects an added symptom, number or advice', () => {
    expect(
      validatePolish(t, 'Murugan reported head pain and vomiting, 8 out of 10, getting worse, at 8:42 pm. It is an emergency.', 'en'),
    ).toMatchObject({ ok: false });
    expect(
      validatePolish(t, 'Murugan reported head pain, 9 out of 10, getting worse, at 8:42 pm. Murugan says it is an emergency.', 'en'),
    ).toMatchObject({ ok: false });
    expect(
      validatePolish(
        t,
        'Murugan reported head pain, 8 out of 10, getting worse, at 8:42 pm. Please take him to hospital immediately.',
        'en',
      ),
    ).toMatchObject({ ok: false });
  });
});
