/**
 * Online learning from speaker/caregiver feedback.
 * - Variant learning (Phase 2): every confirmed heard form is stored as a slurred variant of the phrase.
 * - Ranking reliability (Phase 2B): Thompson-bandit arm updates replace the old fixed ±weight arithmetic.
 */
import { contextPrefix, withSimBucket } from './bandit/context.js';
import type { ArmStore } from './bandit/store.js';
import { applyReward, applySoftNegative, rewardFor } from './bandit/update.js';
import { similarity } from './decoder/distance.js';
import { toPhonetic } from './decoder/transliterate.js';
import type { Outcome, PhraseRecord, Repo } from './decoder/types.js';

export type LearningDeps = { repo: Repo; arms: ArmStore };

export const LEARNING = {
  /** A rejected heard form counts against the closest variant if at least this similar. */
  REJECT_MATCH_MIN: 0.8,
  REJECTS_TO_FORGET: 2,
  /** Corrected text this similar to an existing phrase reuses it instead of creating a new one. */
  CORRECTION_MATCH_MIN: 0.85,
} as const;

export class FeedbackError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404,
  ) {
    super(message);
  }
}

/** Store the heard form as a variant of the phrase (or bump the existing identical one). */
export function learnVariant(repo: Repo, phrase: PhraseRecord, heardText: string, source = 'confirmed'): void {
  const phonetic = toPhonetic(heardText);
  if (!phonetic) return;
  const existing = phrase.variants.find((v) => v.phonetic === phonetic);
  if (existing) {
    repo.updateVariant(existing.id, { confirmedCount: existing.confirmedCount + 1 });
    existing.confirmedCount++;
  } else {
    const id = repo.addVariant(phrase.id, heardText.trim(), phonetic, source, 1);
    phrase.variants.push({ id, phraseId: phrase.id, heardText: heardText.trim(), phonetic, source, confirmedCount: 1, rejectedCount: 0 });
  }
}

/** Count a rejection against the closest learned variant; forget variants rejected ≥2× that were never confirmed. */
export function rejectVariant(repo: Repo, phrase: PhraseRecord, heardText: string): void {
  const phonetic = toPhonetic(heardText);
  if (!phonetic) return;
  let best: { id: number; sim: number; confirmed: number; rejected: number } | undefined;
  for (const v of phrase.variants) {
    const s = similarity(phonetic, v.phonetic);
    if (s >= LEARNING.REJECT_MATCH_MIN && (!best || s > best.sim))
      best = { id: v.id, sim: s, confirmed: v.confirmedCount, rejected: v.rejectedCount };
  }
  if (!best) return;
  const rejected = best.rejected + 1;
  if (rejected >= LEARNING.REJECTS_TO_FORGET && best.confirmed === 0) repo.deleteVariant(best.id);
  else repo.updateVariant(best.id, { rejectedCount: rejected });
}

function scriptLang(text: string): string {
  if (/[஀-௿]/.test(text)) return 'ta';
  if (/[ऀ-ॿ]/.test(text)) return 'hi';
  return 'en';
}

/** The saved phrase whose meaning or native text sounds like the text, if close enough to be the same phrase. */
function closestPhrase(phrases: PhraseRecord[], text: string): PhraseRecord | undefined {
  const target = toPhonetic(text);
  let best: { p: PhraseRecord; s: number } | undefined;
  for (const p of phrases) {
    for (const t of [p.meaningEn, p.textNative ?? '']) {
      const s = t ? similarity(target, toPhonetic(t)) : 0;
      if (!best || s > best.s) best = { p, s };
    }
  }
  return best && best.s >= LEARNING.CORRECTION_MATCH_MIN ? best.p : undefined;
}

/**
 * Find the phrase the corrected text refers to, or create it (category "custom").
 * `nativeText` (e.g. the AI decoder's Tamil rendering) is stored as the phrase's native text when given.
 */
