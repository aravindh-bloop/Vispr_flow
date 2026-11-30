import { describe, expect, it } from 'vitest';
import { describeDraft, parseProfileSpeech } from '../src/setup-parser';

describe('setup speech parser', () => {
  it('parses the reference caregiver sentence', () => {
    const d = parseProfileSpeech('His name is Murugan, wife Lakshmi, son Karthik, speaks Tamil and English, lunch at 1, BP tablet at 8.');
    expect(d.name).toBe('Murugan');
    expect(d.family).toEqual([
      { name: 'Lakshmi', relation: 'wife' },
      { name: 'Karthik', relation: 'son' },
    ]);
    expect(d.languages).toEqual(['ta', 'en']);
    expect(d.routine).toContainEqual({ type: 'meal', label: 'Lunch', time: '13:00' });
    expect(d.routine).toContainEqual({ type: 'medicine', name: 'BP tablet', time: '08:00' });
    expect(describeDraft(d)).toBe('Murugan. Family: Lakshmi, Karthik. Tamil and English. Lunch 1 pm, BP tablet 8 am. Is this right?');
  });

  it('handles lowercase Whisper output, am/pm, minutes and "is"', () => {
    const d = parseProfileSpeech(
      'her name is meena. her daughter is priya. she speaks hindi. dinner at 8:30, insulin at 9 pm, breakfast 7 am',
    );
    expect(d.name).toBe('Meena');
    expect(d.family).toEqual([{ name: 'Priya', relation: 'daughter' }]);
    expect(d.languages).toEqual(['hi']);
    expect(d.routine).toContainEqual({ type: 'meal', label: 'Dinner', time: '20:30' });
    expect(d.routine).toContainEqual({ type: 'meal', label: 'Breakfast', time: '07:00' });
    expect(d.routine).toContainEqual({ type: 'medicine', name: 'insulin', time: '21:00' });
  });

  it('understands Tamil words for family, language and times', () => {
    const d = parseProfileSpeech('பெயர் முருகன். மனைவி லட்சுமி. தமிழ் பேசுவார். மதியம் 1 மணி. மாத்திரை 8 மணி');
    expect(d.name).toBe('முருகன்');
    expect(d.family).toEqual([{ name: 'லட்சுமி', relation: 'wife' }]);
    expect(d.languages).toEqual(['ta']);
    expect(d.routine).toContainEqual({ type: 'meal', label: 'Lunch', time: '13:00' });
    expect(d.routine).toContainEqual({ type: 'medicine', name: 'மாத்திரை', time: '08:00' });
  });

  it('returns an empty draft for unrelated speech instead of guessing', () => {
    const d = parseProfileSpeech('hello hello testing');
    expect(d).toEqual({ name: null, family: [], languages: [], routine: [] });
  });
});
