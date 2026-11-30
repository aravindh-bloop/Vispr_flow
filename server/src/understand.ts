import { withSimBucket } from './bandit/context.js';
import type { Rng } from './bandit/rng.js';
import type { ArmStore } from './bandit/store.js';
import { similarity } from './decoder/distance.js';
import { fuse, type FusedCandidate } from './decoder/fuse.js';
import { LLM_DECODER, type LlmDecoder } from './decoder/llm.js';
import { decode, routeFor, DECODER, type Candidate, type DecodeResult, type Exploration, type Route } from './decoder/phonetic.js';
import { toPhonetic } from './decoder/transliterate.js';
import type { PhraseRecord, ProfileRecord, Repo } from './decoder/types.js';
import { log } from './log.js';
import { textsFor, type PhraseTexts } from './phrase-texts.js';
import { isNoiseTranscript, looksLikeLoop } from './stt/postprocess.js';
import { matchIntent } from './intents.js';
import { acceptLlmRepair, phraseBankMatch, ruleRepair, scriptLang, type LlmRepairer, type RepairLang } from './repair.js';

export type UnderstandDeps = { repo: Repo; arms: ArmStore; rng?: Rng; llm?: LlmDecoder | null; repairer?: LlmRepairer | null };
export type UnderstandArgs = {
  profileId: number;
  heardText: string;
  sessionId?: string;
  localMinutes: number;
  sttEngine?: string;
  /** Reply language the listener hears (for free-text LLM candidates). Defaults to the profile's. */
  replyLang?: string;
  /** Language the speaker is talking in (the app's language toggle). */
  spokenLang?: string;
  /** Offline simulation only; production uses the default ('alternatives'). */
  exploration?: Exploration;
};

export type ApiCandidate = {
  phraseId: number | null;
  text: string;
  meaningEn: string;
  confidence: number;
  icon: string | null;
  isEmergency: boolean;
  texts: PhraseTexts;
  /** An open-ended sentence from the AI decoder, not (yet) in the phrase bank. */
  freeText: boolean;
  /** Capped at 0.79 because it is about pain/medicine/breathing/body: always asks to confirm. */
  medicalCapped: boolean;
  /** The transcript itself, to be spoken exactly as heard (route 'say'). */
  asHeard?: boolean;
  /** Sentence repair: what was actually heard, and how the full sentence was made from it. */
  repairedFrom?: string;
  repairBy?: 'phrase' | 'rule' | 'ai';
};

const repairLang = (spoken: string | undefined, heard: string): RepairLang =>
  spoken === 'ta' || spoken === 'hi' || spoken === 'en' ? spoken : scriptLang(heard);

/** A rule- or AI-repaired sentence that isn't a saved phrase yet (✓ saves it, with the heard text as its form). */
function repairedCandidate(sentence: string, heard: string, lang: RepairLang, by: 'rule' | 'ai', english?: string): ApiCandidate {
  return {
    phraseId: null,
    text: sentence,
    meaningEn: english ?? sentence,
    confidence: 0,
    icon: '💬',
    isEmergency: false,
    texts: { en: english ?? sentence, ...(lang === 'ta' || lang === 'hi' ? { [lang]: sentence } : {}) },
    freeText: true,
    medicalCapped: false,
    repairedFrom: heard.trim(),
    repairBy: by,
  };
}

/**
 * "Say what I heard": when no saved phrase fits well, a clearly transcribed sentence is spoken as heard rather
 * than thrown away. Short, ambiguous sounds (1–2 words) still ask with cards; nothing clear → ask again.
 */
export const AS_HEARD = {
  /** At least this many sounds (phonetic letters), so "uh" / "mm" never get spoken. */
  MIN_LETTERS: 3,
  /** A sentence this long is the speaker's own words, not a slurred phrase. */
  SENTENCE_WORDS: 3,
  /** At or above this, a saved phrase is a confident match and wins. */
  PHRASE_WINS: 0.8,
  /** A full sentence replaces the cards only while the best phrase is this unsure; above it, cards are shown. */
  SENTENCE_OVER_CARDS_MAX: 0.55,
  /** Phrase cards shown under the heard sentence as alternatives, if at least this likely. */
  ALTERNATIVES: 2,
  ALTERNATIVE_MIN_CONF: 0.25,
  /**
   * More words than this is not a request from the speaker (people with dysarthria speak in short bursts): it is a
   * TV, a call or other people in the room. It is not said aloud and cannot raise an emergency.
   */
  MAX_WORDS: 20,
  /** Heard text this close to a saved phrase's full text (any language) → speak that phrase. */
  EXACT_PHRASE_SIM: 0.95,
  /** Heard sounds this close to a form the speaker already confirmed → that phrase, not the raw transcript. */
  LEARNED_FORM_SIM: 0.9,
} as const;

