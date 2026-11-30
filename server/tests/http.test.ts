/**
 * HTTP hardening, tested against the real Express app in-process (temp database, engines mocked):
 * request IDs, security headers, validation errors, body / upload limits, rate limits, admin guard,
 * and the central error handler (no stack traces to clients).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/stt/local-whisper', () => ({
  transcribeLocal: vi.fn(async () => ({ text: 'thanni', engine: 'local-whisper', ms: 3 })),
  localModelStatus: () => 'ready',
  warmUp: () => undefined,
}));
const piper = vi.hoisted(() => ({ fail: false }));
vi.mock('../src/tts/piper', () => ({
  synthesizePiper: vi.fn(async () => {
    if (piper.fail) throw new Error('secret internal detail at /opt/piper/worker.py:42');
    return Buffer.from('RIFF0000WAVE');
  }),
  warmUpPiper: () => undefined,
  PIPER_MAX_CHARS: 1000,
}));

let base = '';
let server: Server;
let config: typeof import('../src/config').config;

beforeAll(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vispr-http-'));
  process.env.ENGINE_PING = '0';
  ({ config } = await import('../src/config'));
  const { app } = await import('../src/app');
  const { resolveEngines } = await import('../src/engines/resolver');
  await resolveEngines({ ping: false });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server?.close());

const post = (p: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

function wav(bytes = 3200): Uint8Array {
  const b = Buffer.alloc(44 + bytes);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(36 + bytes, 4);
  b.write('WAVEfmt ', 8, 'ascii');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii');
  b.writeUInt32LE(bytes, 40);
  return new Uint8Array(b);
}
const upload = (p: string, file: Uint8Array, type = 'audio/wav') => {
  const form = new FormData();
  form.append('audio', new Blob([file], { type }), 'a.wav');
  return fetch(base + p, { method: 'POST', body: form });
};

describe('request IDs and headers', () => {
  it('every response has X-Request-Id (incoming valid IDs are kept)', async () => {
    const a = await fetch(`${base}/api/health`);
    expect(a.headers.get('x-request-id')).toMatch(/^[\w-]{8,}$/);
    const b = await fetch(`${base}/api/nope`, { headers: { 'x-request-id': 'trace-123' } });
    expect(b.status).toBe(404);
    expect(b.headers.get('x-request-id')).toBe('trace-123');
  });
  it('helmet CSP allows our own audio/worklet blobs; no x-powered-by', async () => {
    const r = await fetch(`${base}/api/health`);
    const csp = r.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' blob:");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(r.headers.get('x-powered-by')).toBeNull();
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
  });
});

describe('validation → 400 with clear JSON', () => {
  it('missing / wrong fields name the field', async () => {
    const r = await post('/api/tts', { lang: 'fr' });
    expect(r.status).toBe(400);
    const j = (await r.json()) as { error: string; issues: { path: string }[] };
    expect(j.error).toBe('bad_request');
    expect(j.issues.map((i) => i.path).sort()).toEqual(['lang', 'text']);
    const f = await post('/api/feedback', { utteranceId: 'x', outcome: 'maybe' });
    expect(f.status).toBe(400);
  });
  it('query and params are validated too', async () => {
    expect((await fetch(`${base}/api/care?profileId=1&date=yesterday`)).status).toBe(400);
    expect((await fetch(`${base}/api/profile/abc/backup`)).status).toBe(400);
  });
  it('invalid JSON → 400 bad_json; JSON over 100 KB → 413', async () => {
    const bad = await post('/api/tts', '{"text":');
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('bad_json');
    const big = await post('/api/tts', { text: 'x'.repeat(120 * 1024) });
    expect(big.status).toBe(413);
  });
});

describe('audio uploads', () => {
  it('non-WAV MIME → 415; WAV MIME with a non-RIFF body → 400; over 5 MB → 413', async () => {
    expect((await upload('/api/transcribe', wav(), 'audio/mpeg')).status).toBe(415);
    const fake = await upload('/api/transcribe', new TextEncoder().encode('not a wav file at all'));
    expect(fake.status).toBe(400);
    expect(((await fake.json()) as { error: string }).error).toBe('bad_audio');
    expect((await upload('/api/transcribe', wav(5 * 1024 * 1024 + 10))).status).toBe(413);
  });
  it('a valid WAV is transcribed', async () => {
    const r = await upload('/api/transcribe', wav());
    expect(r.status).toBe(200);
    expect(((await r.json()) as { text: string }).text).toBe('thanni');
  });
});

describe('rate limits', () => {
  it('/api/alert: 5 per minute per IP, then 429 with a clear message', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await post('/api/alert', { profileId: 999999, phraseText: 'help' })).status);
    expect(codes.slice(0, 5).every((c) => c === 404)).toBe(true);
    expect(codes[5]).toBe(429);
  });
  it('normal use stays far below the speech limit (60/min)', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 20; i++) codes.push((await post('/api/tts', { text: 'hello', lang: 'en' })).status);
    expect(codes.every((c) => c === 200)).toBe(true);
  });
});

describe('admin guard on destructive endpoints', () => {
  it('without ADMIN_TOKEN: same-origin / localhost allowed, other sites refused', async () => {
    const cross = await fetch(`${base}/api/profile/999999`, { method: 'DELETE', headers: { origin: 'https://evil.example' } });
    expect(cross.status).toBe(403);
    const same = await fetch(`${base}/api/profile/999999`, { method: 'DELETE', headers: { origin: base } });
    expect(same.status).toBe(404); // allowed through the guard; no such speaker
    const restore = await post('/api/profile/import', { format: 'x' }, { origin: 'https://evil.example' });
    expect(restore.status).toBe(403);
  });
  it('with ADMIN_TOKEN: the token is required', async () => {
    Object.assign(config, { adminToken: 'let-me-in' });
    try {
      expect((await fetch(`${base}/api/profile/999999`, { method: 'DELETE' })).status).toBe(401);
      expect((await fetch(`${base}/api/profile/999999`, { method: 'DELETE', headers: { 'x-admin-token': 'nope' } })).status).toBe(401);
      expect((await fetch(`${base}/api/profile/999999`, { method: 'DELETE', headers: { 'x-admin-token': 'let-me-in' } })).status).toBe(404);
    } finally {
      Object.assign(config, { adminToken: undefined });
    }
  });
});

describe('central error handler', () => {
  it('500: generic message + request ID, never the stack or internal detail', async () => {
    piper.fail = true;
    try {
      const r = await post('/api/tts', { text: 'hello', lang: 'en' });
      expect(r.status).toBe(500);
      const raw = await r.text();
      const j = JSON.parse(raw) as { error: string; requestId: string };
      expect(j.error).toBe('internal_error');
      expect(j.requestId).toBe(r.headers.get('x-request-id'));
      expect(raw).not.toMatch(/worker\.py|secret|at .*\(|\.ts:\d+/);
    } finally {
      piper.fail = false;
    }
  });
});