export function findOrCreatePhrase(repo: Repo, profileId: number, correctedText: string, nativeText?: string): PhraseRecord {
  const existing = closestPhrase(repo.listPhrases(profileId), correctedText);
  if (existing) return existing;
  const native = nativeText?.trim() && scriptLang(nativeText) !== 'en' ? nativeText.trim() : undefined;
  const lang = scriptLang(native ?? correctedText);
  const id = repo.createPhrase({
    profileId,
    meaningEn: correctedText.trim(),
    textNative: native ?? (lang === 'en' ? null : correctedText.trim()),
    lang,
    category: 'custom',
    icon: '💬',
    isEmergency: false,
  });
  const created = repo.listPhrases(profileId).find((p) => p.id === id);
  if (!created) throw new Error(`phrase ${id} was not saved`);
  return created;
}

export type FeedbackInput = {
  utteranceId: number;
  phraseId: number | null;
  outcome: Outcome;
  correctedText?: string;
  /** Confirming/picking an AI free-text candidate: saved as a new custom phrase so the keyless decoder finds it next time. */
  freeText?: { en: string; native?: string };
  /** 1-based card position the speaker chose, as shown on screen (used when the server has no event for it, e.g. free text). */
  rank?: number;
};
export type FeedbackResult = { ok: true; learned: boolean; phraseId: number | null; reward: number | null };

/** Everything one feedback call works with: the utterance, the cards shown then, and how to reward a phrase. */
type FeedbackCtx = {
  deps: LearningDeps;
  input: FeedbackInput;
  u: NonNullable<ReturnType<Repo['getUtterance']>>;
  events: ReturnType<Repo['getBanditEvents']>;
  phraseById: (id: number | null | undefined) => PhraseRecord | undefined;
  /** Bandit reward for a phrase, in the context it was shown in (or the off-screen context). */
  reward: (phraseId: number, r: number) => void;
};

const NOT_LEARNED: FeedbackResult = { ok: true, learned: false, phraseId: null, reward: null };

/** Card position the speaker chose: confirmed = card 1; picked = the shown rank (or the client's, for free text). */
export function pickedRankOf(input: FeedbackInput, shownRank: number | null): number | null {
  const clientRank = input.rank !== undefined && Number.isInteger(input.rank) && input.rank > 0 ? input.rank : null;
  if (input.outcome === 'confirmed') return 1;
  if (input.outcome === 'picked') return shownRank ?? clientRank;
  return null;
}

/**
 * The phrase learns this speech form and gets reward 1; the cards shown get a soft negative (passed over):
 * 'all' of them (an AI sentence was chosen over every card) or the 'others'.
 */
function teach(c: FeedbackCtx, phrase: PhraseRecord, source: string, passOver: 'all' | 'others'): FeedbackResult {
  learnVariant(c.deps.repo, phrase, c.u.heardText, source);
  c.deps.repo.bumpUseCount(phrase.id);
  for (const e of c.events)
    if (passOver === 'all' || e.phraseId !== phrase.id) applySoftNegative(c.deps.arms, c.u.profileId, e.phraseId, e.contextKey);
  c.reward(phrase.id, 1);
  return { ok: true, learned: true, phraseId: phrase.id, reward: 1 };
}

/** Free-text AI candidate confirmed or picked → new custom phrase with the heard text as its first variant. */
function learnFreeText(c: FeedbackCtx, freeText: { en: string; native?: string }): FeedbackResult {
  const phrase = findOrCreatePhrase(c.deps.repo, c.u.profileId, freeText.en, freeText.native);
  return teach(c, phrase, 'free-text', 'all');
}

/** A typed/tile correction always teaches: this heard text meant that phrase (and, if rejected, not the old one). */
function learnCorrection(c: FeedbackCtx, correctedText: string): FeedbackResult {
  if (c.input.outcome === 'rejected') {
    const rejected = c.phraseById(c.input.phraseId ?? c.u.topPhraseId);
    if (rejected) {
      rejectVariant(c.deps.repo, rejected, c.u.heardText);
      c.reward(rejected.id, 0);
    }
  }
  const phrase = findOrCreatePhrase(c.deps.repo, c.u.profileId, correctedText);
  return teach(c, phrase, 'corrected', 'others');
}

