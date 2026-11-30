/**
 * Care log logic (pure, no database): today's meal/medicine checklist, 7-day adherence, recent pain reports,
 * and a plain-text daily summary a caregiver can share.
 */
export type RoutineEntry = { type: string; time: string; label?: string; name?: string };
export type CareRow = { kind: 'pain' | 'routine'; item: string; value: string; localDate: string; createdAt: string };
export type RoutineValue = 'taken' | 'skipped' | 'snoozed';

export const ROUTINE_VALUES: RoutineValue[] = ['taken', 'skipped', 'snoozed'];
export const PAIN_AREAS = ['general', 'head', 'chest', 'stomach', 'back', 'arm', 'leg', 'throat', 'tooth'] as const;

/** Stable key for a routine item, shared with the client: "medicine|BP tablet|08:00". */
export function routineKey(r: RoutineEntry): string {
  return `${r.type}|${(r.type === 'medicine' ? r.name : r.label) ?? r.type}|${r.time}`;
}

export function routineName(r: RoutineEntry): string {
  return (r.type === 'medicine' ? r.name : r.label) ?? (r.type === 'medicine' ? 'Medicine' : 'Meal');
}

/** Latest status per routine item on one day (snoozed counts as still open). */
export function routineToday(routine: RoutineEntry[], rows: CareRow[], date: string) {
  const latest = new Map<string, CareRow>();
  for (const r of rows)
    if (r.kind === 'routine' && r.localDate === date) {
      const prev = latest.get(r.item);
      if (!prev || prev.createdAt <= r.createdAt) latest.set(r.item, r);
    }
  return [...routine]
    .sort((a, b) => a.time.localeCompare(b.time))
    .map((r) => {
      const key = routineKey(r);
      const row = latest.get(key);
      return {
        key,
        type: r.type,
        name: routineName(r),
        time: r.time,
        status: (row?.value as RoutineValue | undefined) ?? null,
        at: row?.createdAt ?? null,
      };
    });
}

function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Medicines marked taken / medicines due, per day, for the last `days` days ending `date`. Meals are not "adherence". */
export function adherence(routine: RoutineEntry[], rows: CareRow[], date: string, days = 7) {
  const meds = routine.filter((r) => r.type === 'medicine');
  return Array.from({ length: days }, (_, i) => {
    const day = shiftDate(date, i - days + 1);
    const status = routineToday(meds, rows, day);
    return { date: day, taken: status.filter((s) => s.status === 'taken').length, due: meds.length };
  });
}

export function recentPain(rows: CareRow[], limit = 10) {
  return rows
    .filter((r) => r.kind === 'pain')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit)
    .map((r) => ({ area: r.item, level: r.value === '' || r.value === '-' ? null : Number(r.value), date: r.localDate, at: r.createdAt }));
}

/** One message a caregiver can paste into WhatsApp. Facts only — no interpretation. */
export function dailySummary(args: {
  name: string;
  date: string;
  clarity: number | null;
  attempts: number;
  routine: ReturnType<typeof routineToday>;
  pain: ReturnType<typeof recentPain>;
}): string {
  const lines = [`Vispr Flow · ${args.name} · ${args.date}`];
  lines.push(
    args.attempts
      ? `Understood on the first try: ${Math.round((args.clarity ?? 0) * 100)}% of ${args.attempts} spoken attempts`
      : 'No spoken attempts today',
  );
  const meds = args.routine.filter((r) => r.type === 'medicine');
  if (meds.length) lines.push(`Medicines: ${meds.map((m) => `${m.name} ${m.time} — ${m.status ?? 'not marked'}`).join('; ')}`);
  const todayPain = args.pain.filter((p) => p.date === args.date);
  if (todayPain.length)
    lines.push(`Pain reported: ${todayPain.map((p) => `${p.area}${p.level !== null ? ` ${p.level}/10` : ''} `).join('; ')}`);
  return lines.map((l) => l.trim()).join('\n');
}
