import { toPhonetic } from './transliterate.js';
import { similarity } from './distance.js';
import type { PhraseRecord, RoutineItem } from './types.js';

export type DecodeContext = {
  /** Speaker's local time, minutes since midnight. */
  localMinutes: number;
  routine: RoutineItem[];
  /** What the listener said last in this conversation, if anything. */
  lastListenerText?: string;
};

export const PRIOR = {
  MIN: 0.7,
  MAX: 1.4,
  ROUTINE_WINDOW_MIN: 45,
  ROUTINE_MAX_BOOST: 0.25,
  FREQ_SCALE: 0.05,
  FREQ_MAX_BOOST: 0.15,
  QUESTION_BOOST: 1.2,
  /** Short yes/no phrases match noise easily; damp them slightly when nobody asked anything. */
  ANSWER_NO_QUESTION: 0.9,
} as const;

/** Routine type → phrase categories it makes more likely. */
const ROUTINE_CATEGORIES: Record<string, string[]> = { meal: ['food'], medicine: ['medicine'] };

/** "HH:MM" → minutes since midnight, or undefined if not a valid clock time. */
export function parseHHMM(t: string): number | undefined {
  const m = /^(\d{1,2}):(\d{2})/.exec(t.trim());
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : undefined;
}

/** Distance between two clock times in minutes, across midnight (0–720). */
export function minutesApart(a: number, b: number): number {
  const d = Math.abs(a - b) % 1440;
  return Math.min(d, 1440 - d);
}

/** Closest routine item of a type to `now`, as minutes away (Infinity if none). */
export function nearestRoutine(now: number, routine: RoutineItem[], type: string): number {
  let best = Infinity;
  for (const r of routine) {
    const t = parseHHMM(r.time);
    if (r.type === type && t !== undefined) best = Math.min(best, minutesApart(now, t));
  }
  return best;
}

const QUESTION_START =
  /^\s*(what|where|when|who|why|how|do|does|did|are|is|can|could|will|would|should|shall|kya|kab|kahan|kaise|kaun|kitna|enna|epdi|eppadi|enga|engey|eppo|yaar|aen|yen)\b/i;

/** Listener asked something? "?" or a question word in English/Hindi/Tamil, or Tamil -ஆ suffix, or क्या. */
export function isQuestion(text?: string): boolean {
  if (!text) return false;
  const t = text.trim();
  return t.endsWith('?') || QUESTION_START.test(t) || /ா\s*$/.test(t) || t.includes('क्या') || /என்ன|எப்படி|எங்கே/.test(t);
}

function tokens(text: string): string[] {
  return toPhonetic(text)
    .split(' ')
    .filter((w) => w.length >= 3);
}

/** Does the listener's question share a word with this phrase ("pain?" → "I am in pain")? */
function relatedToQuestion(question: string, phrase: PhraseRecord): boolean {
  const q = tokens(question);
  if (!q.length) return false;
  const p = [...tokens(phrase.meaningEn), ...tokens(phrase.textNative ?? '')];
  return q.some((a) => p.some((b) => similarity(a, b) >= 0.8));
}

export type Prior = { multiplier: number; reasons: string[] };

/** Context multiplier for one phrase, clamped to [0.7, 1.4]. */
export function contextPrior(phrase: PhraseRecord, ctx: DecodeContext): Prior {
  let m = 1;
  const reasons: string[] = [];

  for (const [type, cats] of Object.entries(ROUTINE_CATEGORIES)) {
    if (!phrase.category || !cats.includes(phrase.category)) continue;
    const d = nearestRoutine(ctx.localMinutes, ctx.routine, type);
    if (d <= PRIOR.ROUTINE_WINDOW_MIN) {
      const boost = 1 + PRIOR.ROUTINE_MAX_BOOST * (1 - d / PRIOR.ROUTINE_WINDOW_MIN);
      m *= boost;
      reasons.push(`${type} time ×${boost.toFixed(2)}`);
    }
  }

  if (phrase.useCount > 0) {
    const f = 1 + Math.min(PRIOR.FREQ_MAX_BOOST, PRIOR.FREQ_SCALE * Math.log(1 + phrase.useCount));
    m *= f;
    reasons.push(`used ${phrase.useCount}× ×${f.toFixed(2)}`);
  }

  const question = ctx.lastListenerText;
  if (question && isQuestion(question)) {
    if (phrase.category === 'answer' || relatedToQuestion(question, phrase)) {
      m *= PRIOR.QUESTION_BOOST;
      reasons.push(`answers the question ×${PRIOR.QUESTION_BOOST}`);
    }
  } else if (phrase.category === 'answer') {
    m *= PRIOR.ANSWER_NO_QUESTION;
    reasons.push(`no question asked ×${PRIOR.ANSWER_NO_QUESTION}`);
  }

  if (phrase.isEmergency && m < 1) m = 1; // emergencies are never suppressed
  return { multiplier: Math.min(PRIOR.MAX, Math.max(PRIOR.MIN, m)), reasons };
}