/** ✓ on card 1 or a tapped card: the phrase learns this speech form; reward by the rank it was shown at. */
function learnChoice(c: FeedbackCtx): FeedbackResult {
  const { input, u } = c;
  const phrase = c.phraseById(input.phraseId ?? (input.outcome === 'confirmed' ? u.topPhraseId : null));
  if (!phrase) throw new FeedbackError('phraseId is required and must belong to the profile', 400);
  const ev = c.events.find((e) => e.phraseId === phrase.id);
  const r = (ev ? rewardFor(input.outcome, ev.rankShown) : null) ?? 1;
  learnVariant(c.deps.repo, phrase, u.heardText);
  c.deps.repo.bumpUseCount(phrase.id);
  if (input.outcome === 'picked') {
    for (const e of c.events) if (e.phraseId !== phrase.id) applySoftNegative(c.deps.arms, u.profileId, e.phraseId, e.contextKey);
  }
  c.reward(phrase.id, r);
  return { ok: true, learned: true, phraseId: phrase.id, reward: r };
}

/** ✗: this speech form does not mean that phrase. */
function learnRejection(c: FeedbackCtx): FeedbackResult {
  const phrase = c.phraseById(c.input.phraseId ?? c.u.topPhraseId);
  if (!phrase) return NOT_LEARNED;
  rejectVariant(c.deps.repo, phrase, c.u.heardText);
  c.reward(phrase.id, 0);
  return { ok: true, learned: true, phraseId: phrase.id, reward: 0 };
}

/**
 * Applies the speaker's feedback on an utterance: records the outcome, teaches speech forms (variants) and
 * updates the bandit. Confirm/pick → reward 1 (rank-aware); reject → 0 and the form is unlearned; retry → 0 for
 * card 1; a typed correction or an AI free-text choice creates/teaches that phrase. Auto-spoken without a tap,
 * or an emergency, is recorded but not learned from.
 */
export function applyFeedback(deps: LearningDeps, input: FeedbackInput): FeedbackResult {
  const u = deps.repo.getUtterance(input.utteranceId);
  if (!u) throw new FeedbackError(`utterance ${input.utteranceId} not found`, 404);
  const c = feedbackContext(deps, input, u);
  const shownRank = c.events.find((e) => e.phraseId === input.phraseId)?.rankShown ?? null;
  deps.repo.setUtteranceOutcome(u.id, input.outcome, pickedRankOf(input, shownRank));
  return dispatchFeedback(c);
}

/** Cards shown for the utterance (skipping phrases deleted since) and the reward function for this feedback. */
function feedbackContext(deps: LearningDeps, input: FeedbackInput, u: FeedbackCtx['u']): FeedbackCtx {
  const { repo, arms } = deps;
  const phrases = repo.listPhrases(u.profileId);
  const live = new Set(phrases.map((p) => p.id));
  const events = repo.getBanditEvents(u.id).filter((e) => live.has(e.phraseId));
  const top = events.find((e) => e.rankShown === 1);
  // Key for phrases that weren't on screen: same time/question context, low similarity.
  const offScreenKey = withSimBucket(top?.contextKey ?? `${contextPrefix({ localMinutes: 0, routine: [] })}|low`, 'low');
  return {
    deps,
    input,
    u,
    events,
    phraseById: (id) => phrases.find((p) => p.id === id),
    reward: (phraseId, r) => {
      const ev = events.find((e) => e.phraseId === phraseId);
      applyReward(arms, u.profileId, phraseId, ev?.contextKey ?? offScreenKey, r);
      if (ev) repo.setBanditReward(u.id, phraseId, r);
    },
  };
}

function dispatchFeedback(c: FeedbackCtx): FeedbackResult {
  const { input } = c;
  const chose = input.outcome === 'confirmed' || input.outcome === 'picked';
  if (input.freeText?.en.trim() && chose) return learnFreeText(c, input.freeText);
  if (input.correctedText?.trim()) return learnCorrection(c, input.correctedText);
  if (chose) return learnChoice(c);
  if (input.outcome === 'rejected') return learnRejection(c);
  if (input.outcome === 'retry') return learnRetry(c);
  // spoken_auto with no tap inside the confirm window, or emergency: recorded, not learned from.
  return NOT_LEARNED;
}

/** "Say it again": card 1 was wrong. */
function learnRetry(c: FeedbackCtx): FeedbackResult {
  const top = c.events.find((e) => e.rankShown === 1);
  if (!top) return { ok: true, learned: false, phraseId: null, reward: null };
  c.reward(top.phraseId, 0);
  return { ok: true, learned: true, phraseId: top.phraseId, reward: 0 };
}