const FILLERS = new Set(['uh', 'um', 'umm', 'hmm', 'mm', 'ah', 'oh', 'eh', 'haan', 'hm']);

export function clearSpeech(text: string): boolean {
  if (isNoiseTranscript(text) || looksLikeLoop(text) || wordCount(text) > AS_HEARD.MAX_WORDS) return false;
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !FILLERS.has(w));
  // Count sounds, not script characters: Tamil/Devanagari vowel signs are separate code points ("போர்வை" = porvai).
  const letters = toPhonetic(words.join(' ')).replace(/\s+/g, '').length;
  if (letters < AS_HEARD.MIN_LETTERS) return false;
  // Whisper's noise artefacts: one word repeated.
  if (words.length >= 3 && new Set(words).size === 1) return false;
  // Latin-script "words" with no vowel at all ("brrk zz") are noise, not speech.
  const latin = words.filter((w) => /^[a-z]+$/.test(w));
  if (latin.length && latin.filter((w) => /[aeiouy]/.test(w)).length < latin.length / 2) return false;
  return true;
}

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Decide whether to speak the transcript itself. Emergencies always keep their phrase on card 1. */
export function routeAsHeard(route: Route, topConfidence: number, heardText: string, emergency: boolean): boolean {
  if (emergency || route === 'speak' || topConfidence >= AS_HEARD.PHRASE_WINS || !clearSpeech(heardText)) return false;
  // A single word that matched no phrase, intent or rule is most likely misheard: show "didn't catch that"
  // instead of speaking it.
  if (wordCount(heardText) < 2) return false;
  if (route === 'retry') return true;
  // 'pick' on a full sentence: the speaker's own words, unless a phrase is a fairly good match (then: cards).
  return wordCount(heardText) >= AS_HEARD.SENTENCE_WORDS && topConfidence < AS_HEARD.SENTENCE_OVER_CARDS_MAX;
}

export function asHeardCandidate(heardText: string, spokenLang: string | undefined): ApiCandidate {
  const text = heardText.trim();
  return {
    phraseId: null,
    text,
    meaningEn: text,
    confidence: 0,
    icon: '🗣️',
    isEmergency: false,
    texts: { en: text, ...(spokenLang === 'ta' || spokenLang === 'hi' ? { [spokenLang]: text } : {}) },
    freeText: true,
    medicalCapped: false,
    asHeard: true,
  };
}

export type UnderstandResult = {
  utteranceId: number;
  heardText: string;
  heardPhonetic: string;
  candidates: ApiCandidate[];
  route: Route;
  emergency: boolean;
  emergencyReason?: string;
  decoderEngine: 'phonetic' | 'hybrid';
  decodeMs: number;
  /** Long speech or Whisper noise: probably not the speaker (TV, other people). Nothing was said aloud. */
  background?: boolean;
  /** "How it decided" panel. */
  bandit: { contextKey: string; posteriorMean: number; pulls: number; explored: boolean } | null;
  explain: { phonetic: Candidate[]; fused: FusedCandidate[] | null };
  /** The last time this speaker made (almost) this same sound — powers "Understood faster than last time". */
  previous: { utteranceId: number; confidence: number; route: Route } | null;
};

/** Heard forms this similar count as "the same sound" for the faster-than-last-time comparison. */
const SAME_SOUND = 0.9;

export class UnknownProfileError extends Error {}

export type Prepared = {
  profile: ProfileRecord;
  phrases: PhraseRecord[];
  result: DecodeResult;
  prev: { id: number; confidence: number } | undefined;
};

/** Phonetic decode (always runs; it is the grounding for the hybrid path too). */
function prepare(deps: UnderstandDeps, args: UnderstandArgs): Prepared {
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
  const result = decode({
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
    spokenLang: args.spokenLang,
  });
  return { profile, phrases, result, prev };
}

