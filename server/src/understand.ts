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
    phraseId: null, text: sentence, meaningEn: english ?? sentence, confidence: 0, icon: '💬', isEmergency: false,
    texts: { en: english ?? sentence, ...(lang === 'ta' || lang === 'hi' ? { [lang]: sentence } : {}) },
    freeText: true, medicalCapped: false, repairedFrom: heard.trim(), repairBy: by,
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
  const words = text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean).filter((w) => !FILLERS.has(w));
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
    phraseId: null, text, meaningEn: text, confidence: 0, icon: '🗣️', isEmergency: false,
    texts: { en: text, ...(spokenLang === 'ta' || spokenLang === 'hi' ? { [spokenLang]: text } : {}) },
    freeText: true, medicalCapped: false, asHeard: true,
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

type Prepared = {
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
    phraseId: p.id, text: p.textNative ?? p.meaningEn, meaningEn: p.meaningEn, confidence, icon: p.icon, isEmergency: p.isEmergency,
    texts: textsFor(p), freeText: false, medicalCapped,
  };
}

/** Persist the utterance + one bandit event per phrase card shown, and shape the API response. */
function finalize(deps: UnderstandDeps, args: UnderstandArgs, prep: Prepared, fused: FusedCandidate[] | null): UnderstandResult {
  const { profile, phrases, result, prev } = prep;
  const byId = new Map(phrases.map((p) => [p.id, p]));
  const replyLang = args.replyLang ?? profile.replyLang;

  let candidates: ApiCandidate[];
  let route: Route;
  let emergency = result.emergency;
  let emergencyReason = result.emergencyReason;

  if (!fused) {
    candidates = result.candidates.map((c) => phraseCandidate(byId.get(c.phraseId)!, c.confidence));
    route = result.route;
  } else {
    candidates = fused.map((f) =>
      f.phraseId !== null
        ? phraseCandidate(byId.get(f.phraseId)!, f.confidence, f.medicalCapped)
        : {
            phraseId: null, text: f.textReply ?? f.textEn, meaningEn: f.textEn, confidence: f.confidence, icon: f.icon, isEmergency: false,
            texts: { en: f.textEn, ...(f.textReply && (replyLang === 'ta' || replyLang === 'hi') ? { [replyLang]: f.textReply } : {}) },
            freeText: true, medicalCapped: f.medicalCapped,
          },
    );
    route = routeFor(candidates[0]?.confidence ?? 0);
    // Emergency override (same rule as keyless): phonetic keyword/phrase, or a fused emergency phrase ≥ 0.35.
    const fusedEmergency = candidates.find((c) => c.isEmergency && c.confidence >= DECODER.EMERGENCY_PHRASE_MIN_CONF);
    if (!emergency && fusedEmergency) {
      emergency = true;
      emergencyReason = `phrase "${fusedEmergency.meaningEn}"`;
    }
    const forcedId = result.emergency ? result.candidates[0]?.phraseId : fusedEmergency?.phraseId;
    if (emergency && forcedId != null) {
      const forced = candidates.find((c) => c.phraseId === forcedId) ?? (byId.get(forcedId) && phraseCandidate(byId.get(forcedId)!, result.candidates[0]?.confidence ?? 0));
      if (forced && candidates[0] !== forced) {
        candidates = [forced, ...candidates.filter((c) => c !== forced)].slice(0, DECODER.TOP_N);
        if (route === 'speak') route = 'pick';
      }
    }
  }

  // Background speech (a TV, other people) or a Whisper artefact: never spoken, never an emergency.
  const background = Boolean(args.heardText.trim()) && (wordCount(args.heardText) > AS_HEARD.MAX_WORDS || isNoiseTranscript(args.heardText) || looksLikeLoop(args.heardText));
  if (background) {
    emergency = false;
    emergencyReason = undefined;
    route = 'retry';
  }

  // The speaker said a saved phrase word for word (e.g. "I need the toilet"): that phrase, spoken — even when
  // similar phrases ("I need my medicine") split the calibrated confidence. Never over an emergency or a medical cap.
  if (!background && !emergency && route !== 'speak') {
    const exact = result.candidates.find((c) => (c.match.kind === 'native' || c.match.kind === 'meaning') && c.match.rawSimilarity >= AS_HEARD.EXACT_PHRASE_SIM);
    const card = exact && candidates.find((c) => c.phraseId === exact.phraseId && !c.medicalCapped);
    if (card) {
      candidates = [card, ...candidates.filter((c) => c !== card)];
      route = 'speak';
    }
  }

  // Sentence repair, step 1 — phrase bank: telegraphic speech whose content words are exactly a saved phrase
  // ("i sleep now" → "I want to sleep now") is spoken as that phrase's full sentence.
  const lang = repairLang(args.spokenLang, args.heardText);
  if (!background && !emergency && route !== 'speak' && clearSpeech(args.heardText)) {
    const bank = phraseBankMatch(args.heardText, lang, phrases);
    if (bank) {
      const base = candidates.find((c) => c.phraseId === bank.phrase.id) ?? phraseCandidate(bank.phrase, 0);
      const card: ApiCandidate = { ...base, text: bank.sentence, texts: { ...base.texts, [lang]: bank.sentence }, repairedFrom: args.heardText.trim(), repairBy: 'phrase' };
      candidates = [card, ...candidates.filter((c) => c.phraseId !== bank.phrase.id && !c.freeText && c.confidence >= AS_HEARD.ALTERNATIVE_MIN_CONF).slice(0, AS_HEARD.ALTERNATIVES)];
      route = 'say';
    }
  }

  // Step 1b — everyday intents: broken speech in any of the three languages (or mixed), one keyword is enough
  // ("sleep me", "thanni venum please", "TV podu") → one complete sentence in the listener's language.
  // Never over: a form the speaker taught (their own phrase wins), or a medical reading capped for confirmation.
  const taught = result.candidates[0]?.match.kind === 'variant' && result.candidates[0].match.rawSimilarity >= AS_HEARD.LEARNED_FORM_SIM;
  if (route !== 'say' && route !== 'speak' && !background && !emergency && !taught && !candidates[0]?.medicalCapped && clearSpeech(args.heardText)) {
    const m = matchIntent(args.heardText);
    if (m) {
      const out = repairLang(args.replyLang ?? args.spokenLang, args.heardText);
      const bankPhrase = m.intent.phrase ? phrases.find((p) => p.meaningEn.toLowerCase() === m.intent.phrase!.toLowerCase()) : undefined;
      const base = bankPhrase ? candidates.find((c) => c.phraseId === bankPhrase.id) ?? phraseCandidate(bankPhrase, 0) : null;
      const sentence = m.sentence(out);
      const card: ApiCandidate = base
        ? { ...base, text: sentence, texts: { ...base.texts, [out]: sentence }, repairedFrom: args.heardText.trim(), repairBy: 'phrase' }
        : repairedCandidate(sentence, args.heardText, out, 'rule', m.sentence('en'));
      candidates = [card, ...candidates.filter((c) => c.phraseId !== card.phraseId && !c.freeText && c.confidence >= AS_HEARD.ALTERNATIVE_MIN_CONF).slice(0, AS_HEARD.ALTERNATIVES)];
      route = 'say';
    }
  }

  // With an AI decoder, its own reading of a new sentence (translated, scored) beats the raw transcript.
  const aiSentence = candidates.some((c) => c.freeText && c.confidence >= 0.5);
  const ptopMatch = result.candidates[0]?.match;
  const learnedForm = ptopMatch?.kind === 'variant' && ptopMatch.rawSimilarity >= AS_HEARD.LEARNED_FORM_SIM;
  if (route !== 'say' && !aiSentence && !learnedForm && routeAsHeard(route, candidates[0]?.confidence ?? 0, args.heardText, emergency)) {
    // Step 2 — keyless rules for common telegraphic patterns; otherwise the words exactly as heard.
    const rule = ruleRepair(args.heardText, lang);
    candidates = [
      rule ? repairedCandidate(rule.sentence, args.heardText, lang, 'rule') : asHeardCandidate(args.heardText, args.spokenLang),
      ...candidates.filter((c) => !c.freeText && c.confidence >= AS_HEARD.ALTERNATIVE_MIN_CONF).slice(0, AS_HEARD.ALTERNATIVES),
    ];
    route = 'say';
  }

  const top = candidates.find((c) => !c.asHeard) ?? candidates[0];
  const utteranceId = deps.repo.createUtterance({
    profileId: profile.id,
    heardText: args.heardText,
    engineStt: args.sttEngine ?? null,
    engineDecoder: fused ? 'hybrid' : 'phonetic',
    topPhraseId: top?.phraseId ?? null,
    confidence: fused ? (top?.confidence ?? 0) : result.topConfidence,
  });

  const poolKey = new Map(result.pool.map((p) => [p.phraseId, p.contextKey]));
  const thetaOf = new Map(result.candidates.map((c) => [c.phraseId, c.theta ?? 0]));
  const fallbackKey = result.pool[0] ? withSimBucket(result.pool[0].contextKey, 'low') : null;
  deps.repo.addBanditEvents(
    candidates.flatMap((c, i) => {
      const key = c.phraseId !== null ? poolKey.get(c.phraseId) ?? fallbackKey : null;
      return c.phraseId !== null && key
        ? [{ profileId: profile.id, utteranceId, phraseId: c.phraseId, contextKey: key, sampledTheta: thetaOf.get(c.phraseId) ?? 0, rankShown: i + 1, reward: null }]
        : [];
    }),
  );

  const ptop = result.candidates[0];
  return {
    utteranceId,
    heardText: args.heardText,
    heardPhonetic: result.heardPhonetic,
    candidates,
    route,
    emergency,
    emergencyReason,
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
  const byId = new Map(prep.phrases.map((p) => [p.id, p]));
  const llm = await deps.llm({
    heardText: args.heardText,
    profile: prep.profile,
    localTime: hhmm(args.localMinutes),
    replyLang: args.replyLang ?? prep.profile.replyLang,
    phrases: prep.phrases,
    pairs: deps.repo.recentConfirmedPairs(prep.profile.id, LLM_DECODER.RECENT_PAIRS),
    turns: args.sessionId ? deps.repo.recentTurns(args.sessionId, LLM_DECODER.RECENT_TURNS) : [],
    phonetic: prep.result.candidates.map((c) => ({ phraseId: c.phraseId, meaningEn: byId.get(c.phraseId)!.meaningEn, confidence: c.confidence })),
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
