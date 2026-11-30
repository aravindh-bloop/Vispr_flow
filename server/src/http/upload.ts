/**
 * Audio uploads: in memory, ≤ MAX_AUDIO_MB, WAV only. The MIME type is checked by multer, the RIFF/WAVE header
 * before any engine runs (the full format check is parseWav: 16 kHz PCM16).
 */
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { config } from '../config.js';

const WAV_TYPES = new Set(['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave', 'application/octet-stream']);

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxAudioBytes, files: 1, fields: 20, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname !== 'audio') return cb(new HttpError(400, 'unexpected_file', `unexpected file field "${file.fieldname}"`));
    if (!WAV_TYPES.has(file.mimetype)) return cb(new HttpError(415, 'unsupported_media_type', `audio must be WAV (got ${file.mimetype})`));
    cb(null, true);
  },
});

const isWav = (b: Buffer) => b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE';

/** multer.single('audio') + header check. The file stays optional; routes decide whether they need it. */
export function audioUpload(req: Request, res: Response, next: NextFunction): void {
  upload.single('audio')(req, res, (err?: unknown) => {
    if (err) return next(err);
    if (req.file && !isWav(req.file.buffer)) return next(new HttpError(400, 'bad_audio', 'audio is not a RIFF/WAVE file'));
    next();
  });
}
