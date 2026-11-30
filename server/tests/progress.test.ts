import { describe, expect, it } from 'vitest';
import { computeProgress, daysCsv, firstGuess, PROGRESS } from '../src/progress';
import { applyFeedback } from '../src/learning';
import { understandText } from '../src/understand';
import { AFTERNOON, freshSpeaker } from './helpers';

const row = (outcome: string | null, pickedRank: number | null = null, createdAt = '2026-11-29 08:00:00', engineStt = 'local-whisper') => ({
  createdAt,
  outcome,
  engineStt,
  pickedRank,
});

describe('first-guess rule', () => {
  it('counts auto-spoken, confirmed and first-card picks as understood', () => {
    expect(firstGuess(row('spoken_auto'))).toBe(true);
    expect(firstGuess(row('confirmed', 1))).toBe(true);
    expect(firstGuess(row('picked', 1))).toBe(true);
  });
  it('counts later cards, rejections and retries as not understood', () => {
    expect(firstGuess(row('picked', 2))).toBe(false);
    expect(firstGuess(row('picked', null))).toBe(false); // picked from tiles after a miss
    expect(firstGuess(row('rejected'))).toBe(false);
    expect(firstGuess(row('retry'))).toBe(false);
  });
  it('excludes tiles, emergencies and attempts without an outcome', () => {
    expect(firstGuess(row('picked', null, undefined, 'tile'))).toBeNull();
    expect(firstGuess(row('emergency'))).toBeNull();
    expect(firstGuess(row(null))).toBeNull();
  });
});

describe('computeProgress', () => {
  const now = new Date('2026-11-29T12:00:00Z'); // 17:30 IST
  it('buckets by the speaker’s local day and computes clarity', () => {
    const p = computeProgress(
      [
        row('confirmed', 1, '2026-11-29 05:00:00'), // IST 10:30 today
        row('picked', 2, '2026-11-29 06:00:00'),
        row('spoken_auto', null, '2026-11-28 19:00:00'), // IST 00:30 on the 29th → today
        row('rejected', null, '2026-11-28 10:00:00'), // yesterday
        row('picked', null, '2026-11-29 07:00:00', 'tile'), // excluded
      ],
      'Asia/Kolkata',
      now,
    );
    expect(p.days).toHaveLength(PROGRESS.DAYS);
    expect(p.today).toMatchObject({ date: '2026-11-29', attempts: 3, firstGuess: 2 });
    expect(p.today.clarity).toBeCloseTo(0.667, 3);
    expect(p.days.at(-2)).toMatchObject({ date: '2026-11-28', attempts: 1, firstGuess: 0, clarity: 0 });
    expect(p.days[0].clarity).toBeNull();
  });
  it('learning curve is a rolling 20-attempt accuracy in time order', () => {
    const rows = Array.from({ length: 40 }, (_, i) =>
      row(i < 20 ? 'rejected' : 'confirmed', i < 20 ? null : 1, `2026-11-29 0${Math.floor(i / 10)}:${String(i % 10).padStart(2, '0')}:00`),
    );
    const c = computeProgress(rows, 'UTC', now).learningCurve;
    expect(c[0].accuracy).toBe(0);
    expect(c.at(-1)!.accuracy).toBe(1);
    expect(c.find((x) => x.n === 30)!.accuracy).toBe(0.5);
  });
  it('exports CSV', () => {
    const csv = daysCsv([
      { date: '2026-11-29', attempts: 4, firstGuess: 3, clarity: 0.75 },
      { date: '2026-11-28', attempts: 0, firstGuess: 0, clarity: null },
    ]);
    expect(csv).toBe('date,attempts,first_guess,clarity_percent\n2026-11-29,4,3,75\n2026-11-28,0,0,\n');
  });
});

describe('feedback records which card was picked', () => {
  it('confirmed → 1, card from the server events → its rank, free text → client rank', () => {
    const s = freshSpeaker();
    const u1 = understandText(s, { profileId: s.profileId, heardText: 'tani', localMinutes: AFTERNOON });
    applyFeedback(s, { utteranceId: u1.utteranceId, phraseId: u1.candidates[0].phraseId, outcome: 'confirmed' });
    expect(s.repo.getUtterance(u1.utteranceId)!.pickedRank).toBe(1);

    const u2 = understandText(s, { profileId: s.profileId, heardText: 'tani', localMinutes: AFTERNOON });
    applyFeedback(s, { utteranceId: u2.utteranceId, phraseId: u2.candidates[1].phraseId, outcome: 'picked' });
    expect(s.repo.getUtterance(u2.utteranceId)!.pickedRank).toBe(2);

    const u3 = understandText(s, { profileId: s.profileId, heardText: 'kannadi', localMinutes: AFTERNOON });
    applyFeedback(s, { utteranceId: u3.utteranceId, phraseId: null, outcome: 'picked', freeText: { en: 'Bring my glasses' }, rank: 1 });
    expect(s.repo.getUtterance(u3.utteranceId)!.pickedRank).toBe(1);
  });
});
