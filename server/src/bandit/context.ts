import { nearestRoutine, isQuestion, type DecodeContext } from '../decoder/context.js';

/**
 * Small discrete context so evidence isn't spread too thin: `${time}|${q}|${sim}`, e.g. "meal|noq|high".
 * Time buckets: med / meal (±45 min of routine, med first) > morning 05–11 > day 11–17 > evening 17–22 > night.
 */
export type TimeBucket = 'med' | 'meal' | 'morning' | 'day' | 'evening' | 'night';
export type SimBucket = 'high' | 'mid' | 'low';

export const GLOBAL_KEY = '*';
const ROUTINE_WINDOW_MIN = 45;

/** The time bucket for the speaker's local time and routine (medicine / meal windows first). */
export function timeBucket(ctx: DecodeContext): TimeBucket {
  if (nearestRoutine(ctx.localMinutes, ctx.routine, 'medicine') <= ROUTINE_WINDOW_MIN) return 'med';
  if (nearestRoutine(ctx.localMinutes, ctx.routine, 'meal') <= ROUTINE_WINDOW_MIN) return 'meal';
  const h = Math.floor(ctx.localMinutes / 60);
  if (h >= 5 && h < 11) return 'morning';
  if (h >= 11 && h < 17) return 'day';
  if (h >= 17 && h < 22) return 'evening';
  return 'night';
}

/** Phonetic similarity → high (≥ 0.75) / mid (≥ 0.5) / low. */
export function simBucket(similarity: number): SimBucket {
  if (similarity >= 0.75) return 'high';
  if (similarity >= 0.5) return 'mid';
  return 'low';
}

/** "time|q" part of the context key (whether the listener just asked a question). */
export function contextPrefix(ctx: DecodeContext): string {
  return `${timeBucket(ctx)}|${isQuestion(ctx.lastListenerText) ? 'q' : 'noq'}`;
}

/** Full bandit context key, e.g. "meal|noq|high". */
export function contextKey(ctx: DecodeContext, similarity: number): string {
  return `${contextPrefix(ctx)}|${simBucket(similarity)}`;
}

/** Same time/question context, different similarity bucket (used when the chosen phrase wasn't on screen). */
export function withSimBucket(key: string, sim: SimBucket): string {
  const [t, q] = key.split('|');
  return `${t}|${q}|${sim}`;
}
