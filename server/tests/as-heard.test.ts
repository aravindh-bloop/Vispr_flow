import { describe, expect, it } from 'vitest';
import { asHeardCandidate, clearSpeech, routeAsHeard } from '../src/understand';

describe('say what I heard', () => {
  it('speaks a clear sentence that matches no saved phrase', () => {
    expect(routeAsHeard('retry', 0.2, 'நான் சாப்பிட போகிறேன்', false)).toBe(true);
    expect(routeAsHeard('retry', 0.1, 'I am going to eat now', false)).toBe(true);
  });
  it('a confident phrase match still wins', () => {
    expect(routeAsHeard('speak', 0.9, 'I want water', false)).toBe(false);
    expect(routeAsHeard('pick', 0.82, 'I want some water please', false)).toBe(false);
  });
  it('a full sentence beats an unsure phrase guess; a short slurred sound still asks with cards', () => {
    expect(routeAsHeard('pick', 0.52, 'please open the window now', false)).toBe(true);
    expect(routeAsHeard('pick', 0.6, 'thanni', false)).toBe(false);
  });
  it('a fairly good phrase match inside a misheard sentence shows cards, not the garbled words', () => {
    expect(routeAsHeard('pick', 0.59, 'वजे पानी चाहीे', false)).toBe(false);
  });
  it('never replaces an emergency', () => {
    expect(routeAsHeard('retry', 0.2, 'my chest is hurting a lot', true)).toBe(false);
  });
  it('noise and fillers are not spoken', () => {
    expect(clearSpeech('uh')).toBe(false);
    expect(clearSpeech('hmm mm')).toBe(false);
    expect(clearSpeech('ah ah ah ah')).toBe(false);
    expect(clearSpeech('...')).toBe(false);
    expect(clearSpeech('வணக்கம்')).toBe(true);
  });
  it('the heard candidate carries the text in the spoken language', () => {
    const c = asHeardCandidate(' मैं खाना खाने जा रहा हूँ ', 'hi');
    expect(c).toMatchObject({ phraseId: null, asHeard: true, freeText: true, text: 'मैं खाना खाने जा रहा हूँ' });
    expect(c.texts.hi).toBe('मैं खाना खाने जा रहा हूँ');
  });
});

import { understandText } from '../src/understand';
import { AFTERNOON, freshSpeaker } from './helpers';

describe('whole phrases in any language', () => {
  it('a phrase said word for word is spoken, even when similar phrases split the confidence', () => {
    const s = freshSpeaker();
    const r = understandText(s, { profileId: s.profileId, heardText: 'I need the toilet.', localMinutes: AFTERNOON, spokenLang: 'en' });
    expect(r.route).toBe('speak');
    expect(r.candidates[0].meaningEn).toBe('I need the toilet');
  });
  it('a Tamil speaker can say a phrase in Hindi', () => {
    const s = freshSpeaker();
    const r = understandText(s, { profileId: s.profileId, heardText: 'पानी चाहिए', localMinutes: AFTERNOON, spokenLang: 'hi' });
    expect(r.candidates[0].meaningEn).toBe('I want water');
  });
  it('a Hindi pain word puts "I am in pain" first and raises the emergency', () => {
    const s = freshSpeaker();
    const r = understandText(s, { profileId: s.profileId, heardText: 'मुझे दर्द हो रहा है', localMinutes: AFTERNOON, spokenLang: 'hi' });
    expect(r.emergency).toBe(true);
    expect(r.candidates[0].meaningEn).toBe('I am in pain');
  });
});