function phraseCandidate(p: PhraseRecord, confidence: number, medicalCapped = false): ApiCandidate {
  return {
    phraseId: p.id,
    text: p.textNative ?? p.meaningEn,
    meaningEn: p.meaningEn,
    confidence,
    icon: p.icon,
    isEmergency: p.isEmergency,
    texts: textsFor(p),
    freeText: false,
    medicalCapped,
  };
}

/** Phrase by id from the speaker's bank; decoder candidates always come from that bank (invariant). */
function phraseLookup(phrases: PhraseRecord[]): (id: number) => PhraseRecord {
  const byId = new Map(phrases.map((p) => [p.id, p]));
  return (id) => {
    const p = byId.get(id);
    if (!p) throw new Error(`phrase ${id} is not in the speaker's bank`);
    return p;
  };
}

/** The saved phrase with this English meaning (case-insensitive), if the speaker has it. */
function phraseByMeaning(phrases: PhraseRecord[], meaningEn: string | undefined): PhraseRecord | undefined {
  if (!meaningEn) return undefined;
  const want = meaningEn.toLowerCase();
  return phrases.find((p) => p.meaningEn.toLowerCase() === want);
}

/** What will be shown/said: the cards in order, the route, and the emergency decision. */
export type Decision = { candidates: ApiCandidate[]; route: Route; emergency: boolean; emergencyReason?: string };

/** Everything a decision step may read. Steps are pure: (decision, context) → decision. */
type StepCtx = { args: UnderstandArgs; result: DecodeResult; phrases: PhraseRecord[]; lang: RepairLang; background: boolean };

/** Keeps the alternatives shown under a repaired sentence: saved phrases with some support, at most a few. */
function alternatives(candidates: ApiCandidate[], exceptPhraseId?: number | null): ApiCandidate[] {
  return candidates
    .filter(
      (c) =>
        (exceptPhraseId === undefined || c.phraseId !== exceptPhraseId) && !c.freeText && c.confidence >= AS_HEARD.ALTERNATIVE_MIN_CONF,
    )
    .slice(0, AS_HEARD.ALTERNATIVES);
}

/** A fused (AI + phonetic) candidate as an API card. */
function fusedCard(f: FusedCandidate, phraseOf: (id: number) => PhraseRecord, replyLang: string): ApiCandidate {
  if (f.phraseId !== null) return phraseCandidate(phraseOf(f.phraseId), f.confidence, f.medicalCapped);
  const native = f.textReply && (replyLang === 'ta' || replyLang === 'hi') ? { [replyLang]: f.textReply } : {};
  return {
    phraseId: null,
    text: f.textReply ?? f.textEn,
    meaningEn: f.textEn,
    confidence: f.confidence,
    icon: f.icon,
    isEmergency: false,
    texts: { en: f.textEn, ...native },
    freeText: true,
    medicalCapped: f.medicalCapped,
  };
}

/**
 * Emergency override on the hybrid path (same rule as keyless): a phonetic keyword/phrase, or a fused emergency
 * phrase ≥ 0.35, makes the emergency phrase card 1 and stops auto-speaking.
 */
function emergencyOverride(d: Decision, prep: Prepared): Decision {
  const { phrases, result } = prep;
  // (phrase ids are numbers; an undefined forcedId finds nothing)
  const fusedEmergency = d.candidates.find((c) => c.isEmergency && c.confidence >= DECODER.EMERGENCY_PHRASE_MIN_CONF);
  const emergency = d.emergency || Boolean(fusedEmergency);
  const emergencyReason = !d.emergency && fusedEmergency ? `phrase "${fusedEmergency.meaningEn}"` : d.emergencyReason;
  const forcedId = result.emergency ? result.candidates[0]?.phraseId : fusedEmergency?.phraseId;
  const forcedPhrase = phrases.find((p) => p.id === forcedId);
  if (!emergency || !forcedPhrase) return { ...d, emergency, emergencyReason };
  const forced =
    d.candidates.find((c) => c.phraseId === forcedPhrase.id) ?? phraseCandidate(forcedPhrase, result.candidates[0]?.confidence ?? 0);
  if (d.candidates[0] === forced) return { ...d, emergency, emergencyReason };
  return {
    candidates: [forced, ...d.candidates.filter((c) => c !== forced)].slice(0, DECODER.TOP_N),
    route: d.route === 'speak' ? 'pick' : d.route,
    emergency,
    emergencyReason,
  };
}

