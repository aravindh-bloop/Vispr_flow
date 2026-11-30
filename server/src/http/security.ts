/**
 * Security headers (helmet) and rate limits.
 * CSP allows only our own origin, plus blob: for the recorder's AudioWorklet module and the TTS audio.
 */
import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { config } from '../config.js';
import { log } from '../log.js';
import { metrics } from '../metrics.js';

export const securityHeaders: RequestHandler = helmet({
  contentSecurityPolicy: {
    useDefaults: false,
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'blob:'], // AudioWorklet module is loaded from a blob: URL
      workerSrc: ["'self'", 'blob:'], // service worker (sw.js) + worklet
      mediaSrc: ["'self'", 'blob:'], // TTS audio is played from a blob: URL
      imgSrc: ["'self'", 'data:', 'blob:'],
      fontSrc: ["'self'", 'data:'],
      styleSrc: ["'self'"],
      connectSrc: ["'self'"],
      manifestSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
  },
  // Plain HTTP must keep working on localhost / LAN: no upgrade-insecure-requests, no HSTS on http.
  strictTransportSecurity: false,
  crossOriginEmbedderPolicy: false,
  referrerPolicy: { policy: 'no-referrer' },
});

function limiter(name: string, perMinute: number): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      metrics.errors.inc({ kind: 'rate_limited', route: name });
      log.warn('rate_limited', { route: name, ip: req.ip });
      res.status(429).json({
        ok: false,
        error: 'rate_limited',
        detail: `Too many requests (limit ${perMinute} per minute). Wait a moment and try again.`,
      });
    },
  });
}

/** One limiter per route, so each has its own budget per IP. */
export const limits = {
  understand: limiter('understand', config.rateLimits.speech),
  transcribe: limiter('transcribe', config.rateLimits.speech),
  tts: limiter('tts', config.rateLimits.speech),
  yesno: limiter('yesno', config.rateLimits.speech),
  record: limiter('record', config.rateLimits.speech),
  alert: limiter('alert', config.rateLimits.alert),
  setup: limiter('setup', config.rateLimits.setup),
};
