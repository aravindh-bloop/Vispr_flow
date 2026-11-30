/** LLM extraction of the caregiver's description into a profile draft (falls back to the rule parser). */
import { z } from 'zod';
import { generateJson, type JsonSchema } from './llm/client.js';
import type { ProfileDraft } from './setup-parser.js';

const SYSTEM = [
  "Extract a speaker profile from a caregiver's spoken description (transcribed; may mix English, Tamil and Hindi).",
  'Only include what was actually said. Do not invent names, languages or times.',
  'languages: ISO 639-1 codes in the order mentioned (ta, hi, en, te, kn, ml).',
  'routine: meals and medicines with 24-hour "HH:MM" times; infer am/pm from context (lunch at 1 means 13:00).',
  'what: the meal name (Breakfast, Lunch, Dinner, Tea) or the medicine name as said (e.g. "BP tablet").',
].join('\n');

const SCHEMA: JsonSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'family', 'languages', 'routine'],
  properties: {
    name: { type: ['string', 'null'] },
    family: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'relation'],
        properties: { name: { type: 'string' }, relation: { type: 'string' } },
      },
    },
    languages: { type: 'array', items: { type: 'string' } },
    routine: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'what', 'time'],
        properties: { type: { type: 'string', enum: ['meal', 'medicine'] }, what: { type: 'string' }, time: { type: 'string' } },
      },
    },
  },
};

const Out = z.object({
  name: z.string().trim().min(1).nullable(),
  family: z.array(z.object({ name: z.string().trim().min(1), relation: z.string().trim().min(1) })),
  languages: z.array(z.string()),
  routine: z.array(
    z.object({ type: z.enum(['meal', 'medicine']), what: z.string().trim().min(1), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) }),
  ),
});

const LANGS = new Set(['ta', 'hi', 'en', 'te', 'kn', 'ml']);

export async function parseProfileWithLlm(text: string): Promise<ProfileDraft | null> {
  const raw = await generateJson({ name: 'vispr_profile', system: SYSTEM, user: text, schema: SCHEMA, maxOutputTokens: 500 });
  const r = Out.safeParse(raw);
  if (!r.success) return null;
  return {
    name: r.data.name,
    family: r.data.family,
    languages: [...new Set(r.data.languages.map((l) => l.toLowerCase()).filter((l) => LANGS.has(l)))],
    routine: r.data.routine.map((x) =>
      x.type === 'meal' ? { type: 'meal', label: x.what, time: x.time } : { type: 'medicine', name: x.what, time: x.time },
    ),
  };
}
