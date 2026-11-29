/**
 * When the app changes its own language. Per utterance the server reports {lang, prob, mixed}; the UI only
 * switches after 2 consecutive confident (≥ 0.7) detections of the same language, or 2 consecutive mixed
 * Tamil + English utterances ("tg" mode). A manual choice pauses auto-switching for 10 minutes.
 * Short or slurred clips (low confidence) never flip the UI.
 */
import type { Lang } from './api';

export type UiMode = Lang | 'tg';
export type Detected = { lang: Lang; prob: number; mixed: boolean };

export const LANG_POLICY = { CONFIDENT: 0.7, STREAK: 2, PAUSE_MS: 10 * 60_000 } as const;

/** Spoken/voice language for a UI mode: Tamil + English replies and prompts in Tamil (with English words kept). */
export const speechLang = (m: UiMode): Lang => (m === 'tg' ? 'ta' : m);

/** The mode to switch to, or null to stay. `history` = recent detections, oldest first. */
export function decideMode(history: Detected[], current: UiMode, now: number, pausedUntil: number): UiMode | null {
  if (now < pausedUntil) return null;
  const last = history.slice(-LANG_POLICY.STREAK);
  if (last.length < LANG_POLICY.STREAK) return null;
  const tanglish = (d: Detected) => d.mixed && (d.lang === 'ta' || d.lang === 'en');
  let target: UiMode | null = null;
  if (last.every(tanglish)) target = 'tg';
  else if (last.every((d) => !d.mixed && d.prob >= LANG_POLICY.CONFIDENT && d.lang === last[0].lang)) target = last[0].lang;
  return target && target !== current ? target : null;
}
