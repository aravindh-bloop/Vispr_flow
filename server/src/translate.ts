/** Listener → speaker language translation. Needs the LLM; keyless returns null and the UI shows the original. */
import { z } from 'zod';
import { generateJson } from './llm/client.js';

const NAMES: Record<string, string> = { ta: 'Tamil', hi: 'Hindi', en: 'English' };

export async function translate(text: string, from: string, to: string): Promise<string | null> {
  if (!text.trim() || from === to || !NAMES[to]) return null;
  const raw = await generateJson({
    name: 'vispr_translation',
    system: `Translate what a doctor, family member or caller said to a patient into ${NAMES[to]}, in its native script. Keep it short, simple and faithful; do not add or remove information.`,
    user: JSON.stringify({ from: NAMES[from] ?? from, to: NAMES[to], text }),
    schema: { type: 'object', additionalProperties: false, required: ['translation'], properties: { translation: { type: 'string' } } },
    maxOutputTokens: 400,
  });
  const r = z.object({ translation: z.string().trim().min(1) }).safeParse(raw);
  return r.success ? r.data.translation : null;
}
