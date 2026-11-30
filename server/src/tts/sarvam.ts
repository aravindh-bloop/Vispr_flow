/**
 * Sarvam text-to-speech — https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert
 * POST {SARVAM_TTS_URL}  header api-subscription-key
 * body { text (≤ 2500 chars), language_code: ta-IN | hi-IN | en-IN, model, speaker?, pace }
 * response { audios: [base64 WAV] }
 */
import { config } from '../config.js';
import { log } from '../log.js';

export const SARVAM_MAX_CHARS = 2500;
const LANGUAGE_CODE: Record<string, string> = { ta: 'ta-IN', hi: 'hi-IN', en: 'en-IN' };

export class TtsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The documented Sarvam text-to-speech request (URL + init) for one text. */
export function sarvamRequest(text: string, lang: string) {
  return {
    url: config.sarvamTtsUrl,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-subscription-key': config.sarvamApiKey ?? '' },
      body: JSON.stringify({
        text,
        language_code: LANGUAGE_CODE[lang] ?? 'en-IN',
        model: config.sarvamTtsModel,
        pace: config.sarvamPace,
        ...(config.sarvamSpeaker ? { speaker: config.sarvamSpeaker } : {}),
      }),
    } satisfies RequestInit,
  };
}

/** Returns WAV bytes. Throws TtsError (the client then falls back to the browser voice). */
export async function synthesize(text: string, lang: string): Promise<Buffer> {
  if (!config.sarvamApiKey) throw new TtsError('SARVAM_API_KEY not set', 503);
  const clean = text.trim();
  if (!clean || clean.length > SARVAM_MAX_CHARS) throw new TtsError(`text must be 1–${SARVAM_MAX_CHARS} characters`, 400);
  const started = Date.now();
  const { url, init } = sarvamRequest(clean, lang);
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(config.sarvamTimeoutMs) });
  } catch (err) {
    log.warn('tts_failed', { engine: 'sarvam', ms: Date.now() - started, reason: String(err) });
    throw new TtsError('sarvam unreachable', 502);
  }
  const body = (await res.json().catch(() => ({}))) as { audios?: string[]; error?: { message?: string } };
  if (!res.ok || !body.audios?.length) {
    log.warn('tts_failed', { engine: 'sarvam', ms: Date.now() - started, status: res.status, reason: body.error?.message ?? 'no audio' });
    throw new TtsError(body.error?.message ?? `sarvam HTTP ${res.status}`, 502);
  }
  log.info('tts', { engine: 'sarvam', model: config.sarvamTtsModel, lang, chars: clean.length, ms: Date.now() - started });
  return Buffer.from(body.audios.join(''), 'base64');
}
