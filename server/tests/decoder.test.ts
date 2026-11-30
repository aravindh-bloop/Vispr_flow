import { describe, expect, it } from 'vitest';
import { decode } from '../src/decoder/phonetic';
import { toPhonetic } from '../src/decoder/transliterate';
import { applyFeedback } from '../src/learning';
import { understandText } from '../src/understand';
import { AFTERNOON, freshSpeaker } from './helpers';

const say = (s: ReturnType<typeof freshSpeaker>, heardText: string, localMinutes = AFTERNOON) =>
  understandText(s, { profileId: s.profileId, heardText, localMinutes });

describe('transliteration', () => {
  it('Tamil script and romanised Tamil meet in the same phonetic string', () => {
    expect(toPhonetic('தண்ணி')).toBe(toPhonetic('thanni'));
    expect(toPhonetic('தண்ணி')).toBe('tani');
  });
  it('handles Devanagari with schwa deletion', () => {
    expect(toPhonetic('पानी')).toBe('pani');
    expect(toPhonetic('दर्द')).toBe(toPhonetic('dard'));
  });
  it('normalises slurred near-equivalents', () => {
    expect(toPhonetic('vizhundhuten')).toBe(toPhonetic('விழுந்துட்டேன்'));
    expect(toPhonetic('Thaanni')).toBe(toPhonetic('dhani'));
  });
});

describe('phonetic decoder', () => {
  it('"tani" with no learned variant → water in top 3, route pick', () => {
    const s = freshSpeaker();
    const r = say(s, 'tani');
    expect(r.candidates.map((c) => c.phraseId)).toContain(s.ids.water);
    expect(r.route).toBe('pick');
  });

  it('"tha nni venu" → water ≥ 0.80 after 2 confirmations of a similar variant', () => {
    const s = freshSpeaker();
    for (let i = 0; i < 2; i++) {
      const u = say(s, 'thanni venu');
      applyFeedback(s, { utteranceId: u.utteranceId, phraseId: s.ids.water, outcome: 'confirmed' });
    }
    const r = say(s, 'tha nni venu');
    expect(r.candidates[0].phraseId).toBe(s.ids.water);
    expect(r.candidates[0].confidence).toBeGreaterThanOrEqual(0.8);
    expect(r.route).toBe('speak');
  });

  it('"vali kai" → emergency', () => {
    const r = say(freshSpeaker(), 'vali kai');
    expect(r.emergency).toBe(true);
  });

  it('Tamil-script emergency keyword in a longer sentence', () => {
    expect(say(freshSpeaker(), 'அம்மா மூச்சு விட முடியல').emergency).toBe(true);
  });

  it('gibberish "brrk zz" → retry', () => {
    const r = say(freshSpeaker(), 'brrk zz');
    expect(r.route).toBe('retry');
    expect(r.emergency).toBe(false);
  });

  it('empty transcript → retry with no candidates', () => {
    const r = say(freshSpeaker(), '  ');
    expect(r.route).toBe('retry');
    expect(r.candidates).toHaveLength(0);
  });

  it('learning: the same slurred input gains confidence after confirming twice', () => {
    const s = freshSpeaker();
    const before = say(s, 'saapaa venu');
    const food = before.candidates.find((c) => c.phraseId === s.ids.food)!;
    expect(food).toBeDefined();
    applyFeedback(s, { utteranceId: before.utteranceId, phraseId: s.ids.food, outcome: 'picked' });
    const mid = say(s, 'saapaa venu');
    applyFeedback(s, { utteranceId: mid.utteranceId, phraseId: s.ids.food, outcome: 'confirmed' });
    const after = say(s, 'saapaa venu');
    expect(after.candidates[0].phraseId).toBe(s.ids.food);
    expect(after.candidates[0].confidence).toBeGreaterThan(food.confidence);
  });

  it('a variant rejected twice and never confirmed is forgotten', () => {
    const s = freshSpeaker();
    const u0 = say(s, 'kola');
    applyFeedback(s, { utteranceId: u0.utteranceId, phraseId: null, outcome: 'picked', correctedText: 'I feel cold' });
    const cold = () => s.repo.listPhrases(s.profileId).find((p) => p.id === s.ids.cold)!;
    const v = cold().variants[0];
    expect(v.confirmedCount).toBe(1);
    // force a never-confirmed variant and reject it twice
    s.repo.updateVariant(v.id, { confirmedCount: 0 });
    for (let i = 0; i < 2; i++) {
      const u = say(s, 'kola');
      applyFeedback(s, { utteranceId: u.utteranceId, phraseId: s.ids.cold, outcome: 'rejected' });
    }
    expect(cold().variants).toHaveLength(0);
  });

  it('a correction to unknown text creates a new phrase with the heard form attached', () => {
    const s = freshSpeaker();
    const u = say(s, 'kaapi');
    const fb = applyFeedback(s, { utteranceId: u.utteranceId, phraseId: null, outcome: 'picked', correctedText: 'I want coffee' });
    const created = s.repo.listPhrases(s.profileId).find((p) => p.id === fb.phraseId)!;
    expect(created.meaningEn).toBe('I want coffee');
    expect(created.variants[0].heardText).toBe('kaapi');
    expect(say(s, 'kaapi').candidates[0].phraseId).toBe(created.id);
  });

  it('listener question boosts yes/no answers', () => {
    const s = freshSpeaker();
    const base = decode({
      heardText: 'aama',
      phrases: s.repo.listPhrases(s.profileId),
      ctx: { localMinutes: AFTERNOON, routine: [] },
      profileId: s.profileId,
      arms: s.arms,
      rng: s.rng,
    });
    const asked = decode({
      heardText: 'aama',
      phrases: s.repo.listPhrases(s.profileId),
      ctx: { localMinutes: AFTERNOON, routine: [], lastListenerText: 'Do you want tea?' },
      profileId: s.profileId,
      arms: s.arms,
      rng: s.rng,
    });
    const yes = (r: typeof base) => r.candidates.find((c) => c.phraseId === s.ids.yes)!.confidence;
    expect(yes(asked)).toBeGreaterThan(yes(base));
  });

  it('decodes 200 phrases in under 50 ms', () => {
    const s = freshSpeaker();
    const base = s.repo.listPhrases(s.profileId);
    const phrases = Array.from({ length: 200 }, (_, i) => {
      const p = base[i % base.length];
      return {
        ...p,
        id: 10_000 + i,
        textNative: `${p.textNative} ${i}`,
        variants: [0, 1, 2].map((k) => ({
          ...p.variants[0],
          id: i * 10 + k,
          phraseId: 10_000 + i,
          heardText: `v${k}`,
          phonetic: toPhonetic(`${p.meaningEn} ${k} ${i}`),
          source: 'seed',
          confirmedCount: 2,
          rejectedCount: 0,
        })),
      };
    });
    const args = {
      heardText: 'tha nni venu please',
      phrases,
      ctx: { localMinutes: AFTERNOON, routine: [] },
      profileId: s.profileId,
      arms: s.arms,
      rng: s.rng,
    };
    decode(args); // warm the form cache, as in a running server
    const t0 = performance.now();
    decode(args);
    expect(performance.now() - t0).toBeLessThan(50);
  });
});
