/**
 * The keyless meaning decoder: transcript → ranked phrase candidates with calibrated confidence.
 *
 *  1. similarity  — max over the phrase's native text, English meaning (and their words / sub-phrases ×0.9,
 *                   since "thanni" alone means "thanni venum"), and every learned slurred variant
 *                   (variants confirmed ≥ 2× get +0.1)
 *  2. evidence    — chance-corrected similarity: (sim − 0.45) / 0.55. Unrelated texts score ≈0.48 by chance
 *                   (measured on the phrase bank), so only similarity above that is evidence.
 *  3. context     — time-of-day / routine, frequency, listener's question  (×0.7 … ×1.4)
 *  4. bandit      — Beta posterior per (phrase, context). Safe exploration: card 1 is always the best-known
 *                   answer (posterior mean); Thompson sampling orders only the alternative cards 2–3
 *  5. calibration — softmax(T = 0.15) over the top-8 pool × the phrase's own evidence × (0.6 + 0.4·posterior mean),
 *                   so a weak best match never looks certain and nothing auto-speaks before it's been confirmed
 *  6. route       — ≥ 0.80 speak · 0.50–0.80 pick · < 0.50 retry (decided on posterior means only)
 *  7. emergency   — keyword in any script, or an emergency phrase with confidence ≥ 0.35 → that phrase is card 1
 */
import { contextPrefix, simBucket } from '../bandit/context.js';
import { defaultRng, type Rng } from '../bandit/rng.js';
import type { ArmStore } from '../bandit/store.js';
import { BANDIT, posterior, thompsonRank, type Posterior } from '../bandit/thompson.js';
import { contextPrior, type DecodeContext, type Prior } from './context.js';
import { formSimilarity, makeForm, type Form } from './distance.js';
import { emergencyKeyword } from './keywords.js';
import { toPhonetic } from './transliterate.js';
import type { PhraseRecord } from './types.js';
import { textsFor } from '../phrase-texts.js';

export const DECODER = {
  SOFTMAX_T: 0.15,
  SPEAK_AT: 0.8,
  PICK_AT: 0.5,
  VARIANT_BONUS: 0.1,
  VARIANT_BONUS_MIN_CONFIRMED: 2,
  EMERGENCY_PHRASE_MIN_CONF: 0.35,
  TOP_N: 3,
  /** Median similarity between unrelated word/phrase pairs in the starter bank is 0.48; p10 0.33. */
  CHANCE_SIM: 0.45,
  /** Matching only part of a multi-word phrase is good but not full evidence. */
  SPAN_FACTOR: 0.9,
  /** Ignore spans shorter than this many phonetic letters ("i", "en"). */
  SPAN_MIN_LETTERS: 3,
} as const;

/** bandit = Phase 2B (default); fixed = Phase 2 weight baseline; none = phonetics + context only. */
export type DecodePolicy = 'bandit' | 'fixed' | 'none';
export type Exploration = 'alternatives' | 'full' | 'none';
/** 'say': no saved phrase fits well, but the words were heard clearly — speak them as heard. */
export type Route = 'speak' | 'pick' | 'say' | 'retry';

export type Match = {
  kind: 'native' | 'native-part' | 'meaning' | 'meaning-part' | 'variant';
  text: string;
  variantId?: number;
  rawSimilarity: number;
};

export type Candidate = {
  phraseId: number;
  text: string;
  meaningEn: string;
  icon: string | null;
  isEmergency: boolean;
  confidence: number;
  similarity: number;
  /** Chance-corrected similarity actually used for scoring. */
  evidence: number;
  match: Match;
  prior: Prior;
  contextKey: string;
  posterior: Posterior | null;
  /** θ actually used for ranking (posterior mean when no exploration happened). */
  theta: number | null;
  rank: number;
};

export type DecodeResult = {
  heardPhonetic: string;
  candidates: Candidate[];
  route: Route;
  /** Highest calibrated confidence (posterior means only) — what the route is decided on. */
  topConfidence: number;
  emergency: boolean;
  emergencyReason?: string;
  explored: boolean;
  /** Every phrase the decoder seriously considered (top-8 by similarity) with its calibrated confidence. */
  pool: { phraseId: number; confidence: number; contextKey: string }[];
  ms: number;
};

