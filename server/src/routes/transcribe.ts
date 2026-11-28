import { Router } from 'express';
import multer from 'multer';
import { WavError } from '../audio/wav.js';
import { buildSttContext } from '../stt/context.js';
import { transcribe } from '../stt/index.js';
import { SttError } from '../stt/types.js';

// 60 s of 16 kHz PCM16 mono is ~1.9 MB; 25 MB matches the Wispr limit with lots of headroom.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

export const transcribeRouter = Router();

/** POST /api/transcribe — multipart `audio` (16 kHz mono WAV), optional `profileId`, `sessionId`, `lang`. */
transcribeRouter.post('/transcribe', upload.single('audio'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ ok: false, error: 'missing_audio' });
  const profileId = Number(req.body.profileId) || undefined;
  const sessionId = typeof req.body.sessionId === 'string' && req.body.sessionId ? req.body.sessionId : undefined;
  const lang = typeof req.body.lang === 'string' && req.body.lang ? req.body.lang.split(',') : undefined;

  try {
    const ctx = buildSttContext(profileId, sessionId, lang);
    const r = await transcribe(new Uint8Array(req.file.buffer), ctx);
    res.json({ ok: true, text: r.text, engine: r.engine, ms: r.ms, fellBack: r.fellBack });
  } catch (err) {
    if (err instanceof WavError) return res.status(400).json({ ok: false, error: 'bad_audio', detail: err.message });
    if (err instanceof SttError) {
      const status = err.code === 'timeout' ? 504 : 503;
      return res.status(status).json({ ok: false, error: err.code, detail: err.message, engine: err.engine });
    }
    next(err);
  }
});