/** Phonetic cards, or (hybrid) the fused cards with the emergency override applied. */
function initialDecision(prep: Prepared, fused: FusedCandidate[] | null, replyLang: string): Decision {
  const { phrases, result } = prep;
  const phraseOf = phraseLookup(phrases);
  if (!fused) {
    return {
      candidates: result.candidates.map((c) => phraseCandidate(phraseOf(c.phraseId), c.confidence)),
      route: result.route,
      emergency: result.emergency,
      emergencyReason: result.emergencyReason,
    };
  }
  const candidates = fused.map((f) => fusedCard(f, phraseOf, replyLang));
  const d: Decision = {
    candidates,
    route: routeFor(candidates[0]?.confidence ?? 0),
    emergency: result.emergency,
    emergencyReason: result.emergencyReason,
  };
  return emergencyOverride(d, prep);
}

/** Background speech (a TV, other people) or a Whisper artefact: never spoken, never an emergency. */
export function isBackground(heardText: string): boolean {
  return (
    Boolean(heardText.trim()) && (wordCount(heardText) > AS_HEARD.MAX_WORDS || isNoiseTranscript(heardText) || looksLikeLoop(heardText))
  );
}

function silenceBackground(d: Decision, s: StepCtx): Decision {
  return s.background ? { ...d, emergency: false, emergencyReason: undefined, route: 'retry' } : d;
}

/**
 * The speaker said a saved phrase word for word (e.g. "I need the toilet"): that phrase, spoken — even when
 * similar phrases ("I need my medicine") split the calibrated confidence. Never over an emergency or a medical cap.
 */
function preferExactPhrase(d: Decision, s: StepCtx): Decision {
  if (s.background || d.emergency || d.route === 'speak') return d;
  const exact = s.result.candidates.find(
    (c) => (c.match.kind === 'native' || c.match.kind === 'meaning') && c.match.rawSimilarity >= AS_HEARD.EXACT_PHRASE_SIM,
  );
  const card = exact && d.candidates.find((c) => c.phraseId === exact.phraseId && !c.medicalCapped);
  return card ? { ...d, candidates: [card, ...d.candidates.filter((c) => c !== card)], route: 'speak' } : d;
}

/**
 * Sentence repair, step 1 — phrase bank: telegraphic speech whose content words are exactly a saved phrase
 * ("i sleep now" → "I want to sleep now") is spoken as that phrase's full sentence.
 */
function repairFromPhraseBank(d: Decision, s: StepCtx): Decision {
  if (s.background || d.emergency || d.route === 'speak' || !clearSpeech(s.args.heardText)) return d;
  const bank = phraseBankMatch(s.args.heardText, s.lang, s.phrases);
  if (!bank) return d;
  const base = d.candidates.find((c) => c.phraseId === bank.phrase.id) ?? phraseCandidate(bank.phrase, 0);
  const card: ApiCandidate = {
    ...base,
    text: bank.sentence,
    texts: { ...base.texts, [s.lang]: bank.sentence },
    repairedFrom: s.args.heardText.trim(),
    repairBy: 'phrase',
  };
  return { ...d, candidates: [card, ...alternatives(d.candidates, bank.phrase.id)], route: 'say' };
}

/**
 * Step 1b — everyday intents: broken speech in any of the three languages (or mixed), one keyword is enough
 * ("sleep me", "thanni venum please", "TV podu") → one complete sentence in the listener's language.
 * Never over: a form the speaker taught (their own phrase wins), or a medical reading capped for confirmation.
 */
/** A taught speech form (the speaker's own phrase) is the top phonetic match. */
function taughtFormMatched(s: StepCtx): boolean {
  const top = s.result.candidates[0]?.match;
  return top?.kind === 'variant' && top.rawSimilarity >= AS_HEARD.LEARNED_FORM_SIM;
}

function intentAllowed(d: Decision, s: StepCtx): boolean {
  if (d.route === 'say' || d.route === 'speak' || s.background || d.emergency) return false;
  return !taughtFormMatched(s) && !d.candidates[0]?.medicalCapped && clearSpeech(s.args.heardText);
}

