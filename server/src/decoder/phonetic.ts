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
export function decode(input: DecodeInput): DecodeResult {
  const started = performance.now();
  const policy: DecodePolicy = input.policy ?? (input.arms ? 'bandit' : 'none');
  if (policy === 'bandit' && !input.arms) throw new Error('bandit policy needs an ArmStore');
  const rng = input.rng ?? defaultRng;

  const heardPhonetic = toPhonetic(input.heardText);
  const heard = makeForm(heardPhonetic);
  const keyword = heardPhonetic ? emergencyKeyword(heardPhonetic) : undefined;
  const done = (r: Omit<DecodeResult, 'ms' | 'heardPhonetic'>): DecodeResult => ({
    ...r,
    heardPhonetic,
    ms: performance.now() - started,
  });
  if (!heard.compact || input.phrases.length === 0) {
    return done({
      candidates: [],
      pool: [],
      route: 'retry',
      topConfidence: 0,
      emergency: Boolean(keyword),
      emergencyReason: keyword && `keyword "${keyword}"`,
      explored: false,
    });
  }

  // 1–3. similarity → evidence, context prior; the bandit pool is the top-K by similarity.
  const prefix = contextPrefix(input.ctx);
  // A phrase "contains" the emergency keyword in any of its texts (Tamil, Hindi, English).
  const keywordHit = (p: PhraseRecord) => {
    if (!keyword) return false;
    const t = textsFor(p);
    return [p.textNative, p.meaningEn, t.ta, t.hi].some((x) => typeof x === 'string' && x !== '' && formOf(x).compact.includes(keyword));
  };
  const scored = input.phrases
    .map((phrase) => ({ phrase, ...bestMatch(heard, phrase, input.spokenLang) }))
    .sort((a, b) => b.similarity - a.similarity);
  const top = scored.slice(0, BANDIT.TOP_K);
  // The emergency phrase must be a candidate even when it didn't sound closest.
  const keywordExtra = scored
    .slice(BANDIT.TOP_K)
    .filter((c) => keywordHit(c.phrase))
    .slice(0, 2);
  const pool = [...top, ...keywordExtra].map((c) => {
    const evidence = evidenceOf(c.similarity);
    const prior = contextPrior(c.phrase, input.ctx);
    const contextKey = `${prefix}|${simBucket(c.similarity)}`;
    const post = policy === 'bandit' && input.arms ? posterior(input.arms, input.profileId, c.phrase.id, contextKey) : null;
    const factor = post ? 0.5 + post.mean : policy === 'fixed' ? c.phrase.weight : 1;
    return { ...c, evidence, prior, contextKey, posterior: post, meanScore: evidence * prior.multiplier * factor };
  });

  // 4–5. calibrated confidence from posterior means only (deterministic).
  const maxScore = Math.max(...pool.map((c) => c.meanScore));
  const exps = pool.map((c) => Math.exp((c.meanScore - maxScore) / DECODER.SOFTMAX_T));
  const z = exps.reduce((a, b) => a + b, 0);
  const withConf = pool.map((c, i) => {
    const reliability = c.posterior ? 0.6 + 0.4 * c.posterior.mean : 1;
    return { ...c, confidence: (exps[i] / z) * c.evidence * reliability };
  });
  const byConfidence = [...withConf].sort((a, b) => b.confidence - a.confidence);
  const topConfidence = byConfidence[0].confidence;
  const route = routeFor(topConfidence);

  // 5. ranking.
  type Ranked = (typeof withConf)[number] & { theta: number | null };
  const exploration: Exploration = policy === 'bandit' ? (input.exploration ?? 'alternatives') : 'none';
  // Best-known answer: highest posterior-mean score (when we auto-speak, exactly the most confident phrase).
  const bestKnown = route === 'speak' ? byConfidence[0] : [...withConf].sort((a, b) => b.meanScore - a.meanScore)[0];
  const sampled = (cs: typeof withConf): Ranked[] => {
    // Thompson score uses evidence as its similarity term.
    const inputs = cs.map((c) => ({
      ...c,
      phraseId: c.phrase.id,
      similarity: c.evidence,
      rawSimilarity: c.similarity,
      prior: c.prior.multiplier,
      priorInfo: c.prior,
    }));
    if (!input.arms) return byMean(cs);
    return thompsonRank(input.arms, input.profileId, inputs, rng).map((c) => ({ ...c, similarity: c.rawSimilarity, prior: c.priorInfo }));
  };
  const byMean = (cs: typeof withConf): Ranked[] => cs.map((c) => ({ ...c, theta: c.posterior?.mean ?? null }));

  let ordered: Ranked[];
  if (exploration === 'full' && route !== 'speak') {
    ordered = sampled(withConf);
  } else if (exploration === 'alternatives') {
    // Card 1 never explores; cards 2–3 are Thompson-sampled from the rest of the pool.
    ordered = [...byMean([bestKnown]), ...sampled(withConf.filter((c) => c !== bestKnown))];
  } else {
    ordered = byMean(route === 'speak' ? byConfidence : [bestKnown, ...byConfidence.filter((c) => c !== bestKnown)]);
  }
  const meanOrder = [bestKnown, ...byConfidence.filter((c) => c !== bestKnown)]
    .slice(0, DECODER.TOP_N)
    .map((c) => c.phrase.id)
    .join();
  const explored =
    ordered
      .slice(0, DECODER.TOP_N)
      .map((c) => c.phrase.id)
      .join() !== meanOrder;

  // 7. Emergency override: the emergency phrase goes to card 1, above everything else.
  //    Keyword → the phrase containing that keyword (வலி → "I am in pain"), preferring is_emergency phrases;
  //    otherwise the most confident is_emergency phrase at ≥ 0.35.
  const containsKeyword = (c: Ranked) => keywordHit(c.phrase);
  const byConf = (a: Ranked, b: Ranked) => b.confidence - a.confidence;
  const forced =
    ordered.filter((c) => containsKeyword(c) && c.phrase.isEmergency).sort(byConf)[0] ??
    ordered.filter((c) => containsKeyword(c)).sort(byConf)[0] ??
    ordered.filter((c) => c.phrase.isEmergency && c.confidence >= DECODER.EMERGENCY_PHRASE_MIN_CONF).sort(byConf)[0];
  let finalRoute = route;
  if (forced && ordered[0] !== forced) {
    ordered = [forced, ...ordered.filter((c) => c !== forced)];
    // Never auto-speak a phrase other than the one whose confidence earned the speak route.
    if (finalRoute === 'speak' && forced.phrase.id !== byConfidence[0].phrase.id) finalRoute = 'pick';
  }

  const candidates: Candidate[] = ordered.slice(0, DECODER.TOP_N).map((c, i) => ({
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
  }));

  const emergencyPhrase = forced?.phrase.isEmergency && forced.confidence >= DECODER.EMERGENCY_PHRASE_MIN_CONF ? forced : undefined;
  const emergencyReason = keyword ? `keyword "${keyword}"` : emergencyPhrase ? `phrase "${emergencyPhrase.phrase.meaningEn}"` : undefined;
  const poolOut = withConf.map((c) => ({ phraseId: c.phrase.id, confidence: round(c.confidence), contextKey: c.contextKey }));
  return done({
    candidates,
    pool: poolOut,
    route: finalRoute,
    topConfidence: round(topConfidence),
    emergency: Boolean(emergencyReason),
    emergencyReason,
    explored,
  });
}

function round(x: number): number {
  return Math.round(x * 1000) / 1000;
}
