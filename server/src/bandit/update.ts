import type { Outcome } from '../decoder/types.js';
import { GLOBAL_KEY } from './context.js';
import { freshArm, type Arm, type ArmStore } from './store.js';

export const UPDATE = {
  /** Forgetting factor applied to old evidence before each update (speech changes as patients recover). */
  DECAY: 0.98,
  /** Shown-but-not-chosen when the user picked another card. */
  SOFT_NEGATIVE: 0.25,
} as const;

/** Reward for the phrase the feedback is about. null = no learning signal (e.g. auto-spoken, no tap). */
export function rewardFor(outcome: Outcome, rankShown: number | null): number | null {
  switch (outcome) {
    case 'confirmed':
      return 1;
    case 'picked':
      return rankShown === null || rankShown <= 1 ? 1 : 0.5;
    case 'rejected':
    case 'retry':
      return 0;
    default:
      return null;
  }
}

/** Moves an arm's evidence back toward the prior (old evidence counts less as speech changes). */
export function decay(arm: Arm): Arm {
  return {
    ...arm,
    alpha: 1 + (arm.alpha - 1) * UPDATE.DECAY,
    beta: 1 + (arm.beta - 1) * UPDATE.DECAY,
  };
}

function load(store: ArmStore, profileId: number, phraseId: number, key: string): Arm {
  return store.get(profileId, phraseId, key) ?? freshArm(profileId, phraseId, key);
}

/** Bernoulli-style update of the context arm and the phrase's global arm: α += r, β += 1 − r. */
export function applyReward(store: ArmStore, profileId: number, phraseId: number, contextKey: string, reward: number): void {
  const keys = contextKey === GLOBAL_KEY ? [GLOBAL_KEY] : [contextKey, GLOBAL_KEY];
  for (const key of keys) {
    const arm = decay(load(store, profileId, phraseId, key));
    store.put({ ...arm, alpha: arm.alpha + reward, beta: arm.beta + (1 - reward), pulls: arm.pulls + 1 });
  }
}

/** Soft negative for a card that was shown but passed over: β += 0.25 (no pull counted). */
export function applySoftNegative(store: ArmStore, profileId: number, phraseId: number, contextKey: string): void {
  const keys = contextKey === GLOBAL_KEY ? [GLOBAL_KEY] : [contextKey, GLOBAL_KEY];
  for (const key of keys) {
    const arm = load(store, profileId, phraseId, key);
    store.put({ ...arm, beta: arm.beta + UPDATE.SOFT_NEGATIVE });
  }
}