export type DecodeInput = {
  heardText: string;
  phrases: PhraseRecord[];
  ctx: DecodeContext;
  profileId: number;
  arms?: ArmStore;
  rng?: Rng;
  policy?: DecodePolicy;
  /**
   * How the bandit orders cards. Production: 'alternatives' (card 1 by posterior mean, cards 2–3 Thompson-sampled).
   * 'full' (Thompson for every card) and 'none' (all by posterior mean) exist for the offline simulation.
   */
  exploration?: Exploration;
  /** Language the speaker is talking in right now (ta/hi/en). Phrases are also matched in that language. */
  spokenLang?: string;
};

// Phrase texts repeat across requests; cache their syllabified forms (bounded).
const formCache = new Map<string, Form>();
function formOf(text: string): Form {
  let f = formCache.get(text);
  if (!f) {
    if (formCache.size > 20_000) formCache.clear();
    f = makeForm(toPhonetic(text));
    formCache.set(text, f);
  }
  return f;
}

/** Contiguous word spans of a phrase, excluding the whole phrase ("tani venum" → "tani", "venum"). */
const spanCache = new Map<string, Form[]>();
function spansOf(text: string): Form[] {
  let spans = spanCache.get(text);
  if (!spans) {
    if (spanCache.size > 20_000) spanCache.clear();
    const words = formOf(text).phonetic.split(' ').filter(Boolean);
    spans = [];
    for (let len = 1; len < words.length; len++) {
      for (let i = 0; i + len <= words.length; i++) {
        const span = words.slice(i, i + len).join(' ');
        if (span.replace(/\s+/g, '').length >= DECODER.SPAN_MIN_LETTERS) spans.push(makeForm(span));
      }
    }
    spanCache.set(text, spans);
  }
  return spans;
}

function bestMatch(heard: Form, p: PhraseRecord, spokenLang?: string): { similarity: number; match: Match } {
  let best: Match = { kind: 'meaning', text: p.meaningEn, rawSimilarity: 0 };
  let bestSim = -1;
  const texts: [string, 'native' | 'meaning'][] = [[p.meaningEn, 'meaning']];
  if (p.textNative) texts.push([p.textNative, 'native']);
  // The same phrase in the language being spoken now (e.g. Hindi for a Tamil-first speaker).
  if (spokenLang === 'ta' || spokenLang === 'hi') {
    const t = textsFor(p)[spokenLang];
    if (t && t !== p.textNative) texts.push([t, 'native']);
  }
  for (const [text, kind] of texts) {
    const whole = formSimilarity(heard, formOf(text));
    if (whole > bestSim) [best, bestSim] = [{ kind, text, rawSimilarity: whole }, whole];
    for (const span of spansOf(text)) {
      const raw = formSimilarity(heard, span);
      const s = raw * DECODER.SPAN_FACTOR;
      if (s > bestSim) [best, bestSim] = [{ kind: `${kind}-part`, text: span.phonetic, rawSimilarity: raw }, s];
    }
  }
  for (const v of p.variants) {
    const raw = formSimilarity(heard, formOf(v.phonetic));
    const s = v.confirmedCount >= DECODER.VARIANT_BONUS_MIN_CONFIRMED ? Math.min(1, raw + DECODER.VARIANT_BONUS) : raw;
    if (s > bestSim) [best, bestSim] = [{ kind: 'variant', text: v.heardText, variantId: v.id, rawSimilarity: raw }, s];
  }
  return { similarity: bestSim, match: best };
}

/** Chance-corrected similarity in [0,1]. */
export function evidenceOf(similarity: number): number {
  return Math.max(0, (similarity - DECODER.CHANCE_SIM) / (1 - DECODER.CHANCE_SIM));
}

/** Confidence → route: ≥ SPEAK_AT speak, ≥ PICK_AT show cards, otherwise ask again. */
export function routeFor(confidence: number): Route {
  if (confidence >= DECODER.SPEAK_AT) return 'speak';
  if (confidence >= DECODER.PICK_AT) return 'pick';
  return 'retry';
}

/**
 * The keyless phonetic decoder: scores every phrase (native text, English meaning, learned speech forms) against
 * what was heard, applies context priors (time, routine, listener's question), calibrates confidence, checks
 * emergency keywords, and ranks cards — card 1 greedy (posterior mean), cards 2–3 Thompson-sampled.
 */
type Scored = { phrase: PhraseRecord } & ReturnType<typeof bestMatch>;
type Pooled = Scored & {
  evidence: number;
  prior: ReturnType<typeof contextPrior>;
  contextKey: string;
  posterior: ReturnType<typeof posterior> | null;
  meanScore: number;
};
type WithConf = Pooled & { confidence: number };
type Ranked = WithConf & { theta: number | null };

