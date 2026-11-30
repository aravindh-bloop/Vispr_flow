import { Router } from 'express';
import { z } from 'zod';
import { audioUpload } from '../http/upload.js';
import { body, Id, OptHHMM, OptId, OptLang, OptSessionId, text } from '../http/validate.js';
import { limits } from '../http/security.js';
import { WavError } from '../audio/wav.js';
import type { Outcome } from '../decoder/types.js';
import { applyFeedback, FeedbackError } from '../learning.js';
import { log } from '../log.js';
import { metrics } from '../metrics.js';
import { arms, localMinutes, repo } from '../services.js';
import { buildSttContext } from '../stt/context.js';
import { transcribe } from '../stt/index.js';
import { SttError } from '../stt/types.js';
import { engines } from '../config.js';
import { llmDecode } from '../decoder/llm.js';
import { llmRepair } from '../repair-llm.js';
import { understand, UnknownProfileError } from '../understand.js';

const OUTCOMES = ['spoken_auto', 'confirmed', 'picked', 'rejected', 'retry', 'emergency'] as const satisfies readonly Outcome[];

const UnderstandBody = z.object({
  profileId: OptId,
  sessionId: OptSessionId,
  text: text(2000).optional(),
  sttEngine: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['local-whisper', 'wispr-flow', 'tile', 'typed']).optional()),
  spokenLang: OptLang,
  replyLang: OptLang,
  localTime: OptHHMM,
  /** How long the speaker spoke (client recorder), for per-stage latency. */
  recordMs: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(0).max(600_000).optional()),
});

const FeedbackBody = z.object({
  utteranceId: z.number().int().positive(),
  phraseId: Id.nullish(),
  outcome: z.enum(OUTCOMES),
  correctedText: text(500).optional(),
  freeText: z.object({ en: text(500), native: text(500).optional() }).optional(),
  rank: z.number().int().min(0).max(20).optional(),
});

export const understandRouter = Router();

/**
 * POST /api/understand — multipart: `audio` (16 kHz WAV) or `text` (already-transcribed, for tiles/tests),
 * optional `profileId` (defaults to the first profile), `sessionId`, `localTime` ("HH:MM", speaker's clock).
 */
understandRouter.post('/understand', limits.understand, audioUpload, async (req, res, next) => {
  const b = body(UnderstandBody, req, res);
  if (!b) return;
  const profileId = b.profileId ?? repo.defaultProfileId();
  if (!profileId) return res.status(400).json({ ok: false, error: 'no_profile' });
  const { sessionId, spokenLang, replyLang } = b;
  const typed = b.text;
  if (!req.file && typed === undefined)
    return res.status(400).json({ ok: false, error: 'missing_audio_or_text', detail: 'send "audio" (WAV) or "text"' });

  try {
    let heardText = typed ?? '';
    // Client may transcribe first (to show the heard text early) and then send text + the engine it used.
    let sttEngine: string = b.sttEngine ?? 'typed';
    let sttMs = 0;
    // spokenLang: the language the speaker is talking in (app toggle); also what Whisper decodes in.
    if (req.file) {
      const stt = await transcribe(
        new Uint8Array(req.file.buffer),
        buildSttContext(profileId, sessionId, spokenLang ? [spokenLang] : undefined),
      );
      heardText = stt.text;
      sttEngine = stt.engine;
      sttMs = stt.ms;
    }
    const llm = engines.decoder === 'hybrid' ? llmDecode : null;
    const r = await understand(
      { repo, arms, llm, repairer: llm ? llmRepair : null },
      { profileId, heardText, sessionId, localMinutes: localMinutes(b.localTime), sttEngine, replyLang, spokenLang },
    );
    metrics.stageSeconds.observe({ stage: 'decode', engine: r.decoderEngine }, r.decodeMs / 1000);
    if (b.recordMs !== undefined) metrics.stageSeconds.observe({ stage: 'record', engine: 'browser' }, b.recordMs / 1000);
    log.info('understand', {
      recordMs: b.recordMs,
      utteranceId: r.utteranceId,
      sttEngine,
      sttMs,
      decoder: r.decoderEngine,
      decodeMs: r.decodeMs,
      route: r.route,
      top: r.candidates[0]?.meaningEn,
      confidence: r.candidates[0]?.confidence,
      emergency: r.emergency,
      contextKey: r.bandit?.contextKey,
    });
    res.json({ ok: true, ...r, sttEngine, sttMs });
  } catch (err) {
    if (err instanceof UnknownProfileError) return res.status(404).json({ ok: false, error: 'unknown_profile', detail: err.message });
    if (err instanceof WavError) return res.status(400).json({ ok: false, error: 'bad_audio', detail: err.message });
    if (err instanceof SttError) {
      // STT failed entirely (e.g. no local model): the UI routes to tiles.
      return res.status(err.code === 'timeout' ? 504 : 503).json({ ok: false, error: err.code, detail: err.message, route: 'retry' });
    }
    next(err);
  }
});

/** POST /api/feedback { utteranceId, phraseId | null, outcome, correctedText? } */
understandRouter.post('/feedback', (req, res, next) => {
  const b = body(FeedbackBody, req, res);
  if (!b) return;
  const { utteranceId, outcome } = b;
  try {
    const r = applyFeedback(
      { repo, arms },
      { utteranceId, phraseId: b.phraseId ?? null, outcome, correctedText: b.correctedText, freeText: b.freeText, rank: b.rank },
    );
    log.info('feedback', { utteranceId, outcome, phraseId: r.phraseId, reward: r.reward, learned: r.learned });
    res.json(r);
  } catch (err) {
    if (err instanceof FeedbackError) return res.status(err.status).json({ ok: false, error: 'bad_feedback', detail: err.message });
    next(err);
  }
});
