import { describe, expect, it } from 'vitest';
import { fuse, FUSION, isMedical } from '../src/decoder/fuse';
import { freshSpeaker } from './helpers';

const speaker = () => {
  const s = freshSpeaker();
  return { ...s, phrases: s.repo.listPhrases(s.profileId) };
};

describe('fusion math', () => {
  it('LLM candidate matching a phonetic candidate: 0.6·llm + 0.4·phonetic', () => {
    const s = speaker();
    const [c] = fuse(
      [{ textEn: 'I want water', textReply: '', phraseId: s.ids.water, confidence: 0.9 }],
      [{ phraseId: s.ids.water, confidence: 0.5 }],
      s.phrases,
    );
    expect(c.confidence).toBeCloseTo(0.6 * 0.9 + 0.4 * 0.5, 3);
    expect(c.freeText).toBe(false);
  });

  it('free-text sentence: 0.85·llm and marked freeText', () => {
    const s = speaker();
    const [c] = fuse(
      [{ textEn: 'Tell Karthik to bring my glasses', textReply: 'கார்த்திக்கை என் கண்ணாடி கொண்டு வரச் சொல்லுங்க', phraseId: null, confidence: 0.8 }],
      [],
      s.phrases,
    );
    expect(c.confidence).toBeCloseTo(0.68, 3);
    expect(c.freeText).toBe(true);
    expect(c.textReply).toContain('கண்ணாடி');
  });

  it('phonetic candidates the LLM ignored keep 0.4·phonetic; result is sorted and capped at 3', () => {
    const s = speaker();
    const out = fuse(
      [{ textEn: 'I want water', textReply: '', phraseId: s.ids.water, confidence: 0.9 }],
      [
        { phraseId: s.ids.water, confidence: 0.6 },
        { phraseId: s.ids.tv, confidence: 0.3 },
        { phraseId: s.ids.fan, confidence: 0.2 },
        { phraseId: s.ids.sit, confidence: 0.1 },
      ],
      s.phrases,
    );
    expect(out.map((c) => c.phraseId)).toEqual([s.ids.water, s.ids.tv, s.ids.fan]);
    expect(out[1].confidence).toBeCloseTo(0.12, 3);
  });

  it('a phrase-bank match with no phonetic support gets only the LLM share', () => {
    const s = speaker();
    const [c] = fuse([{ textEn: 'Turn on the fan', textReply: '', phraseId: s.ids.fan, confidence: 1 }], [], s.phrases);
    expect(c.confidence).toBeCloseTo(0.6, 3);
  });
});

describe('medical safety cap', () => {
  it('caps pain / medicine / dose / breathing / body-part candidates at 0.79', () => {
    const s = speaker();
    const out = fuse(
      [
        { textEn: 'I need my medicine', textReply: '', phraseId: s.ids.medicine, confidence: 1 },
        { textEn: 'My chest feels tight', textReply: '', phraseId: null, confidence: 1 },
        { textEn: 'Give me two more tablets', textReply: '', phraseId: null, confidence: 1 },
      ],
      [{ phraseId: s.ids.medicine, confidence: 1 }],
      s.phrases,
    );
    for (const c of out) {
      expect(c.confidence).toBeLessThanOrEqual(FUSION.MEDICAL_CAP);
      expect(c.medicalCapped).toBe(true);
    }
  });

  it('does not cap everyday requests', () => {
    const s = speaker();
    const [c] = fuse(
      [{ textEn: 'I want water', textReply: '', phraseId: s.ids.water, confidence: 1 }],
      [{ phraseId: s.ids.water, confidence: 1 }],
      s.phrases,
    );
    expect(c.confidence).toBe(1);
    expect(c.medicalCapped).toBe(false);
  });

  it('recognises medical wording as whole words only', () => {
    expect(isMedical('I am in pain')).toBe(true);
    expect(isMedical("I can't breathe")).toBe(true);
    expect(isMedical('my BP tablet')).toBe(true);
    expect(isMedical('Paint the wall')).toBe(false);
    expect(isMedical('Turn on the TV')).toBe(false);
  });
});
