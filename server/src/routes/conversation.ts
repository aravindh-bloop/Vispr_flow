import { Router } from 'express';
import { z } from 'zod';
import { body, OptId, OptLang, params, query, SessionId, text } from '../http/validate.js';
import { config, engines } from '../config.js';
import { db } from '../db.js';
import { daysCsv, computeProgress, type UtteranceRow } from '../progress.js';
import { repo } from '../services.js';
import { translate } from '../translate.js';
import { textsFor } from '../phrase-texts.js';

export const conversationRouter = Router();

const TurnBody = z.object({
  sessionId: SessionId,
  profileId: OptId,
  role: z.enum(['speaker', 'listener']),
  text: text(2000).min(1),
  lang: OptLang,
  translateTo: OptLang,
});
const ProfileQuery = z.object({ profileId: OptId });

/**
 * POST /api/conversation/turn { sessionId, profileId, role: speaker|listener, text, lang?, translateTo? }
 * Saved turns feed Wispr Flow's context.conversation, the LLM decoder and the listener-question boost.
 * Listener turns are translated into the speaker's language only when an LLM is configured.
 */
conversationRouter.post('/conversation/turn', async (req, res) => {
  const b = body(TurnBody, req, res);
  if (!b) return;
  const { sessionId, role, text } = b;
  const profileId = b.profileId ?? repo.defaultProfileId();
  if (!profileId) return res.status(404).json({ ok: false, error: 'no_profile' });

  const id = Number(
    db
      .prepare('INSERT INTO conversation_turns (profile_id, session_id, role, text) VALUES (?, ?, ?, ?)')
      .run(profileId, sessionId, role, text).lastInsertRowid,
  );
  const from = b.lang ?? 'en';
  const to = b.translateTo ?? null;
  const translation = role === 'listener' && to && to !== from && engines.decoder === 'hybrid' ? await translate(text, from, to) : null;
  res.json({ ok: true, id, translation, translationAvailable: engines.decoder === 'hybrid' });
});

/** GET /api/conversation/:sessionId — the transcript. */
conversationRouter.get('/conversation/:sessionId', (req, res) => {
  const pr = params(z.object({ sessionId: SessionId }), req, res);
  if (!pr) return;
  const turns = db
    .prepare('SELECT id, role, text, created_at AS createdAt FROM conversation_turns WHERE session_id = ? ORDER BY id')
    .all(pr.sessionId);
  res.json({ ok: true, turns });
});

function progressFor(profileId: number) {
  const rows = (
    db.prepare('SELECT created_at, outcome, engine_stt, picked_rank FROM utterances WHERE profile_id = ? ORDER BY id').all(profileId) as {
      created_at: string;
      outcome: string | null;
      engine_stt: string | null;
      picked_rank: number | null;
    }[]
  ).map<UtteranceRow>((r) => ({ createdAt: r.created_at, outcome: r.outcome, engineStt: r.engine_stt, pickedRank: r.picked_rank }));
  return computeProgress(rows, config.timezone);
}

/** GET /api/progress?profileId= — clarity today, 14-day series, learning curve, learned count, needs practice. */
conversationRouter.get('/progress', (req, res) => {
  const q = query(ProfileQuery, req, res);
  if (!q) return;
  const profileId = q.profileId ?? repo.defaultProfileId();
  if (!profileId || !repo.getProfile(profileId)) return res.status(404).json({ ok: false, error: 'no_profile' });
  const p = progressFor(profileId);

  const learned = (
    db
      .prepare(
        'SELECT COUNT(*) AS n FROM variants v JOIN phrases p ON p.id = v.phrase_id WHERE p.profile_id = ? AND v.confirmed_count >= 1',
      )
      .get(profileId) as { n: number }
  ).n;

  // Most often misunderstood: rejections recorded on the phrase (wrong guesses) + rejected learned variants.
  const rejected = db
    .prepare(
      `SELECT p.id, COUNT(u.id) + COALESCE((SELECT SUM(v.rejected_count) FROM variants v WHERE v.phrase_id = p.id), 0) AS misses
       FROM phrases p LEFT JOIN utterances u ON u.top_phrase_id = p.id AND u.outcome = 'rejected'
       WHERE p.profile_id = ? GROUP BY p.id HAVING misses > 0 ORDER BY misses DESC LIMIT 8`,
    )
    .all(profileId) as { id: number; misses: number }[];
  const phrases = new Map(repo.listPhrases(profileId).map((x) => [x.id, x]));
  const needsPractice = rejected.flatMap((r) => {
    const ph = phrases.get(r.id);
    if (!ph) return [];
    const heard = (
      db
        .prepare(
          "SELECT heard_text FROM utterances WHERE top_phrase_id = ? AND outcome = 'rejected' AND heard_text != '' ORDER BY id DESC LIMIT 3",
        )
        .all(r.id) as {
        heard_text: string;
      }[]
    ).map((h) => h.heard_text);
    return { phraseId: r.id, meaningEn: ph.meaningEn, texts: textsFor(ph), icon: ph.icon, misses: r.misses, heardSamples: heard };
  });

  res.json({ ok: true, ...p, phrasesLearned: learned, needsPractice });
});

/** GET /api/progress.csv?profileId= — daily stats for a therapist's spreadsheet. */
conversationRouter.get('/progress.csv', (req, res) => {
  const q = query(ProfileQuery, req, res);
  if (!q) return;
  const profileId = q.profileId ?? repo.defaultProfileId();
  if (!profileId || !repo.getProfile(profileId)) return res.status(404).json({ ok: false, error: 'no_profile' });
  res
    .type('text/csv')
    .attachment(`vispr-flow-progress-${profileId}.csv`)
    .send(daysCsv(progressFor(profileId).days));
});
