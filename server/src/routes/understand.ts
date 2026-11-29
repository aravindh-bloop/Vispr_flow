import { Router } from 'express';
import multer from 'multer';
import { WavError } from '../audio/wav.js';
import type { Outcome } from '../decoder/types.js';
import { applyFeedback, FeedbackError } from '../learning.js';
import { log } from '../log.js';
import { arms, localMinutes, repo } from '../services.js';
import { buildSttContext } from '../stt/context.js';
import { transcribe } from '../stt/index.js';
import { SttError } from '../stt/types.js';
import { engines } from '../config.js';
import { llmDecode } from '../decoder/llm.js';
import { llmRepair } from '../repair-llm.js';
import { understand, UnknownProfileError } from '../understand.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const OUTCOMES: Outcome[] = ['spoken_auto', 'confirmed', 'picked', 'rejected', 'retry', 'emergency'];

export const understandRouter = Router();

/**
 * POST /api/understand — multipart: `audio` (16 kHz WAV) or `text` (already-transcribed, for tiles/tests),
 * optional `profileId` (defaults to the first profile), `sessionId`, `localTime` ("HH:MM", speaker's clock).
 */
understandRouter.post('/understand', upload.single('audio'), async (req, res, next) => {
  const profileId = Number(req.body.profileId) || repo.defaultProfileId();
  if (!profileId) return res.status(400).json({ ok: false, error: 'no_profile' });
  const sessionId = typeof req.body.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : undefined;
  const typed = typeof req.body.text === 'string' ? req.body.text : undefined;
  if (!req.file && typed === undefined) return res.status(400).json({ ok: false, error: 'missing_audio_or_text' });

  try {
    let heardText = typed ?? '';
    // Client may transcribe first (to show the heard text early) and then send text + the engine it used.
    let sttEngine = typeof req.body.sttEngine === 'string' && /^(local-whisper|wispr-flow|tile|typed)$/.test(req.body.sttEngine) ? req.body.sttEngine : 'typed';
    let sttMs = 0;
    // The language the speaker is talking in (app toggle); also what Whisper decodes in.
    const spokenLang = typeof req.body.spokenLang === 'string' && /^(ta|hi|en)$/.test(req.body.spokenLang) ? req.body.spokenLang : undefined;
    if (req.file) {
      const stt = await transcribe(new Uint8Array(req.file.buffer), buildSttContext(profileId, sessionId, spokenLang ? [spokenLang] : undefined));
      heardText = stt.text;
      sttEngine = stt.engine;
      sttMs = stt.ms;
    }
    const replyLang = typeof req.body.replyLang === 'string' && /^(ta|hi|en)$/.test(req.body.replyLang) ? req.body.replyLang : undefined;
    const llm = engines.decoder === 'hybrid' ? llmDecode : null;
    const r = await understand({ repo, arms, llm, repairer: llm ? llmRepair : null }, { profileId, heardText, sessionId, localMinutes: localMinutes(req.body.localTime), sttEngine, replyLang, spokenLang });
    log.info('understand', {
      utteranceId: r.utteranceId, sttEngine, sttMs, decoder: r.decoderEngine, decodeMs: r.decodeMs,
      route: r.route, top: r.candidates[0]?.meaningEn, confidence: r.candidates[0]?.confidence, emergency: r.emergency,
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
  const { utteranceId, phraseId, outcome, correctedText, freeText, rank } = (req.body ?? {}) as Record<string, unknown>;
  const ft = freeText as { en?: unknown; native?: unknown } | undefined;
  if (!Number.isInteger(utteranceId) || !OUTCOMES.includes(outcome as Outcome)) {
    return res.status(400).json({ ok: false, error: 'bad_request', detail: `need integer utteranceId and outcome in ${OUTCOMES.join('|')}` });
  }
  try {
    const r = applyFeedback(
      { repo, arms },
      {
        utteranceId: utteranceId as number,
        phraseId: Number.isInteger(phraseId) ? (phraseId as number) : null,
        outcome: outcome as Outcome,
        correctedText: typeof correctedText === 'string' ? correctedText : undefined,
        freeText: ft && typeof ft.en === 'string' ? { en: ft.en, native: typeof ft.native === 'string' ? ft.native : undefined } : undefined,
        rank: Number.isInteger(rank) ? (rank as number) : undefined,
      },
    );
    log.info('feedback', { utteranceId, outcome, phraseId: r.phraseId, reward: r.reward, learned: r.learned });
    res.json(r);
  } catch (err) {
    if (err instanceof FeedbackError) return res.status(err.status).json({ ok: false, error: 'bad_feedback', detail: err.message });
    next(err);
  }
});
