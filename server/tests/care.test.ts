import { describe, expect, it } from 'vitest';
import { adherence, dailySummary, recentPain, routineKey, routineToday, type CareRow } from '../src/care';
import { BACKUP_FORMAT, parseBackup } from '../src/backup';

const routine = [
  { type: 'medicine', name: 'BP tablet', time: '08:00' },
  { type: 'meal', label: 'Lunch', time: '13:00' },
];
const bp = routineKey(routine[0]);
const row = (p: Partial<CareRow>): CareRow => ({
  kind: 'routine',
  item: bp,
  value: 'taken',
  localDate: '2026-11-29',
  createdAt: '2026-11-29 03:00:00',
  ...p,
});

describe('care log', () => {
  it('keys routine items stably', () => {
    expect(bp).toBe('medicine|BP tablet|08:00');
    expect(routineKey(routine[1])).toBe('meal|Lunch|13:00');
  });
  it("today's checklist takes the latest status per item, sorted by time", () => {
    const today = routineToday(routine, [row({ value: 'snoozed', createdAt: '2026-11-29 02:40:00' }), row({})], '2026-11-29');
    expect(today.map((t) => [t.name, t.status])).toEqual([
      ['BP tablet', 'taken'],
      ['Lunch', null],
    ]);
  });
  it('ignores other days', () => {
    expect(routineToday(routine, [row({ localDate: '2026-11-28' })], '2026-11-29')[0].status).toBeNull();
  });
  it('adherence counts medicines only, one entry per day', () => {
    const a = adherence(routine, [row({}), row({ localDate: '2026-11-27', value: 'skipped' })], '2026-11-29', 3);
    expect(a).toEqual([
      { date: '2026-11-27', taken: 0, due: 1 },
      { date: '2026-11-28', taken: 0, due: 1 },
      { date: '2026-11-29', taken: 1, due: 1 },
    ]);
  });
  it('pain reports newest first, level optional', () => {
    const p = recentPain([
      row({ kind: 'pain', item: 'head', value: '4', createdAt: '2026-11-29 01:00:00' }),
      row({ kind: 'pain', item: 'chest', value: '-', createdAt: '2026-11-29 05:00:00' }),
    ]);
    expect(p.map((x) => [x.area, x.level])).toEqual([
      ['chest', null],
      ['head', 4],
    ]);
  });
  it('daily summary states facts only', () => {
    const text = dailySummary({
      name: 'Murugan',
      date: '2026-11-29',
      clarity: 0.5,
      attempts: 8,
      routine: routineToday(routine, [row({})], '2026-11-29'),
      pain: recentPain([row({ kind: 'pain', item: 'back', value: '6' })]),
    });
    expect(text).toContain('Understood on the first try: 50% of 8 spoken attempts');
    expect(text).toContain('BP tablet 08:00 — taken');
    expect(text).toContain('Pain reported: back 6/10');
  });
});

describe('speaker backup', () => {
  const good = {
    format: BACKUP_FORMAT,
    version: 1,
    exportedAt: '2026-11-29T00:00:00Z',
    profile: {
      name: 'Murugan',
      family: [],
      languages: ['ta', 'en'],
      replyLang: 'ta',
      routine: [{ type: 'meal', time: '13:00', label: 'Lunch' }],
    },
    phrases: [
      {
        meaningEn: 'I want water',
        textNative: 'தண்ணி வேணும்',
        lang: 'ta',
        icon: '💧',
        variants: [{ heardText: 'thanni', confirmedCount: 3 }],
      },
    ],
  };
  it('accepts a valid backup and fills defaults', () => {
    const r = parseBackup(good);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.backup.phrases[0].variants[0].rejectedCount).toBe(0);
  });
  it('rejects another file with a readable reason', () => {
    const r = parseBackup({ hello: 1 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/format/);
  });
  it('rejects bad routine times', () => {
    const r = parseBackup({ ...good, profile: { ...good.profile, routine: [{ type: 'meal', time: '1pm' }] } });
    expect(r.ok).toBe(false);
  });
});
