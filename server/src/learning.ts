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
  constructor(message: string, readonly status: 400 | 404) {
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
    if (s >= LEARNING.REJECT_MATCH_MIN && (!best || s > best.sim)) best = { id: v.id, sim: s, confirmed: v.confirmedCount, rejected: v.rejectedCount };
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

/**
 * Find the phrase the corrected text refers to, or create it (category "custom").
 * `nativeText` (e.g. the AI decoder's Tamil rendering) is stored as the phrase's native text when given.
 */
export function findOrCreatePhrase(repo: Repo, profileId: number, correctedText: string, nativeText?: string): PhraseRecord {
  const phrases = repo.listPhrases(profileId);
  const target = toPhonetic(correctedText);
  let best: { p: PhraseRecord; s: number } | undefined;
  for (const p of phrases) {
    for (const t of [p.meaningEn, p.textNative ?? '']) {
      const s = t ? similarity(target, toPhonetic(t)) : 0;
      if (!best || s > best.s) best = { p, s };
    }
  }
  if (best && best.s >= LEARNING.CORRECTION_MATCH_MIN) return best.p;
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
  return repo.listPhrases(profileId).find((p) => p.id === id)!;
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

export function applyFeedback({ repo, arms }: LearningDeps, input: FeedbackInput): FeedbackResult {
  const u = repo.getUtterance(input.utteranceId);
  if (!u) throw new FeedbackError(`utterance ${input.utteranceId} not found`, 404);
  // Cards shown then; skip any phrase deleted since (its learning arms are gone with it).
  const live = new Set(repo.listPhrases(u.profileId).map((p) => p.id));
  const events = repo.getBanditEvents(u.id).filter((e) => live.has(e.phraseId));
  const top = events.find((e) => e.rankShown === 1);
  // Key for phrases that weren't on screen: same time/question context, low similarity.
  const offScreenKey = withSimBucket(top?.contextKey ?? `${contextPrefix({ localMinutes: 0, routine: [] })}|low`, 'low');
  const phrases = repo.listPhrases(u.profileId);
  const byId = (id: number | null | undefined) => (id == null ? undefined : phrases.find((p) => p.id === id));

  const shownRank = (phraseId: number | null | undefined) => events.find((e) => e.phraseId === phraseId)?.rankShown ?? null;
  const clientRank = Number.isInteger(input.rank) && input.rank! > 0 ? input.rank! : null;
  const pickedRank =
    input.outcome === 'confirmed' ? 1 : input.outcome === 'picked' ? shownRank(input.phraseId) ?? clientRank : null;
  repo.setUtteranceOutcome(u.id, input.outcome, pickedRank);

  const reward = (phraseId: number, r: number) => {
    const ev = events.find((e) => e.phraseId === phraseId);
    applyReward(arms, u.profileId, phraseId, ev?.contextKey ?? offScreenKey, r);
    if (ev) repo.setBanditReward(u.id, phraseId, r);
  };

  // Free-text AI candidate confirmed or picked → new custom phrase with the heard text as its first variant.
  if (input.freeText?.en.trim() && (input.outcome === 'confirmed' || input.outcome === 'picked')) {
    const phrase = findOrCreatePhrase(repo, u.profileId, input.freeText.en, input.freeText.native);
    learnVariant(repo, phrase, u.heardText, 'free-text');
    repo.bumpUseCount(phrase.id);
    for (const e of events) applySoftNegative(arms, u.profileId, e.phraseId, e.contextKey);
    reward(phrase.id, 1);
    return { ok: true, learned: true, phraseId: phrase.id, reward: 1 };
  }

  // A typed/tile correction always teaches: this heard text meant that phrase.
  if (input.correctedText?.trim()) {
    if (input.outcome === 'rejected' && (input.phraseId ?? u.topPhraseId) != null) {
      const rejected = byId(input.phraseId ?? u.topPhraseId);
      if (rejected) {
        rejectVariant(repo, rejected, u.heardText);
        reward(rejected.id, 0);
      }
    }
    const phrase = findOrCreatePhrase(repo, u.profileId, input.correctedText);
    learnVariant(repo, phrase, u.heardText, 'corrected');
    repo.bumpUseCount(phrase.id);
    for (const e of events) if (e.phraseId !== phrase.id) applySoftNegative(arms, u.profileId, e.phraseId, e.contextKey);
    reward(phrase.id, 1);
    return { ok: true, learned: true, phraseId: phrase.id, reward: 1 };
  }

  switch (input.outcome) {
    case 'confirmed':
    case 'picked': {
      const phrase = byId(input.phraseId ?? (input.outcome === 'confirmed' ? u.topPhraseId : null));
      if (!phrase) throw new FeedbackError('phraseId is required and must belong to the profile', 400);
      const ev = events.find((e) => e.phraseId === phrase.id);
      const r = ev ? rewardFor(input.outcome, ev.rankShown)! : 1;
      learnVariant(repo, phrase, u.heardText);
      repo.bumpUseCount(phrase.id);
      if (input.outcome === 'picked') {
        for (const e of events) if (e.phraseId !== phrase.id) applySoftNegative(arms, u.profileId, e.phraseId, e.contextKey);
      }
      reward(phrase.id, r);
      return { ok: true, learned: true, phraseId: phrase.id, reward: r };
    }
    case 'rejected': {
      const phrase = byId(input.phraseId ?? u.topPhraseId);
      if (!phrase) return { ok: true, learned: false, phraseId: null, reward: null };
      rejectVariant(repo, phrase, u.heardText);
      reward(phrase.id, 0);
      return { ok: true, learned: true, phraseId: phrase.id, reward: 0 };
    }
    case 'retry': {
      if (top) reward(top.phraseId, 0);
      return { ok: true, learned: Boolean(top), phraseId: top?.phraseId ?? null, reward: top ? 0 : null };
    }
    default:
      // spoken_auto with no tap inside the confirm window, or emergency: recorded, not learned from.
      return { ok: true, learned: false, phraseId: null, reward: null };
  }
}

