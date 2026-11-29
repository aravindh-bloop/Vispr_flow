import { Router } from 'express';
import { synthesize, TtsError } from '../tts/sarvam.js';

export const ttsRouter = Router();

/** POST /api/tts { text, lang: ta|hi|en } → audio/wav (only when SARVAM_API_KEY is set; otherwise 503). */
ttsRouter.post('/tts', async (req, res, next) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const lang = typeof req.body?.lang === 'string' ? req.body.lang : 'en';
  try {
    const wav = await synthesize(text, lang);
    res.type('audio/wav').send(wav);
  } catch (err) {
    if (err instanceof TtsError) return res.status(err.status).json({ ok: false, error: 'tts_unavailable', detail: err.message });
    next(err);
  }
});
