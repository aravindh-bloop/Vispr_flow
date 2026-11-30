import { Router } from 'express';
import { z } from 'zod';
import { audioUpload } from '../http/upload.js';
import { sendAudioError } from '../http/stt-errors.js';
import { body, OptId, OptSessionId } from '../http/validate.js';
import { limits } from '../http/security.js';
import { log } from '../log.js';
import { metrics } from '../metrics.js';
import { englishLoanwords } from '../stt/language.js';
import { buildSttContext } from '../stt/context.js';
import { transcribe } from '../stt/index.js';

const TranscribeBody = z.object({
  profileId: OptId,
  sessionId: OptSessionId,
  /** "auto", or a comma list of languages; the first is decoded. */
  lang: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z
      .string()
      .regex(/^(auto|ta|hi|en|te|kn|ml)(,(ta|hi|en|te|kn|ml)){0,5}$/, 'expected auto or a list like ta,en')
      .optional(),
  ),
  detect: z.enum(['1', 'true', '0', 'false', '']).optional(),
  /** How long the speaker spoke (client recorder), for per-stage latency. */
  recordMs: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().int().min(0).max(600_000).optional()),
});

export const transcribeRouter = Router();

/**
 * POST /api/transcribe — multipart `audio` (16 kHz mono WAV), optional `profileId`, `sessionId`, `lang`.
 * lang=auto: detect the spoken language (ta/hi/en) per utterance; the reply includes `detected` {lang, prob, mixed}.
 * With Wispr Flow the speaker's languages (e.g. ta,en) are sent and Flow handles code-mixing itself.
 */
/** lang=auto → detect and decode in the detected language; otherwise decode in lang[0], detecting only if asked. */
function sttContextFor(
  profileId: number | undefined,
  sessionId: string | undefined,
  lang: string[] | undefined,
  detectFlag: string | undefined,
) {
  const auto = lang?.[0] === 'auto';
  const detect = auto || detectFlag === '1' || detectFlag === 'true';
  return { ...buildSttContext(profileId, sessionId, auto ? undefined : lang), detect, forceLang: auto ? undefined : lang?.[0] };
}

transcribeRouter.post('/transcribe', limits.transcribe, audioUpload, async (req, res, next) => {
  if (!req.file) return res.status(400).json({ ok: false, error: 'missing_audio', detail: 'multipart field "audio" (WAV) is required' });
  const b = body(TranscribeBody, req, res);
  if (!b) return;
  const { profileId, sessionId } = b;
  const lang = b.lang?.split(',');

  try {
    // lang=auto: detect and decode in the detected language. lang=ta&detect=1: decode in Tamil, report detection.
    const auto = lang?.[0] === 'auto';
    const r = await transcribe(new Uint8Array(req.file.buffer), sttContextFor(profileId, sessionId, lang, b.detect));
    if (b.recordMs !== undefined) metrics.stageSeconds.observe({ stage: 'record', engine: 'browser' }, b.recordMs / 1000);
    log.info('utterance_stages', {
      recordMs: b.recordMs,
      sttMs: r.ms,
      sttEngine: r.engine,
      detected: r.detected?.lang,
      fellBack: r.fellBack,
    });
    // Tamil speech: English loanwords shown in English (display); `rawText` is what the decoder should use.
    const decodedTamil = (auto ? r.detected?.lang : lang?.[0]) === 'ta';
    const display = decodedTamil ? englishLoanwords(r.text) : r.text;
    res.json({ ok: true, text: display, rawText: r.text, engine: r.engine, ms: r.ms, fellBack: r.fellBack, detected: r.detected ?? null });
  } catch (err) {
    if (!sendAudioError(err, res)) next(err);
  }
});
