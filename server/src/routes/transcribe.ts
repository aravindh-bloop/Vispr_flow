import { Router } from 'express';
import multer from 'multer';
import { englishLoanwords } from '../stt/language.js';
import { WavError } from '../audio/wav.js';
import { buildSttContext } from '../stt/context.js';
import { transcribe } from '../stt/index.js';
import { SttError } from '../stt/types.js';

// 60 s of 16 kHz PCM16 mono is ~1.9 MB; 25 MB matches the Wispr limit with lots of headroom.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

export const transcribeRouter = Router();

/**
 * POST /api/transcribe — multipart `audio` (16 kHz mono WAV), optional `profileId`, `sessionId`, `lang`.
 * lang=auto: detect the spoken language (ta/hi/en) per utterance; the reply includes `detected` {lang, prob, mixed}.
 * With Wispr Flow the speaker's languages (e.g. ta,en) are sent and Flow handles code-mixing itself.
 */
transcribeRouter.post('/transcribe', upload.single('audio'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ ok: false, error: 'missing_audio' });
  const profileId = Number(req.body.profileId) || undefined;
  const sessionId = typeof req.body.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : undefined;
  const lang = typeof req.body.lang === 'string' && req.body.lang ? req.body.lang.split(',') : undefined;

  try {
    const auto = lang?.[0] === 'auto';
    const ctx = { ...buildSttContext(profileId, sessionId, auto ? undefined : lang), detect: auto };
    const r = await transcribe(new Uint8Array(req.file.buffer), ctx);
    // Tamil speech: English loanwords shown in English (display); `rawText` is what the decoder should use.
    const display = r.detected?.lang === 'ta' ? englishLoanwords(r.text) : r.text;
    res.json({ ok: true, text: display, rawText: r.text, engine: r.engine, ms: r.ms, fellBack: r.fellBack, detected: r.detected ?? null });
  } catch (err) {
    if (err instanceof WavError) return res.status(400).json({ ok: false, error: 'bad_audio', detail: err.message });
    if (err instanceof SttError) {
      const status = err.code === 'timeout' ? 504 : 503;
      return res.status(status).json({ ok: false, error: err.code, detail: err.message, engine: err.engine });
    }
    next(err);
  }
});
