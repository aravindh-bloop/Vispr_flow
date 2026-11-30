/** Shared HTTP mapping for audio and speech-engine failures. */
import type { Response } from 'express';
import { WavError } from '../audio/wav.js';
import { SttError } from '../stt/types.js';

/**
 * Bad audio → 400; speech engine timed out → 504; unavailable → 503 (the UI then offers Quick phrases).
 * Returns false for any other error (the caller passes it on to the central error handler).
 */
export function sendAudioError(err: unknown, res: Response, extra: Record<string, unknown> = {}): boolean {
  if (err instanceof WavError) {
    res.status(400).json({ ok: false, error: 'bad_audio', detail: err.message });
    return true;
  }
  if (err instanceof SttError) {
    res.status(err.code === 'timeout' ? 504 : 503).json({ ok: false, error: err.code, detail: err.message, engine: err.engine, ...extra });
    return true;
  }
  return false;
}
