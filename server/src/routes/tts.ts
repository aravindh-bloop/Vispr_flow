import { Router } from 'express';
import { z } from 'zod';
import { limits } from '../http/security.js';
import { body, Lang } from '../http/validate.js';
import { log } from '../log.js';
import { speakText } from '../tts/index.js';
import { TtsError } from '../tts/sarvam.js';

export const ttsRouter = Router();

const TtsBody = z.object({
  text: z.string().trim().min(1).max(2500),
  lang: Lang.default('en'),
  rate: z.coerce.number().min(0.5).max(2).optional(),
});

/**
 * POST /api/tts { text, lang: ta|hi|en, rate? } → audio/wav.
 * Sarvam when keyed (falls back to Piper on any error); Piper otherwise; 503 only if neither is available.
 */
ttsRouter.post('/tts', limits.tts, async (req, res, next) => {
  const b = body(TtsBody, req, res);
  if (!b) return;
  const { text, lang } = b;
  const rate = b.rate ?? 1;
  const started = Date.now();
  try {
    const { wav, engine, cached } = await speakText(text, lang, rate);
    log.info('tts', { engine, lang, chars: text.length, ms: Date.now() - started, cached: Boolean(cached) });
    res
      .set('X-TTS-Engine', engine)
      .set('X-TTS-Cache', cached ? 'hit' : 'miss')
      .type('audio/wav')
      .send(wav);
  } catch (err) {
    if (err instanceof TtsError) return res.status(err.status).json({ ok: false, error: 'tts_unavailable', detail: err.message });
    next(err);
  }
});
