import { Router } from 'express';
import { z } from 'zod';
import { body, Id, IsoDate, Lang, query, text } from '../http/validate.js';
import { adherence, dailySummary, PAIN_AREAS, recentPain, routineKey, routineToday, ROUTINE_VALUES, type CareRow } from '../care.js';
import { db } from '../db.js';
import { log } from '../log.js';
import { repo } from '../services.js';
import { engines } from '../config.js';
import { polishSummary } from '../repair-llm.js';

export const careRouter = Router();

const CareLogBody = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('pain'),
    profileId: Id,
    date: IsoDate,
    area: z.enum(PAIN_AREAS),
    level: z.number().int().min(0).max(10).nullish(),
  }),
  z.object({
    kind: z.literal('routine'),
    profileId: Id,
    date: IsoDate,
    key: z.string().min(1).max(60),
    value: z.enum(ROUTINE_VALUES as [string, ...string[]]),
  }),
]);
const CareQuery = z.object({ profileId: Id, date: IsoDate });
const SummaryQuery = CareQuery.extend({
  clarity: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().min(0).max(100).optional()),
  attempts: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(0).optional()),
});
const PolishBody = z.object({ text: text(1200).min(1), lang: Lang.default('en') });

function rowsFor(profileId: number, sinceDate: string): CareRow[] {
  return (
    db
      .prepare('SELECT kind, item, value, local_date, created_at FROM health_log WHERE profile_id = ? AND local_date >= ? ORDER BY id')
      .all(profileId, sinceDate) as {
      kind: 'pain' | 'routine';
      item: string;
      value: string;
      local_date: string;
      created_at: string;
    }[]
  ).map((r) => ({ kind: r.kind, item: r.item, value: r.value, localDate: r.local_date, createdAt: r.created_at }));
}

function since(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * POST /api/care/log { profileId, kind: 'pain', area, level (0–10 or null), date }
 *                    { profileId, kind: 'routine', key, value: taken|skipped|snoozed, date }
 */
careRouter.post('/care/log', (req, res) => {
  const b = body(CareLogBody, req, res);
  if (!b) return;
  const { profileId, date } = b;
  const profile = repo.getProfile(profileId);
  if (!profile) return res.status(404).json({ ok: false, error: 'no_profile' });

  let item: string;
  let value: string;
  if (b.kind === 'pain') {
    item = b.area;
    value = b.level === null || b.level === undefined ? '-' : String(b.level);
  } else {
    if (!profile.routine.map(routineKey).includes(b.key)) return res.status(400).json({ ok: false, error: 'unknown_routine_item' });
    item = b.key;
    value = b.value;
  }

  const id = Number(
    db
      .prepare('INSERT INTO health_log (profile_id, kind, item, value, local_date) VALUES (?, ?, ?, ?, ?)')
      .run(profileId, b.kind, item, value, date).lastInsertRowid,
  );
  log.info('care_log', { profileId, kind: b.kind, item, value });
  res.json({ ok: true, id });
});

/** GET /api/care?profileId=&date=YYYY-MM-DD — today's checklist, 7-day medicine adherence, recent pain. */
careRouter.get('/care', (req, res) => {
  const q = query(CareQuery, req, res);
  if (!q) return;
  const { profileId, date } = q;
  const profile = repo.getProfile(profileId);
  if (!profile) return res.status(404).json({ ok: false, error: 'no_profile' });
  const rows = rowsFor(profileId, since(date, 30));
  res.json({
    ok: true,
    date,
    routine: routineToday(profile.routine, rows, date),
    adherence: adherence(profile.routine, rows, date),
    pain: recentPain(rows),
  });
});

/** GET /api/care/summary?profileId=&date=&clarity=&attempts= — shareable plain-text day summary. */
careRouter.get('/care/summary', (req, res) => {
  const q = query(SummaryQuery, req, res);
  if (!q) return;
  const { profileId, date } = q;
  const profile = repo.getProfile(profileId);
  if (!profile) return res.status(404).json({ ok: false, error: 'no_profile' });
  const rows = rowsFor(profileId, since(date, 1));
  const text = dailySummary({
    name: profile.name,
    date,
    clarity: q.clarity ?? null,
    attempts: q.attempts ?? 0,
    routine: routineToday(profile.routine, rows, date),
    pain: recentPain(rows, 50),
  });
  res.json({ ok: true, text });
});

/**
 * POST /api/triage/polish { text, lang } — with an LLM key, smoother wording of the caregiver summary; the
 * polished text is used only if it adds nothing (validatePolish). Keyless (or refused): the template text.
 */
careRouter.post('/triage/polish', async (req, res) => {
  const b = body(PolishBody, req, res);
  if (!b) return;
  const { text, lang } = b;
  const polished = engines.decoder === 'hybrid' ? await polishSummary(text, lang).catch(() => null) : null;
  res.json({ ok: true, text: polished ?? text, polished: Boolean(polished) });
});
