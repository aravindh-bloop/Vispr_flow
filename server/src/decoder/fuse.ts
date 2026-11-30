/**
 * Hybrid fusion of LLM readings with the phonetic decoder (Phase 4).
 *   LLM candidate matching a phrase:  conf = 0.6·llm + 0.4·phonetic(phrase)
 *   LLM free-text sentence:           conf = 0.85·llm   (ungrounded → penalised), freeText
 *   phonetic candidate the LLM ignored: conf = 0.4·phonetic
 *   Medical safety: anything about pain, medicine, dose, breathing or a body part is capped at 0.79,
 *   so it is never auto-spoken — the speaker must confirm. (Emergency keywords still trigger emergency.)
 */
import type { LlmCandidate } from './llm.js';
import type { PhraseRecord } from './types.js';

export const FUSION = {
  LLM_WEIGHT: 0.6,
  PHONETIC_WEIGHT: 0.4,
  FREE_TEXT_FACTOR: 0.85,
  MEDICAL_CAP: 0.79,
  TOP_N: 3,
} as const;

/** English words that make a candidate medical. Deliberately broad: over-asking is the safe failure. */
export const MEDICAL_TERMS = [
  'pain',
  'painful',
  'hurt',
  'hurts',
  'hurting',
  'ache',
  'aches',
  'aching',
  'sore',
  'sick',
  'fever',
  'dizzy',
  'vomit',
  'vomiting',
  'nausea',
  'bleeding',
  'blood',
  'medicine',
  'medicines',
  'medication',
  'meds',
  'tablet',
  'tablets',
  'pill',
  'pills',
  'dose',
  'dosage',
  'insulin',
  'injection',
  'inhaler',
  'drug',
  'drugs',
  'syrup',
  'breath',
  'breathe',
  'breathing',
  'breathless',
  'choking',
  'cough',
  'oxygen',
  'head',
  'chest',
  'heart',
  'stomach',
  'belly',
  'leg',
  'legs',
  'arm',
  'arms',
  'back',
  'neck',
  'throat',
  'eye',
  'eyes',
  'ear',
  'ears',
  'tooth',
  'teeth',
  'knee',
  'knees',
  'foot',
  'feet',
  'hand',
  'hands',
  'shoulder',
  'hip',
  'skin',
  'mouth',
  'tongue',
  'bp',
  'sugar',
  'pressure',
];
const MEDICAL_RE = new RegExp(`\\b(${MEDICAL_TERMS.join('|')})\\b`, 'i');

/** True when the English text mentions a medical term (pain, medicine, breathing…): those are capped for confirmation. */
export function isMedical(textEn: string): boolean {
  return MEDICAL_RE.test(textEn);
}

export type FusedCandidate = {
  phraseId: number | null;
  textEn: string;
  /** LLM's rendering in the reply language (free text only; bank phrases use their stored texts). */
  textReply: string | null;
  confidence: number;
  llmConfidence: number | null;
  phoneticConfidence: number | null;
  freeText: boolean;
  medicalCapped: boolean;
  isEmergency: boolean;
  icon: string | null;
};

/**
 * Fuses the LLM's candidates with the phonetic pool (weights in FUSION): a bank phrase scores
 * 0.6·llm + 0.4·phonetic, a free-text sentence 0.85·llm, a phrase only the phonetic decoder found 0.4·phonetic;
 * medical content is capped at 0.79 so it is never auto-spoken. Returns the top candidates.
 */
export function fuse(
  llm: LlmCandidate[],
  phoneticPool: { phraseId: number; confidence: number }[],
  phrases: PhraseRecord[],
): FusedCandidate[] {
  const phon = new Map(phoneticPool.map((p) => [p.phraseId, p.confidence]));
  const byId = new Map(phrases.map((p) => [p.id, p]));
  const out = new Map<string, FusedCandidate>();
  const put = (key: string, c: FusedCandidate) => {
    const prev = out.get(key);
    if (!prev || c.confidence > prev.confidence) out.set(key, c);
  };

  for (const c of llm) {
    const phrase = c.phraseId !== null ? byId.get(c.phraseId) : undefined;
    if (phrase) {
      const p = phon.get(phrase.id) ?? 0;
      put(`p${phrase.id}`, {
        phraseId: phrase.id,
        textEn: phrase.meaningEn,
        textReply: null,
        confidence: FUSION.LLM_WEIGHT * c.confidence + FUSION.PHONETIC_WEIGHT * p,
        llmConfidence: c.confidence,
        phoneticConfidence: p,
        freeText: false,
        medicalCapped: false,
        isEmergency: phrase.isEmergency,
        icon: phrase.icon,
      });
    } else {
      put(`t${c.textEn.toLowerCase()}`, {
        phraseId: null,
        textEn: c.textEn,
        textReply: c.textReply || null,
        confidence: FUSION.FREE_TEXT_FACTOR * c.confidence,
        llmConfidence: c.confidence,
        phoneticConfidence: null,
        freeText: true,
        medicalCapped: false,
        isEmergency: false,
        icon: '💬',
      });
    }
  }

  for (const { phraseId, confidence } of phoneticPool) {
    const phrase = byId.get(phraseId);
    if (!phrase || out.has(`p${phraseId}`)) continue;
    put(`p${phraseId}`, {
      phraseId,
      textEn: phrase.meaningEn,
      textReply: null,
      confidence: FUSION.PHONETIC_WEIGHT * confidence,
      llmConfidence: null,
      phoneticConfidence: confidence,
      freeText: false,
      medicalCapped: false,
      isEmergency: phrase.isEmergency,
      icon: phrase.icon,
    });
  }

  return [...out.values()]
    .map((c) =>
      isMedical(c.textEn) && c.confidence > FUSION.MEDICAL_CAP ? { ...c, confidence: FUSION.MEDICAL_CAP, medicalCapped: true } : c,
    )
    .map((c) => ({ ...c, confidence: Math.round(c.confidence * 1000) / 1000 }))
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, FUSION.TOP_N);
}
