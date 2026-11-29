import type { Rng } from './bandit/rng.js';
import type { ArmStore } from './bandit/store.js';
import { similarity } from './decoder/distance.js';
import { decode, routeFor, type Candidate, type DecodeResult, type Exploration, type Route } from './decoder/phonetic.js';
import { toPhonetic } from './decoder/transliterate.js';
import { textsFor, type PhraseTexts } from './phrase-texts.js';
import type { Repo } from './decoder/types.js';

export type UnderstandDeps = { repo: Repo; arms: ArmStore; rng?: Rng };
export type UnderstandArgs = {
  profileId: number;
  heardText: string;
  sessionId?: string;
  localMinutes: number;
  sttEngine?: string;
  /** Offline simulation only; production uses the default ('alternatives'). */
  exploration?: Exploration;
};

export type UnderstandResult = {
  utteranceId: number;
  heardText: string;
  heardPhonetic: string;
  candidates: (Pick<Candidate, 'phraseId' | 'text' | 'meaningEn' | 'confidence' | 'icon' | 'isEmergency'> & { texts: PhraseTexts })[];
  route: Route;
  emergency: boolean;
  emergencyReason?: string;
  decoderEngine: 'phonetic';
  decodeMs: number;
  /** "How it decided" panel. */
  bandit: { contextKey: string; posteriorMean: number; pulls: number; explored: boolean } | null;
  explain: Candidate[];
  /** The last time this speaker made (almost) this same sound — powers "Understood faster than last time". */
  previous: { utteranceId: number; confidence: number; route: Route } | null;
};

/** Heard forms this similar count as "the same sound" for the faster-than-last-time comparison. */
const SAME_SOUND = 0.9;

export class UnknownProfileError extends Error {}

/** Transcript → decoded candidates, persisted as an utterance + one bandit event per card shown. */
export function understandText(deps: UnderstandDeps, args: UnderstandArgs): UnderstandResult {
  const profile = deps.repo.getProfile(args.profileId);
  if (!profile) throw new UnknownProfileError(`profile ${args.profileId} not found`);

  const heardPhonetic = toPhonetic(args.heardText);
  const prev = heardPhonetic
    ? deps.repo.recentUtterances(profile.id, 100).find((u) => {
        const p = toPhonetic(u.heardText);
        return p === heardPhonetic || (p && similarity(p, heardPhonetic) >= SAME_SOUND);
      })
    : undefined;

  const phrases = deps.repo.listPhrases(profile.id);
  const result: DecodeResult = decode({
    heardText: args.heardText,
    phrases,
    ctx: {
      localMinutes: args.localMinutes,
      routine: profile.routine,
      lastListenerText: args.sessionId ? deps.repo.lastListenerTurn(args.sessionId) : undefined,
    },
    profileId: profile.id,
    arms: deps.arms,
    rng: deps.rng,
    policy: 'bandit',
    exploration: args.exploration,
  });

  const top = result.candidates[0];
  const utteranceId = deps.repo.createUtterance({
    profileId: profile.id,
    heardText: args.heardText,
    engineStt: args.sttEngine ?? null,
    engineDecoder: 'phonetic',
    topPhraseId: top?.phraseId ?? null,
    confidence: result.topConfidence,
  });
  deps.repo.addBanditEvents(
    result.candidates.map((c) => ({
      profileId: profile.id,
      utteranceId,
      phraseId: c.phraseId,
      contextKey: c.contextKey,
      sampledTheta: c.theta ?? 0,
      rankShown: c.rank,
      reward: null,
    })),
  );

  return {
    utteranceId,
    heardText: args.heardText,
    heardPhonetic: result.heardPhonetic,
    candidates: result.candidates.map(({ phraseId, text, meaningEn, confidence, icon, isEmergency }) => {
      const p = phrases.find((x) => x.id === phraseId)!;
      return { phraseId, text, meaningEn, confidence, icon, isEmergency, texts: textsFor(p) };
    }),
    route: result.route,
    emergency: result.emergency,
    emergencyReason: result.emergencyReason,
    decoderEngine: 'phonetic',
    decodeMs: Math.round(result.ms * 100) / 100,
    bandit: top?.posterior
      ? { contextKey: top.contextKey, posteriorMean: round(top.posterior.mean), pulls: top.posterior.pulls, explored: result.explored }
      : null,
    explain: result.candidates,
    previous: prev ? { utteranceId: prev.id, confidence: prev.confidence, route: routeFor(prev.confidence) } : null,
  };
}

function round(x: number) {
  return Math.round(x * 1000) / 1000;
}