/** True when a phrase contains the emergency keyword in any of its texts (Tamil, Hindi, English). */
function containsKeyword(p: PhraseRecord, keyword: string | undefined): boolean {
  if (!keyword) return false;
  const t = textsFor(p);
  return [p.textNative, p.meaningEn, t.ta, t.hi].some((x) => typeof x === 'string' && x !== '' && formOf(x).compact.includes(keyword));
}

/** 1–3. Similarity → evidence and context prior; the pool is the top-K by similarity plus any emergency phrase. */
function buildPool(input: DecodeInput, heard: ReturnType<typeof makeForm>, keyword: string | undefined, policy: DecodePolicy): Pooled[] {
  const prefix = contextPrefix(input.ctx);
  const scored: Scored[] = input.phrases
    .map((phrase) => ({ phrase, ...bestMatch(heard, phrase, input.spokenLang) }))
    .sort((a, b) => b.similarity - a.similarity);
  // The emergency phrase must be a candidate even when it didn't sound closest.
  const keywordExtra = scored
    .slice(BANDIT.TOP_K)
    .filter((c) => containsKeyword(c.phrase, keyword))
    .slice(0, 2);
  return [...scored.slice(0, BANDIT.TOP_K), ...keywordExtra].map((c) => {
    const evidence = evidenceOf(c.similarity);
    const prior = contextPrior(c.phrase, input.ctx);
    const contextKey = `${prefix}|${simBucket(c.similarity)}`;
    const post = policy === 'bandit' && input.arms ? posterior(input.arms, input.profileId, c.phrase.id, contextKey) : null;
    const factor = post ? 0.5 + post.mean : policy === 'fixed' ? c.phrase.weight : 1;
    return { ...c, evidence, prior, contextKey, posterior: post, meanScore: evidence * prior.multiplier * factor };
  });
}

/** 4. Calibrated confidence from posterior means only (deterministic): softmax × evidence × reliability. */
function calibrate(pool: Pooled[]): WithConf[] {
  const maxScore = Math.max(...pool.map((c) => c.meanScore));
  const exps = pool.map((c) => Math.exp((c.meanScore - maxScore) / DECODER.SOFTMAX_T));
  const z = exps.reduce((a, b) => a + b, 0);
  return pool.map((c, i) => {
    const reliability = c.posterior ? 0.6 + 0.4 * c.posterior.mean : 1;
    return { ...c, confidence: (exps[i] / z) * c.evidence * reliability };
  });
}

/**
 * 5. Card order. Card 1 is the best-known answer (posterior mean); with 'alternatives' exploration cards 2–3 are
 * Thompson-sampled, with 'full' every card is (except when auto-speaking).
 */
function rank(input: DecodeInput, withConf: WithConf[], byConfidence: WithConf[], route: Route, policy: DecodePolicy, rng: Rng) {
  const exploration: Exploration = policy === 'bandit' ? (input.exploration ?? 'alternatives') : 'none';
  const bestKnown = route === 'speak' ? byConfidence[0] : [...withConf].sort((a, b) => b.meanScore - a.meanScore)[0];
  const byMean = (cs: WithConf[]): Ranked[] => cs.map((c) => ({ ...c, theta: c.posterior?.mean ?? null }));
  const sampled = (cs: WithConf[]): Ranked[] => {
    if (!input.arms) return byMean(cs);
    // Thompson score uses evidence as its similarity term.
    const inputs = cs.map((c) => ({
      ...c,
      phraseId: c.phrase.id,
      similarity: c.evidence,
      rawSimilarity: c.similarity,
      prior: c.prior.multiplier,
      priorInfo: c.prior,
    }));
    return thompsonRank(input.arms, input.profileId, inputs, rng).map((c) => ({ ...c, similarity: c.rawSimilarity, prior: c.priorInfo }));
  };
  const rest = byConfidence.filter((c) => c !== bestKnown);
  let ordered: Ranked[];
  if (exploration === 'full' && route !== 'speak') ordered = sampled(withConf);
  else if (exploration === 'alternatives') ordered = [...byMean([bestKnown]), ...sampled(withConf.filter((c) => c !== bestKnown))];
  else ordered = byMean(route === 'speak' ? byConfidence : [bestKnown, ...rest]);
  const ids = (cs: { phrase: PhraseRecord }[]) =>
    cs
      .slice(0, DECODER.TOP_N)
      .map((c) => c.phrase.id)
      .join();
  return { ordered, explored: ids(ordered) !== ids([bestKnown, ...rest]) };
}

/**
 * 7. Emergency override: the emergency phrase goes to card 1. Keyword → the phrase containing it (வலி → "I am in
 * pain"), preferring is_emergency phrases; otherwise the most confident is_emergency phrase at ≥ 0.35.
 */