function repairFromIntent(d: Decision, s: StepCtx): Decision {
  if (!intentAllowed(d, s)) return d;
  const m = matchIntent(s.args.heardText);
  if (!m) return d;
  const out = repairLang(s.args.replyLang ?? s.args.spokenLang, s.args.heardText);
  const bankPhrase = phraseByMeaning(s.phrases, m.intent.phrase);
  const base = bankPhrase ? (d.candidates.find((c) => c.phraseId === bankPhrase.id) ?? phraseCandidate(bankPhrase, 0)) : null;
  const sentence = m.sentence(out);
  const card: ApiCandidate = base
    ? { ...base, text: sentence, texts: { ...base.texts, [out]: sentence }, repairedFrom: s.args.heardText.trim(), repairBy: 'phrase' }
    : repairedCandidate(sentence, s.args.heardText, out, 'rule', m.sentence('en'));
  return { ...d, candidates: [card, ...alternatives(d.candidates, card.phraseId)], route: 'say' };
}

/**
 * Step 2 — a clear sentence that is not a saved phrase: keyless rules for common telegraphic patterns,
 * otherwise the words exactly as heard. An AI decoder's own reading, or a taught form, wins over this.
 */
function sayAsHeard(d: Decision, s: StepCtx): Decision {
  const aiSentence = d.candidates.some((c) => c.freeText && c.confidence >= 0.5);
  if (
    d.route === 'say' ||
    aiSentence ||
    taughtFormMatched(s) ||
    !routeAsHeard(d.route, d.candidates[0]?.confidence ?? 0, s.args.heardText, d.emergency)
  )
    return d;
  const rule = ruleRepair(s.args.heardText, s.lang);
  const first = rule
    ? repairedCandidate(rule.sentence, s.args.heardText, s.lang, 'rule')
    : asHeardCandidate(s.args.heardText, s.args.spokenLang);
  return { ...d, candidates: [first, ...alternatives(d.candidates)], route: 'say' };
}

/** The decision for an utterance: initial cards, then each rule in order of precedence. Pure. */
export function decide(args: UnderstandArgs, prep: Prepared, fused: FusedCandidate[] | null): { decision: Decision; background: boolean } {
  const replyLang = args.replyLang ?? prep.profile.replyLang;
  const ctx: StepCtx = {
    args,
    result: prep.result,
    phrases: prep.phrases,
    lang: repairLang(args.spokenLang, args.heardText),
    background: isBackground(args.heardText),
  };
  const steps = [silenceBackground, preferExactPhrase, repairFromPhraseBank, repairFromIntent, sayAsHeard];
  const decision = steps.reduce((d, step) => step(d, ctx), initialDecision(prep, fused, replyLang));
  return { decision, background: ctx.background };
}

/** Persist the utterance + one bandit event per phrase card shown. Returns the utterance id. */
function persist(deps: UnderstandDeps, args: UnderstandArgs, prep: Prepared, candidates: ApiCandidate[], hybrid: boolean): number {
  const { profile, result } = prep;
  const top = candidates.find((c) => !c.asHeard) ?? candidates[0];
  const utteranceId = deps.repo.createUtterance({
    profileId: profile.id,
    heardText: args.heardText,
    engineStt: args.sttEngine ?? null,
    engineDecoder: hybrid ? 'hybrid' : 'phonetic',
    topPhraseId: top?.phraseId ?? null,
    confidence: hybrid ? (top?.confidence ?? 0) : result.topConfidence,
  });
  const poolKey = new Map(result.pool.map((p) => [p.phraseId, p.contextKey]));
  const thetaOf = new Map(result.candidates.map((c) => [c.phraseId, c.theta ?? 0]));
  const fallbackKey = result.pool[0] ? withSimBucket(result.pool[0].contextKey, 'low') : null;
  deps.repo.addBanditEvents(
    candidates.flatMap((c, i) => {
      const key = c.phraseId !== null ? (poolKey.get(c.phraseId) ?? fallbackKey) : null;
      return c.phraseId !== null && key
        ? [
            {
              profileId: profile.id,
              utteranceId,
              phraseId: c.phraseId,
              contextKey: key,
              sampledTheta: thetaOf.get(c.phraseId) ?? 0,
              rankShown: i + 1,
              reward: null,
            },
          ]
        : [];
    }),
  );
  return utteranceId;
}

