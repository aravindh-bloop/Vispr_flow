/**
 * Progress metrics (pure, unit-tested).
 *
 * Clarity = share of spoken attempts understood on the FIRST guess:
 *   success: auto-spoken and not rejected (outcome spoken_auto), confirmed ✓, or the FIRST card picked;
 *   failure: a later card picked, rejected ✗, or retry;
 *   excluded: tile taps (no speech), emergencies, and attempts with no outcome yet.
 */
export type UtteranceRow = { createdAt: string; outcome: string | null; engineStt: string | null; pickedRank: number | null };

export const PROGRESS = { DAYS: 14, CURVE_WINDOW: 20, CURVE_MAX_POINTS: 60 } as const;

export function firstGuess(u: UtteranceRow): boolean | null {
  if (u.engineStt === 'tile' || !u.outcome || u.outcome === 'emergency') return null;
  if (u.outcome === 'spoken_auto' || u.outcome === 'confirmed') return true;
  if (u.outcome === 'picked') return u.pickedRank === 1;
  return false; // rejected, retry
}

/** SQLite datetime('now') is UTC "YYYY-MM-DD HH:MM:SS". */
function toDate(utc: string): Date {
  return new Date(`${utc.replace(' ', 'T')}Z`);
}

export function localDay(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export type DayStat = { date: string; attempts: number; firstGuess: number; clarity: number | null };

export function computeProgress(rows: UtteranceRow[], timeZone: string, now = new Date()) {
  const scored = rows
    .map((u) => ({ at: toDate(u.createdAt), ok: firstGuess(u) }))
    .filter((x): x is { at: Date; ok: boolean } => x.ok !== null && !Number.isNaN(x.at.getTime()))
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  const days: DayStat[] = [];
  for (let i = PROGRESS.DAYS - 1; i >= 0; i--) {
    const date = localDay(new Date(now.getTime() - i * 86_400_000), timeZone);
    days.push({ date, attempts: 0, firstGuess: 0, clarity: null });
  }
  const byDate = new Map(days.map((d) => [d.date, d]));
  for (const s of scored) {
    const d = byDate.get(localDay(s.at, timeZone));
    if (!d) continue;
    d.attempts++;
    if (s.ok) d.firstGuess++;
  }
  for (const d of days) d.clarity = d.attempts ? Math.round((d.firstGuess / d.attempts) * 1000) / 1000 : null;

  // Learning curve (Phase 2B): rolling first-guess accuracy over the last 20 attempts, after each attempt.
  const curve: { n: number; at: string; accuracy: number }[] = [];
  for (let i = 0; i < scored.length; i++) {
    const win = scored.slice(Math.max(0, i - PROGRESS.CURVE_WINDOW + 1), i + 1);
    curve.push({
      n: i + 1,
      at: scored[i].at.toISOString(),
      accuracy: Math.round((win.filter((w) => w.ok).length / win.length) * 1000) / 1000,
    });
  }
  const step = Math.ceil(curve.length / PROGRESS.CURVE_MAX_POINTS) || 1;
  const sampled = curve.filter((_, i) => i % step === 0 || i === curve.length - 1);

  const today = days[days.length - 1];
  return { today, days, learningCurve: sampled, totalAttempts: scored.length };
}

export function daysCsv(days: DayStat[]): string {
  const lines = ['date,attempts,first_guess,clarity_percent'];
  for (const d of days) lines.push([d.date, d.attempts, d.firstGuess, d.clarity === null ? '' : Math.round(d.clarity * 100)].join(','));
  return `${lines.join('\n')}\n`;
}
