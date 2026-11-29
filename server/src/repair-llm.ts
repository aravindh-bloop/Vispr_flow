/** LLM sentence repair (only with a key). Output is never used unless acceptLlmRepair() finds nothing added. */
import { z } from 'zod';
import { generateJson } from './llm/client.js';
import { REPAIR_SCHEMA, REPAIR_SYSTEM_PROMPT, type LlmRepairer } from './repair.js';

const NAMES = { ta: 'Tamil', hi: 'Hindi', en: 'English' } as const;
const shape = z.object({ heardLanguage: z.string().trim().min(1), listenerLanguage: z.string().trim().min(1), english: z.string().trim().min(1) });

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
