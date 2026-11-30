import { Router } from 'express';
import { log } from '../log.js';
import { speakText } from '../tts/index.js';
import { TtsError } from '../tts/sarvam.js';

export const ttsRouter = Router();

/**
 * POST /api/tts { text, lang: ta|hi|en, rate? } → audio/wav.
 * Sarvam when keyed (falls back to Piper on any error); Piper otherwise; 503 only if neither is available.
 */
ttsRouter.post('/tts', async (req, res, next) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const lang = typeof req.body?.lang === 'string' && /^(ta|hi|en)$/.test(req.body.lang) ? req.body.lang : 'en';
  const rate = Number(req.body?.rate) || 1;
  const started = Date.now();
  try {
    const { wav, engine } = await speakText(text, lang, rate);
    log.info('tts', { engine, lang, chars: text.length, ms: Date.now() - started });
    res.set('X-TTS-Engine', engine).type('audio/wav').send(wav);
  } catch (err) {
    if (err instanceof TtsError) return res.status(err.status).json({ ok: false, error: 'tts_unavailable', detail: err.message });
    next(err);
  }
});
