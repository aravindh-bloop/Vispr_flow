/**
 * Guard for destructive endpoints (delete a speaker, restore a backup).
 *  - ADMIN_TOKEN set: the request must carry `X-Admin-Token: <token>` (or `Authorization: Bearer <token>`).
 *  - unset: browser requests only from the app itself (Origin matches Host / Sec-Fetch-Site: same-origin);
 *    requests without an Origin (curl, scripts) only from the loopback interface. This stops other websites from deleting data (CSRF); it is not
 *    authentication — set ADMIN_TOKEN when the app is reachable by people you don't trust.
 */
import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { log } from '../log.js';

function tokenMatches(got: string, want: string): boolean {
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isSameOrigin(req: Request): boolean {
  const origin = req.get('origin');
  if (origin) {
    try {
      return new URL(origin).host === req.get('host');
    } catch {
      return false;
    }
  }
  return req.get('sec-fetch-site') === 'same-origin';
}

export function isLoopback(addr: string | undefined): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const want = config.adminToken;
  if (want) {
    const got = req.get('x-admin-token') ?? req.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    if (got && tokenMatches(got, want)) return next();
    log.warn('admin_denied', { path: req.path, reason: 'token' });
    res.status(401).json({ ok: false, error: 'admin_token_required', detail: 'This action needs the admin token (X-Admin-Token header).' });
    return;
  }
  // A browser always sends Origin on DELETE/POST: if present it must be this app (a page from another site in a
  // browser on this machine also arrives from loopback). No Origin (curl, scripts): loopback only.
  const hasOrigin = Boolean(req.get('origin') || req.get('sec-fetch-site'));
  if (hasOrigin ? isSameOrigin(req) : isLoopback(req.socket.remoteAddress)) return next();
  log.warn('admin_denied', { path: req.path, reason: 'cross_origin' });
  res.status(403).json({
    ok: false,
    error: 'forbidden',
    detail: 'Only accepted from the app itself or localhost. Set ADMIN_TOKEN to allow other clients.',
  });
}
