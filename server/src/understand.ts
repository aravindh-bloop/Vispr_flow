import type { Rng } from './bandit/rng.js';
import type { ArmStore } from './bandit/store.js';
import { decode, type Candidate, type DecodeResult, type Exploration, type Route } from './decoder/phonetic.js';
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
  candidates: Pick<Candidate, 'phraseId' | 'text' | 'meaningEn' | 'confidence' | 'icon'>[];
  route: Route;
  emergency: boolean;
  emergencyReason?: string;
  decoderEngine: 'phonetic';
  decodeMs: number;
  /** "How it decided" panel. */
  bandit: { contextKey: string; posteriorMean: number; pulls: number; explored: boolean } | null;
  explain: Candidate[];
};

export class UnknownProfileError extends Error {}

/** Transcript → decoded candidates, persisted as an utterance + one bandit event per card shown. */
export function understandText(deps: UnderstandDeps, args: UnderstandArgs): UnderstandResult {
  const profile = deps.repo.getProfile(args.profileId);
  if (!profile) throw new UnknownProfileError(`profile ${args.profileId} not found`);

  const result: DecodeResult = decode({
    heardText: args.heardText,
    phrases: deps.repo.listPhrases(profile.id),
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
    confidence: top?.confidence ?? 0,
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
    candidates: result.candidates.map(({ phraseId, text, meaningEn, confidence, icon }) => ({ phraseId, text, meaningEn, confidence, icon })),
    route: result.route,
    emergency: result.emergency,
    emergencyReason: result.emergencyReason,
    decoderEngine: 'phonetic',
    decodeMs: Math.round(result.ms * 100) / 100,
    bandit: top?.posterior
      ? { contextKey: top.contextKey, posteriorMean: round(top.posterior.mean), pulls: top.posterior.pulls, explored: result.explored }
      : null,
    explain: result.candidates,
  };
}

function round(x: number) {
  return Math.round(x * 1000) / 1000;
}