/** Decide, persist, and shape the API response. */
function finalize(deps: UnderstandDeps, args: UnderstandArgs, prep: Prepared, fused: FusedCandidate[] | null): UnderstandResult {
  const { result, prev } = prep;
  const { decision, background } = decide(args, prep, fused);
  const utteranceId = persist(deps, args, prep, decision.candidates, Boolean(fused));
  const ptop = result.candidates[0];
  return {
    utteranceId,
    heardText: args.heardText,
    heardPhonetic: result.heardPhonetic,
    candidates: decision.candidates,
    route: decision.route,
    emergency: decision.emergency,
    emergencyReason: decision.emergencyReason,
    decoderEngine: fused ? 'hybrid' : 'phonetic',
    decodeMs: Math.round(result.ms * 100) / 100,
    bandit: ptop?.posterior
      ? { contextKey: ptop.contextKey, posteriorMean: round(ptop.posterior.mean), pulls: ptop.posterior.pulls, explored: result.explored }
      : null,
    explain: { phonetic: result.candidates, fused },
    previous: prev ? { utteranceId: prev.id, confidence: prev.confidence, route: routeFor(prev.confidence) } : null,
    ...(background ? { background: true } : {}),
  };
}

/** Keyless path: transcript → phonetic decode → persisted utterance. (Used by tests and the simulation too.) */
export function understandText(deps: UnderstandDeps, args: UnderstandArgs): UnderstandResult {
  return finalize(deps, args, prepare(deps, args), null);
}

function hhmm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Full path: phonetic decode, then — only when an LLM decoder is configured — the AI reading fused with it.
 * Any LLM failure (timeout, refusal, bad JSON) leaves the phonetic result exactly as in the keyless path.
 */
export async function understand(deps: UnderstandDeps, args: UnderstandArgs): Promise<UnderstandResult> {
  const prep = prepare(deps, args);
  if (!deps.llm || !args.heardText.trim()) return withLlmRepair(deps, args, finalize(deps, args, prep, null));

  const started = Date.now();
  const llm = await deps.llm({
    heardText: args.heardText,
    profile: prep.profile,
    localTime: hhmm(args.localMinutes),
    replyLang: args.replyLang ?? prep.profile.replyLang,
    phrases: prep.phrases,
    pairs: deps.repo.recentConfirmedPairs(prep.profile.id, LLM_DECODER.RECENT_PAIRS),
    turns: args.sessionId ? deps.repo.recentTurns(args.sessionId, LLM_DECODER.RECENT_TURNS) : [],
    phonetic: prep.result.candidates.map((c) => ({
      phraseId: c.phraseId,
      meaningEn: phraseLookup(prep.phrases)(c.phraseId).meaningEn,
      confidence: c.confidence,
    })),
  });
  if (!llm) {
    log.warn('decoder_fallback', { to: 'phonetic', ms: Date.now() - started });
    return withLlmRepair(deps, args, finalize(deps, args, prep, null));
  }
  return withLlmRepair(deps, args, finalize(deps, args, prep, fuse(llm, prep.result.pool, prep.phrases)));
}

/**
 * Sentence repair, step 3 (only with an LLM key): when no saved phrase fits, ask for one short, polite sentence —
 * and use it only if acceptLlmRepair() finds nothing added. Otherwise the keyless rule / as-heard result stands.
 */
async function withLlmRepair(deps: UnderstandDeps, args: UnderstandArgs, r: UnderstandResult): Promise<UnderstandResult> {
  const first = r.candidates[0];
  if (!deps.repairer || r.route !== 'say' || !first || !(first.asHeard || first.repairBy === 'rule')) return r;
  const heardLang = repairLang(args.spokenLang, args.heardText);
  const listenerLang = repairLang(args.replyLang ?? heardLang, args.heardText);
  const out = await deps.repairer({ heard: args.heardText.trim(), heardLang, listenerLang }).catch(() => null);
  if (!out) return r;
  const ok = acceptLlmRepair(args.heardText, heardLang, listenerLang, out);
  if (!ok.ok) {
    log.warn('repair_rejected', { reason: ok.reason });
    return r;
  }
  const card = repairedCandidate(ok.sentence, args.heardText, listenerLang, 'ai', ok.english);
  return { ...r, candidates: [card, ...r.candidates.slice(1)] };
}

function round(x: number) {
  return Math.round(x * 1000) / 1000;
}
