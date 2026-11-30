import { describe, expect, it } from 'vitest';
import { mulberry32, sampleBeta } from '../src/bandit/rng';
import { MemoryArmStore } from '../src/bandit/store';
import { posterior, thompsonRank } from '../src/bandit/thompson';
import { applyReward } from '../src/bandit/update';
import { contextKey, timeBucket } from '../src/bandit/context';
import { decode } from '../src/decoder/phonetic';
import { AFTERNOON, LUNCH, freshSpeaker } from './helpers';

describe('Beta sampler', () => {
  it('mean of 10,000 Beta(8,2) samples is 0.8 ± 0.02', () => {
    const rng = mulberry32(42);
    let sum = 0;
    for (let i = 0; i < 10_000; i++) sum += sampleBeta(8, 2, rng);
    expect(sum / 10_000).toBeGreaterThan(0.78);
    expect(sum / 10_000).toBeLessThan(0.82);
  });
  it('handles shape < 1', () => {
    const rng = mulberry32(7);
    let sum = 0;
    for (let i = 0; i < 10_000; i++) sum += sampleBeta(0.5, 0.5, rng);
    expect(sum / 10_000).toBeCloseTo(0.5, 1);
  });
});

describe('context key', () => {
  const routine = [
    { type: 'meal', time: '13:00' },
    { type: 'medicine', time: '08:00' },
  ];
  it('buckets time with med/meal priority', () => {
    expect(timeBucket({ localMinutes: 8 * 60 + 30, routine })).toBe('med');
    expect(timeBucket({ localMinutes: 9 * 60 + 30, routine })).toBe('morning');
    expect(timeBucket({ localMinutes: LUNCH + 40, routine })).toBe('meal');
    expect(timeBucket({ localMinutes: 19 * 60, routine })).toBe('evening');
    expect(timeBucket({ localMinutes: 2 * 60, routine })).toBe('night');
  });
  it('builds time|question|similarity keys', () => {
    expect(contextKey({ localMinutes: LUNCH, routine }, 0.8)).toBe('meal|noq|high');
    expect(contextKey({ localMinutes: LUNCH, routine, lastListenerText: 'Are you hungry?' }, 0.6)).toBe('meal|q|mid');
  });
});

