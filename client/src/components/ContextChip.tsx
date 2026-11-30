/** Shows when a meal or medicine is due (±45 min) — the same routine context the decoder boosts. */
import { useEffect, useState } from 'react';
import type { RoutineItem } from '../api';
import { localDate } from '../care';
import { routineKey } from './ReminderCard';

const WINDOW_MIN = 45;

function minutesApart(a: number, b: number): number {
  const d = Math.abs(a - b) % 1440;
  return Math.min(d, 1440 - d);
}

export function dueRoutine(routine: RoutineItem[], now = new Date()): RoutineItem | null {
  const m = now.getHours() * 60 + now.getMinutes();
  let best: { r: RoutineItem; d: number } | null = null;
  for (const r of routine) {
    const [h, mm] = r.time.split(':').map(Number);
    if (Number.isNaN(h)) continue;
    const d = minutesApart(m, h * 60 + (mm || 0));
    if (d <= WINDOW_MIN && (!best || d < best.d || (d === best.d && r.type === 'medicine'))) best = { r, d };
  }
  return best?.r ?? null;
}

export function ContextChip({ routine, profileId }: { routine: RoutineItem[]; profileId: number }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  const due = dueRoutine(routine, now);
  if (!due) return null;
  let status: string | undefined;
  try {
    status = (JSON.parse(localStorage.getItem(`vf.care.${profileId}.${localDate(now)}`) ?? '{}') as Record<string, string>)[
      routineKey(due)
    ];
  } catch {
    status = undefined;
  }
  const what = due.type === 'medicine' ? (due.name ?? 'Medicine') : (due.label ?? 'Meal');
  return (
    <p className="inline-flex items-center gap-2 self-start rounded-full bg-panel-2 px-4 py-1 text-[22px] font-semibold" aria-live="polite">
      <span aria-hidden>{due.type === 'medicine' ? '💊' : '🍚'}</span>
      {what} time · {due.time}
      {status === 'taken' && <span className="font-bold"> · ✓ {due.type === 'medicine' ? 'taken' : 'done'}</span>}
    </p>
  );
}
