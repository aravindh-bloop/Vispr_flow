/**
 * Cloud meaning decoder: asks an LLM for 3 readings of a slurred transcript, grounded in this speaker's
 * phrase bank, their own past (heard → meant) pairs, routine, conversation and the phonetic candidates.
 * Returns null on any failure; the caller then uses the phonetic result unchanged.
 */
import { z } from 'zod';
import { generateJson, type JsonSchema } from '../llm/client.js';
import type { PhraseRecord, ProfileRecord } from './types.js';

export const LLM_DECODER = {
  /** Spec: the 30 most recent confirmed (heard → meant) pairs. */
  RECENT_PAIRS: 30,
  RECENT_TURNS: 6,
  CANDIDATES: 3,
  MAX_OUTPUT_TOKENS: 600,
} as const;

export const SYSTEM_PROMPT = [
  'You decode slurred speech from a person with dysarthria.',
  "Favour this speaker's own past pairs over dictionary words.",
  'Prefer short, everyday requests.',
  'Never add facts, symptoms, names or numbers that were not plausibly said.',
  'If unsure, lower confidence.',
  'Output exactly 3 candidates.',
  '',
  'Input is JSON. "heard" is a speech-to-text transcript (often garbled; may be in Tamil, Hindi or Latin script).',
  'For each candidate give: text_en (what they mean, in plain English, first person, as the speaker would say it);',
  'text_reply_lang (the same sentence in the language code "reply_lang", in its native script);',
  'matches_phrase_id (the id from "phrase_bank" if the meaning is that phrase, otherwise null);',
  'confidence (0 to 1, how likely this is what they meant).',
].join('\n');

/** Strict-mode compatible: every property required, no additional properties, nullable via type union. */
export const CANDIDATES_SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['candidates'],
  properties: {
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text_en', 'text_reply_lang', 'matches_phrase_id', 'confidence'],
        properties: {
          text_en: { type: 'string' },
          text_reply_lang: { type: 'string' },
          matches_phrase_id: { type: ['integer', 'null'] },
          confidence: { type: 'number' },
        },
      },
    },
  },
};

const OutputSchema = z.object({
  candidates: z
    .array(
      z.object({
        text_en: z.string().trim().min(1).max(300),
        text_reply_lang: z.string().trim().max(300),
        matches_phrase_id: z.number().int().nullable(),
        confidence: z.number(),
      }),
    )
    .min(1),
});

export type LlmCandidate = { textEn: string; textReply: string; phraseId: number | null; confidence: number };

export type LlmDecodeInput = {
  heardText: string;
  profile: ProfileRecord;
  localTime: string;
  replyLang: string;
  phrases: PhraseRecord[];
  pairs: { heardText: string; phraseId: number; meaningEn: string }[];
  turns: { role: 'speaker' | 'listener'; text: string }[];
  phonetic: { phraseId: number; meaningEn: string; confidence: number }[];
};

/** The JSON user message for the LLM decoder: heard text, profile, time, phrase bank, recent pairs and turns. */
export function buildUserMessage(i: LlmDecodeInput): string {
  return JSON.stringify({
    heard: i.heardText,
    reply_lang: i.replyLang,
    speaker: {
      name: i.profile.name,
      family: i.profile.family ?? [],
      languages: i.profile.languages,
      region: i.profile.region ?? null,
      routine: i.profile.routine,
      local_time: i.localTime,
    },
    phrase_bank: i.phrases.map((p) => ({ id: p.id, meaning_en: p.meaningEn, native: p.textNative })),
    past_pairs: i.pairs
      .slice(0, LLM_DECODER.RECENT_PAIRS)
      .map((p) => ({ heard: p.heardText, meant_phrase_id: p.phraseId, meant: p.meaningEn })),
    conversation: i.turns.slice(-LLM_DECODER.RECENT_TURNS),
    phonetic_candidates: i.phonetic.map((c) => ({ phrase_id: c.phraseId, meaning_en: c.meaningEn, score: c.confidence })),
  });
}

/** Validates model output; unknown phrase ids become free text, confidences are clamped to [0,1]. */
export function parseCandidates(raw: unknown, bankIds: Set<number>): LlmCandidate[] | null {
  const r = OutputSchema.safeParse(raw);
  if (!r.success) return null;
  return r.data.candidates.slice(0, LLM_DECODER.CANDIDATES).map((c) => ({
    textEn: c.text_en,
    textReply: c.text_reply_lang,
    phraseId: c.matches_phrase_id !== null && bankIds.has(c.matches_phrase_id) ? c.matches_phrase_id : null,
    confidence: Math.min(1, Math.max(0, c.confidence)),
  }));
}

export type LlmDecoder = (input: LlmDecodeInput) => Promise<LlmCandidate[] | null>;

/** The production decoder: active provider (Gemini or OpenAI) via structured JSON output. */
export const llmDecode: LlmDecoder = async (input) => {
  const raw = await generateJson({
    name: 'vispr_candidates',
    system: SYSTEM_PROMPT,
    user: buildUserMessage(input),
    schema: CANDIDATES_SCHEMA,
    maxOutputTokens: LLM_DECODER.MAX_OUTPUT_TOKENS,
  });
  return raw === null ? null : parseCandidates(raw, new Set(input.phrases.map((p) => p.id)));
};