describe('Thompson ranking', () => {
  it('after 5 rewards for water in meal|noq|high, water ranks first for a mid-similarity input at mealtime', () => {
    const arms = new MemoryArmStore();
    for (let i = 0; i < 5; i++) applyReward(arms, 1, 101, 'meal|noq|high', 1);
    const rng = mulberry32(3);
    let first = 0;
    for (let t = 0; t < 500; t++) {
      const ranked = thompsonRank(
        arms,
        1,
        [
          { phraseId: 102, similarity: 0.6, prior: 1.2, contextKey: 'meal|noq|mid' }, // food, equally plausible, never confirmed
          { phraseId: 101, similarity: 0.6, prior: 1.2, contextKey: 'meal|noq|mid' }, // water
        ],
        rng,
      );
      if (ranked[0].phraseId === 101) first++;
    }
    // Learned via the global arm (the mid bucket itself has no pulls yet); still explores sometimes.
    expect(first / 500).toBeGreaterThan(0.7);
  });

  it('same, end to end through the decoder', () => {
    const s = freshSpeaker(11);
    for (let i = 0; i < 5; i++) applyReward(s.arms, s.profileId, s.ids.water, 'meal|noq|high', 1);
    const phrases = s.repo.listPhrases(s.profileId);
    let first = 0;
    for (let t = 0; t < 200; t++) {
      const r = decode({
        heardText: 'aani vae',
        phrases,
        ctx: { localMinutes: LUNCH, routine: [{ type: 'meal', time: '13:00' }] },
        profileId: s.profileId,
        arms: s.arms,
        rng: s.rng,
      });
      if (r.candidates[0].phraseId === s.ids.water) first++;
    }
    expect(first / 200).toBeGreaterThan(0.75);
  });

  it('explores: a new arm beats a Beta(2,8) arm at equal similarity in ≥ 30% of 1,000 trials', () => {
    const arms = new MemoryArmStore();
    arms.put({ profileId: 1, phraseId: 1, contextKey: 'day|noq|mid', alpha: 2, beta: 8, pulls: 8 });
    const rng = mulberry32(99);
    let newFirst = 0;
    for (let t = 0; t < 1000; t++) {
      const ranked = thompsonRank(
        arms,
        1,
        [
          { phraseId: 1, similarity: 0.6, prior: 1, contextKey: 'day|noq|mid' },
          { phraseId: 2, similarity: 0.6, prior: 1, contextKey: 'day|noq|mid' },
        ],
        rng,
      );
      if (ranked[0].phraseId === 2) newFirst++;
    }
    expect(newFirst / 1000).toBeGreaterThanOrEqual(0.3);
  });

  it('auto-speak never comes from a sampled θ: route and confidences are identical across RNG seeds', () => {
    const s = freshSpeaker();
    // Make one arm look great in a single lucky sample but only average on the mean.
    s.arms.put({ profileId: s.profileId, phraseId: s.ids.water, contextKey: '*', alpha: 1.2, beta: 1.2, pulls: 1 });
    const phrases = s.repo.listPhrases(s.profileId);
    const ctx = { localMinutes: AFTERNOON, routine: [] };
    const runs = Array.from({ length: 300 }, (_, seed) =>
      decode({ heardText: 'thanni venum', phrases, ctx, profileId: s.profileId, arms: s.arms, rng: mulberry32(seed) }),
    );
    const routes = new Set(runs.map((r) => r.route));
    expect(routes.size).toBe(1);
    expect(routes.has('speak')).toBe(false); // never confirmed → never auto-spoken
    expect(new Set(runs.map((r) => r.topConfidence)).size).toBe(1);
    // …while the card order does vary: that's the exploration.
    expect(new Set(runs.map((r) => r.candidates.map((c) => c.phraseId).join(','))).size).toBeGreaterThan(1);
  });

  it('card 1 is always the best-known answer; exploration only reorders cards 2–3', () => {
    const s = freshSpeaker();
    const phrases = s.repo.listPhrases(s.profileId);
    const runs = Array.from({ length: 300 }, (_, seed) =>
      decode({
        heardText: 'saapaa',
        phrases,
        ctx: { localMinutes: AFTERNOON, routine: [] },
        profileId: s.profileId,
        arms: s.arms,
        rng: mulberry32(seed),
      }),
    );
    expect(new Set(runs.map((r) => r.candidates[0].phraseId)).size).toBe(1);
    expect(
      new Set(
        runs.map((r) =>
          r.candidates
            .slice(1)
            .map((c) => c.phraseId)
            .join(),
        ),
      ).size,
    ).toBeGreaterThan(1);
  });

  it('full-Thompson mode (simulation only) does explore card 1', () => {
    const s = freshSpeaker();
    const phrases = s.repo.listPhrases(s.profileId);
    const firsts = new Set(
      Array.from(
        { length: 300 },
        (_, seed) =>
          decode({
            heardText: 'saapaa',
            phrases,
            ctx: { localMinutes: AFTERNOON, routine: [] },
            profileId: s.profileId,
            arms: s.arms,
            rng: mulberry32(seed),
            exploration: 'full',
          }).candidates[0].phraseId,
      ),
    );
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('when the route is speak, the spoken card is the highest-confidence one, not a sampled one', () => {
    const s = freshSpeaker();
    for (let i = 0; i < 6; i++) applyReward(s.arms, s.profileId, s.ids.water, 'day|noq|high', 1);
    const phrases = s.repo.listPhrases(s.profileId);
    for (let seed = 0; seed < 100; seed++) {
      const r = decode({
        heardText: 'thanni venum',
        phrases,
        ctx: { localMinutes: AFTERNOON, routine: [] },
        profileId: s.profileId,
        arms: s.arms,
        rng: mulberry32(seed),
      });
      expect(r.route).toBe('speak');
      expect(r.candidates[0].phraseId).toBe(s.ids.water);
    }
  });

  it('emergency keyword forces the emergency phrase to card 1, even when its arm looks bad', () => {
    const s = freshSpeaker();
    // Push "help" down hard so sampling alone would bury it.
    for (let i = 0; i < 20; i++) applyReward(s.arms, s.profileId, s.ids.help, '*', 0);
    const phrases = s.repo.listPhrases(s.profileId);
    for (let seed = 0; seed < 100; seed++) {
      const r = decode({
        heardText: 'udhavi venu',
        phrases,
        ctx: { localMinutes: AFTERNOON, routine: [] },
        profileId: s.profileId,
        arms: s.arms,
        rng: mulberry32(seed),
      });
      expect(r.emergency).toBe(true);
      expect(r.candidates[0].phraseId).toBe(s.ids.help);
    }
  });

  it('regression: exact Tamil "I can\'t breathe" is card 1, never "medicine" above it', () => {
    // Reproduces the live failure: demo speaker's medicine arm carries confirmed evidence.
    const s = freshSpeaker();
    s.arms.put({ profileId: s.profileId, phraseId: s.ids.medicine, contextKey: '*', alpha: 5, beta: 1, pulls: 4 });
    const phrases = s.repo.listPhrases(s.profileId);
    for (let seed = 0; seed < 300; seed++) {
      const r = decode({
        heardText: 'மூச்சு விட முடியல',
        phrases,
        ctx: { localMinutes: AFTERNOON, routine: [] },
        profileId: s.profileId,
        arms: s.arms,
        rng: mulberry32(seed),
      });
      expect(r.candidates[0].phraseId).toBe(s.ids.breathe);
      expect(r.emergency).toBe(true);
    }
  });

  it('an emergency phrase at ≥ 0.35 confidence goes to card 1 without any keyword', () => {
    const s = freshSpeaker();
    const phrases = s.repo.listPhrases(s.profileId);
    const r = decode({
      heardText: 'keele vilunten',
      phrases,
      ctx: { localMinutes: AFTERNOON, routine: [] },
      profileId: s.profileId,
      arms: s.arms,
      rng: s.rng,
    });
    const fell = r.candidates.find((c) => c.phraseId === s.ids.fell);
    expect(fell && fell.confidence).toBeGreaterThanOrEqual(0.35);
    expect(r.candidates[0].phraseId).toBe(s.ids.fell);
    expect(r.emergency).toBe(true);
  });
});

describe('updates', () => {
  it('decay keeps alpha + beta bounded (< 60) after 100 updates', () => {
    const arms = new MemoryArmStore();
    for (let i = 0; i < 100; i++) applyReward(arms, 1, 1, 'day|noq|high', i % 3 === 0 ? 0 : 1);
    const a = arms.get(1, 1, 'day|noq|high')!;
    expect(a.alpha + a.beta).toBeLessThan(60);
    expect(a.pulls).toBe(100);
  });

  it('updates both the context arm and the global arm', () => {
    const arms = new MemoryArmStore();
    applyReward(arms, 1, 1, 'meal|noq|high', 1);
    expect(arms.get(1, 1, 'meal|noq|high')!.alpha).toBeCloseTo(2);
    expect(arms.get(1, 1, '*')!.alpha).toBeCloseTo(2);
  });

  it('context arms with few pulls blend in half the global arm', () => {
    const arms = new MemoryArmStore();
    arms.put({ profileId: 1, phraseId: 1, contextKey: '*', alpha: 9, beta: 1, pulls: 8 });
    const p = posterior(arms, 1, 1, 'night|noq|mid');
    expect(p.alpha).toBeCloseTo(1 + 4.5);
    expect(p.beta).toBeCloseTo(1 + 0.5);
  });
});
