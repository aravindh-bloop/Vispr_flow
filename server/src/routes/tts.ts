import { Router } from 'express';
import { engines } from '../config.js';
import { log } from '../log.js';
import { synthesizePiper } from '../tts/piper.js';
import { synthesize, TtsError } from '../tts/sarvam.js';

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
    let wav: Buffer;
    let engine = engines.tts;
    if (engines.tts === 'sarvam') {
      try {
        wav = await synthesize(text, lang);
      } catch (err) {
        if (err instanceof TtsError && err.status === 400) throw err;
        log.warn('tts_fallback', { from: 'sarvam', to: 'piper', message: err instanceof Error ? err.message : String(err) });
        wav = await synthesizePiper(text, lang, rate);
        engine = 'piper';
      }
    } else wav = await synthesizePiper(text, lang, rate);
    log.info('tts', { engine, lang, chars: text.length, ms: Date.now() - started });
    res.set('X-TTS-Engine', engine).type('audio/wav').send(wav);
  } catch (err) {
    if (err instanceof TtsError) return res.status(err.status).json({ ok: false, error: 'tts_unavailable', detail: err.message });
    next(err);
  }
});
