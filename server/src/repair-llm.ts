/** LLM sentence repair (only with a key). Output is never used unless acceptLlmRepair() finds nothing added. */
import { z } from 'zod';
import { generateJson } from './llm/client.js';
import { REPAIR_SCHEMA, REPAIR_SYSTEM_PROMPT, validatePolish, type LlmRepairer } from './repair.js';

const NAMES = { ta: 'Tamil', hi: 'Hindi', en: 'English' } as const;
const shape = z.object({
  heardLanguage: z.string().trim().min(1),
  listenerLanguage: z.string().trim().min(1),
  english: z.string().trim().min(1),
});

export const llmRepair: LlmRepairer = async ({ heard, heardLang, listenerLang }) => {
  const raw = await generateJson({
    name: 'vispr_sentence_repair',
    system: REPAIR_SYSTEM_PROMPT,
    user: JSON.stringify({ heard, heardLanguage: NAMES[heardLang], listenerLanguage: NAMES[listenerLang] }),
    schema: REPAIR_SCHEMA as unknown as Record<string, unknown>,
    maxOutputTokens: 300,
  });
  const r = shape.safeParse(raw);
  return r.success ? r.data : null;
};

/** Polish the caregiver summary's wording (only with a key). Returns null unless validatePolish() accepts it. */
export async function polishSummary(text: string, lang: 'en' | 'ta' | 'hi'): Promise<string | null> {
  const raw = await generateJson({
    name: 'vispr_summary_polish',
    system: [
      `Rewrite this short message to a family caregiver so it reads naturally in ${NAMES[lang]} (native script).`,
      'Change wording and order only. NEVER add, remove or change any symptom, body part, number, time, name or answer.',
      'Do not add advice. Keep it one short paragraph.',
    ].join('\n'),
    user: text,
    schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string' } } },
    maxOutputTokens: 300,
  });
  const r = z.object({ text: z.string().trim().min(1) }).safeParse(raw);
  if (!r.success) return null;
  const ok = validatePolish(text, r.data.text, lang);
  return ok.ok ? r.data.text : null;
}
