/**
 * Contextual multi-armed bandit with Thompson sampling — how Vispr Flow adapts to each speaker.
 *
 * | RL term   | In Vispr Flow                                                              |
 * |-----------|----------------------------------------------------------------------------|
 * | Agent     | the candidate ranker                                                       |
 * | Context   | time-of-day bucket × listener-question flag × phonetic-similarity bucket   |
 * | Arms      | each phrase that can be offered                                            |
 * | Reward    | 1 confirmed / picked 1st card · 0.5 picked 2nd–3rd · 0 rejected / retry     |
 * | Policy    | Thompson sampling over Beta posteriors                                     |
 * | Update    | online, right after each feedback event (with forgetting)                  |
 *
 * Phonetics says how *similar* a sound is to a phrase; the bandit learns how *reliable* that
 * match is for this speaker in this context.
 *
 * Safe exploration (see decoder/phonetic.ts): card 1 is always the best-known answer, scored with the
 * posterior mean (meanScore); thompsonRank() only orders the alternative cards 2–3. The speak/pick/retry
 * decision also uses posterior means, so exploration never changes what gets spoken.
 */
import { GLOBAL_KEY } from './context.js';
import { sampleBeta, type Rng } from './rng.js';
import { freshArm, type ArmStore } from './store.js';

export const BANDIT = {
  /** Context arms with fewer pulls borrow strength from the phrase's global arm. */
  BLEND_BELOW_PULLS: 5,
  GLOBAL_BLEND: 0.5,
  /** Candidates (by similarity) the bandit considers. */
  TOP_K: 8,
} as const;

export type Posterior = { alpha: number; beta: number; mean: number; pulls: number };

/** Beta posterior for a phrase in a context, blended with its global arm when the context has little data. */
export function posterior(store: ArmStore, profileId: number, phraseId: number, contextKey: string): Posterior {
  const ctx = store.get(profileId, phraseId, contextKey) ?? freshArm(profileId, phraseId, contextKey);
  let { alpha, beta } = ctx;
  if (ctx.pulls < BANDIT.BLEND_BELOW_PULLS) {
    const glob = store.get(profileId, phraseId, GLOBAL_KEY) ?? freshArm(profileId, phraseId, GLOBAL_KEY);
    alpha += BANDIT.GLOBAL_BLEND * glob.alpha;
    beta += BANDIT.GLOBAL_BLEND * glob.beta;
  }
  return { alpha, beta, mean: alpha / (alpha + beta), pulls: ctx.pulls };
}

export type BanditInput = { phraseId: number; similarity: number; prior: number; contextKey: string };
export type BanditScored<T extends BanditInput> = T & {
  posterior: Posterior;
  theta: number;
  /** Ranking score with the sampled θ (explore/exploit). */
  score: number;
  /** Same score with the posterior mean — deterministic, used for confidence. */
  meanScore: number;
};

/** score = similarity · contextPrior · (0.5 + θ) */
export function banditScore(similarity: number, prior: number, theta: number): number {
  return similarity * prior * (0.5 + theta);
}

/** Thompson step: sample θ ~ Beta(α, β) per candidate and rank by sampled score. */
export function thompsonRank<T extends BanditInput>(store: ArmStore, profileId: number, candidates: T[], rng: Rng): BanditScored<T>[] {
  return candidates
    .map((c) => {
      const post = posterior(store, profileId, c.phraseId, c.contextKey);
      const theta = sampleBeta(post.alpha, post.beta, rng);
      return {
        ...c,
        posterior: post,
        theta,
        score: banditScore(c.similarity, c.prior, theta),
        meanScore: banditScore(c.similarity, c.prior, post.mean),
      };
    })
    .sort((a, b) => b.score - a.score);
}
