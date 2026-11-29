import { Router } from 'express';
import { adherence, dailySummary, PAIN_AREAS, recentPain, routineKey, routineToday, ROUTINE_VALUES, type CareRow } from '../care.js';
import { db } from '../db.js';
import { log } from '../log.js';
import { repo } from '../services.js';
import { engines } from '../config.js';
import { polishSummary } from '../repair-llm.js';

export const careRouter = Router();
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function rowsFor(profileId: number, sinceDate: string): CareRow[] {
  return (
    db.prepare('SELECT kind, item, value, local_date, created_at FROM health_log WHERE profile_id = ? AND local_date >= ? ORDER BY id').all(profileId, sinceDate) as {
      kind: 'pain' | 'routine'; item: string; value: string; local_date: string; created_at: string;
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
  const b = (req.body ?? {}) as Record<string, unknown>;
  const profileId = Number(b.profileId);
  const profile = profileId ? repo.getProfile(profileId) : undefined;
  const date = typeof b.date === 'string' && DATE.test(b.date) ? b.date : null;
  if (!profile || !date) return res.status(400).json({ ok: false, error: 'bad_log', detail: 'need profileId and date (YYYY-MM-DD)' });

  let item: string;
  let value: string;
  if (b.kind === 'pain') {
    if (typeof b.area !== 'string' || !(PAIN_AREAS as readonly string[]).includes(b.area)) return res.status(400).json({ ok: false, error: 'bad_area' });
    const level = b.level === null || b.level === undefined ? null : Number(b.level);
    if (level !== null && !(Number.isInteger(level) && level >= 0 && level <= 10)) return res.status(400).json({ ok: false, error: 'bad_level' });
    item = b.area;
    value = level === null ? '-' : String(level);
  } else if (b.kind === 'routine') {
    const keys = profile.routine.map(routineKey);
    if (typeof b.key !== 'string' || !keys.includes(b.key)) return res.status(400).json({ ok: false, error: 'unknown_routine_item' });
    if (typeof b.value !== 'string' || !(ROUTINE_VALUES as string[]).includes(b.value)) return res.status(400).json({ ok: false, error: 'bad_value' });
    item = b.key;
    value = b.value;
  } else return res.status(400).json({ ok: false, error: 'bad_kind' });

  const id = Number(db.prepare('INSERT INTO health_log (profile_id, kind, item, value, local_date) VALUES (?, ?, ?, ?, ?)').run(profileId, b.kind, item, value, date).lastInsertRowid);
  log.info('care_log', { profileId, kind: b.kind, item, value });
  res.json({ ok: true, id });
});

/** GET /api/care?profileId=&date=YYYY-MM-DD — today's checklist, 7-day medicine adherence, recent pain. */
careRouter.get('/care', (req, res) => {
  const profileId = Number(req.query.profileId);
  const profile = profileId ? repo.getProfile(profileId) : undefined;
  const date = typeof req.query.date === 'string' && DATE.test(req.query.date) ? req.query.date : null;
  if (!profile || !date) return res.status(400).json({ ok: false, error: 'bad_query' });
  const rows = rowsFor(profileId, since(date, 30));
  res.json({ ok: true, date, routine: routineToday(profile.routine, rows, date), adherence: adherence(profile.routine, rows, date), pain: recentPain(rows) });
});

/** GET /api/care/summary?profileId=&date=&clarity=&attempts= — shareable plain-text day summary. */
careRouter.get('/care/summary', (req, res) => {
  const profileId = Number(req.query.profileId);
  const profile = profileId ? repo.getProfile(profileId) : undefined;
  const date = typeof req.query.date === 'string' && DATE.test(req.query.date) ? req.query.date : null;
  if (!profile || !date) return res.status(400).json({ ok: false, error: 'bad_query' });
  const rows = rowsFor(profileId, since(date, 1));
  const clarity = req.query.clarity === undefined || req.query.clarity === '' ? null : Number(req.query.clarity);
  const text = dailySummary({
    name: profile.name, date, clarity: Number.isFinite(clarity) ? clarity : null, attempts: Number(req.query.attempts) || 0,
    routine: routineToday(profile.routine, rows, date), pain: recentPain(rows, 50),
  });
  res.json({ ok: true, text });
});

/**
 * POST /api/triage/polish { text, lang } — with an LLM key, smoother wording of the caregiver summary; the
 * polished text is used only if it adds nothing (validatePolish). Keyless (or refused): the template text.
 */
careRouter.post('/triage/polish', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 1200) : '';
  const lang = req.body?.lang === 'ta' || req.body?.lang === 'hi' ? req.body.lang : 'en';
  if (!text) return res.status(400).json({ ok: false, error: 'missing_text' });
  const polished = engines.decoder === 'hybrid' ? await polishSummary(text, lang).catch(() => null) : null;
  res.json({ ok: true, text: polished ?? text, polished: Boolean(polished) });
});