function emergencyFirst(ordered: Ranked[], keyword: string | undefined) {
  const byConf = (a: Ranked, b: Ranked) => b.confidence - a.confidence;
  const hit = (c: Ranked) => containsKeyword(c.phrase, keyword);
  const forced =
    ordered.filter((c) => hit(c) && c.phrase.isEmergency).sort(byConf)[0] ??
    ordered.filter(hit).sort(byConf)[0] ??
    ordered.filter((c) => c.phrase.isEmergency && c.confidence >= DECODER.EMERGENCY_PHRASE_MIN_CONF).sort(byConf)[0];
  return { forced, ordered: forced && ordered[0] !== forced ? [forced, ...ordered.filter((c) => c !== forced)] : ordered };
}

/** Never auto-speak a phrase other than the one whose confidence earned the speak route. */
function afterOverride(route: Route, moved: boolean, forced: Ranked | undefined, mostConfident: WithConf): Route {
  return moved && route === 'speak' && forced?.phrase.id !== mostConfident.phrase.id ? 'pick' : route;
}

/** "phrase …" when an is_emergency phrase was forced to card 1 with enough confidence. */
function emergencyPhraseReason(forced: Ranked | undefined): string | undefined {
  if (!forced?.phrase.isEmergency || forced.confidence < DECODER.EMERGENCY_PHRASE_MIN_CONF) return undefined;
  return `phrase "${forced.phrase.meaningEn}"`;
}

function toCandidate(c: Ranked, i: number): Candidate {
  return {
    phraseId: c.phrase.id,
    text: c.phrase.textNative ?? c.phrase.meaningEn,
    meaningEn: c.phrase.meaningEn,
    icon: c.phrase.icon,
    isEmergency: c.phrase.isEmergency,
    confidence: round(c.confidence),
    similarity: round(c.similarity),
    evidence: round(c.evidence),
    match: { ...c.match, rawSimilarity: round(c.match.rawSimilarity) },
    prior: c.prior,
    contextKey: c.contextKey,
    posterior: c.posterior,
    theta: c.theta,
    rank: i + 1,
  };
}

/**
 * The keyless phonetic decoder: scores every phrase (native text, English meaning, learned speech forms) against
 * what was heard, applies context priors (time, routine, listener's question), calibrates confidence, checks
 * emergency keywords, and ranks cards — card 1 greedy (posterior mean), cards 2–3 Thompson-sampled.
 */
export function decode(input: DecodeInput): DecodeResult {
  const started = performance.now();
  const policy: DecodePolicy = input.policy ?? (input.arms ? 'bandit' : 'none');
  if (policy === 'bandit' && !input.arms) throw new Error('bandit policy needs an ArmStore');
  const heardPhonetic = toPhonetic(input.heardText);
  const heard = makeForm(heardPhonetic);
  const keyword = heardPhonetic ? emergencyKeyword(heardPhonetic) : undefined;
  const done = (r: Omit<DecodeResult, 'ms' | 'heardPhonetic'>): DecodeResult => ({ ...r, heardPhonetic, ms: performance.now() - started });
  const keywordReason = keyword ? `keyword "${keyword}"` : undefined;
  if (!heard.compact || input.phrases.length === 0) {
    return done({
      candidates: [],
      pool: [],
      route: 'retry',
      topConfidence: 0,
      emergency: Boolean(keyword),
      emergencyReason: keywordReason,
      explored: false,
    });
  }

  const withConf = calibrate(buildPool(input, heard, keyword, policy));
  const byConfidence = [...withConf].sort((a, b) => b.confidence - a.confidence);
  const route = routeFor(byConfidence[0].confidence);
  const ranked = rank(input, withConf, byConfidence, route, policy, input.rng ?? defaultRng);
  const { forced, ordered } = emergencyFirst(ranked.ordered, keyword);
  const finalRoute = afterOverride(route, ordered !== ranked.ordered, forced, byConfidence[0]);
  const emergencyReason = keywordReason ?? emergencyPhraseReason(forced);
  return done({
    candidates: ordered.slice(0, DECODER.TOP_N).map(toCandidate),
    pool: withConf.map((c) => ({ phraseId: c.phrase.id, confidence: round(c.confidence), contextKey: c.contextKey })),
    route: finalRoute,
    topConfidence: round(byConfidence[0].confidence),
    emergency: Boolean(emergencyReason),
    emergencyReason,
    explored: ranked.explored,
  });
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
