/**
 * The HTTP API end to end, in-process with a temporary database (speech engines mocked): a speaker's whole life
 * — create, understand, feedback (learning), phrases, care log, conversation, progress, backup → restore, delete.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/stt/local-whisper', () => ({
  transcribeLocal: vi.fn(async () => ({ text: 'thanni venum', engine: 'local-whisper', ms: 3 })),
  localModelStatus: () => 'ready',
  warmUp: () => undefined,
}));
vi.mock('../src/tts/piper', () => ({
  synthesizePiper: vi.fn(async () => Buffer.from('RIFF0000WAVE')),
  warmUpPiper: () => undefined,
  PIPER_MAX_CHARS: 1000,
}));

let base = '';
let server: Server;
beforeAll(async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vispr-routes-'));
  process.env.ENGINE_PING = '0';
  process.env.RATE_LIMIT_SETUP_PER_MIN = '1000';
  const { app } = await import('../src/app');
  const { resolveEngines } = await import('../src/engines/resolver');
  await resolveEngines({ ping: false });
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server?.close());

async function call<T = Record<string, unknown>>(method: string, p: string, body?: unknown): Promise<{ status: number; json: T }> {
  const res = await fetch(base + p, {
    method,
    headers: { 'content-type': 'application/json', origin: base },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : { raw: text }) as T };
}
const understand = async (profileId: number, text: string, lang = 'ta') => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ text, profileId: String(profileId), spokenLang: lang, replyLang: lang, localTime: '15:30' }))
    f.append(k, v);
  const res = await fetch(`${base}/api/understand`, { method: 'POST', body: f });
  return (await res.json()) as {
    utteranceId: number;
    route: string;
    candidates: { phraseId: number | null; meaningEn: string; text: string }[];
  };
};

type P = { profile: { id: number; name: string; languages: string[]; caregiverName: string | null } };

describe('a speaker, end to end over HTTP', () => {
  let id = 0;
  let water = 0;

  it('creates a speaker with starter phrases; defaults fill in', async () => {
    const r = await call<P>('POST', '/api/profile', {
      name: 'Route Test',
      languages: ['ta', 'en'],
      family: [{ name: 'Meena', relation: 'daughter' }],
      routine: [{ type: 'medicine', time: '08:00', name: 'BP tablet' }],
    });
    expect(r.status).toBe(200);
    id = r.json.profile.id;
    expect(r.json.profile.caregiverName).toBe('Meena');
    const ph = await call<{ phrases: { id: number; meaningEn: string }[] }>('GET', `/api/phrases?profileId=${id}`);
    water = ph.json.phrases.find((p) => p.meaningEn === 'I want water')?.id ?? 0;
    expect(ph.json.phrases.length).toBeGreaterThan(20);
    expect(water).toBeGreaterThan(0);
  });

  it('understands, learns from ✓, and is surer next time', async () => {
    const first = await understand(id, 'tha nni');
    const card = first.candidates.find((c) => c.phraseId === water);
    expect(card).toBeTruthy();
    const fb = await call('POST', '/api/feedback', { utteranceId: first.utteranceId, phraseId: water, outcome: 'picked' });
    expect(fb.json).toMatchObject({ ok: true, learned: true, phraseId: water });
    const again = await understand(id, 'tha nni');
    expect(again.candidates[0].phraseId).toBe(water);
  });

  it('broken speech and as-heard sentences over HTTP', async () => {
    // The speaker's own saved phrase wins over the built-in sentence (same meaning, their wording).
    expect((await understand(id, 'sleep me', 'en')).candidates[0].text).toMatch(/^I want to sleep\.?$/);
    expect((await understand(id, 'water cold me', 'en')).candidates[0].text).toBe('Please give me cold water.');
  });

  it('phrases: add, edit, delete', async () => {
    const add = await call<{ id: number }>('POST', '/api/phrases', {
      profileId: id,
      meaningEn: 'Open the window',
      texts: { ta: 'ஜன்னல் திறங்க' },
      icon: '🪟',
    });
    expect(add.status).toBe(200);
    expect((await call('PATCH', `/api/phrases/${add.json.id}`, { meaningEn: 'Please open the window' })).status).toBe(200);
    const list = await call<{ phrases: { id: number; meaningEn: string; texts: { ta?: string } }[] }>(
      'GET',
      `/api/phrases?profileId=${id}`,
    );
    expect(list.json.phrases.find((p) => p.id === add.json.id)).toMatchObject({
      meaningEn: 'Please open the window',
      texts: { ta: 'ஜன்னல் திறங்க' },
    });
    expect((await call('DELETE', `/api/phrases/${add.json.id}`)).status).toBe(200);
    expect((await call('DELETE', `/api/phrases/${add.json.id}`)).status).toBe(404);
  });

  it('care: pain and medicine are logged; today and the summary reflect them', async () => {
    expect((await call('POST', '/api/care/log', { profileId: id, kind: 'pain', area: 'head', level: 6, date: '2026-11-30' })).status).toBe(
      200,
    );
    expect(
      (
        await call('POST', '/api/care/log', {
          profileId: id,
          kind: 'routine',
          key: 'medicine|BP tablet|08:00',
          value: 'taken',
          date: '2026-11-30',
        })
      ).status,
    ).toBe(200);
    expect(
      (await call('POST', '/api/care/log', { profileId: id, kind: 'routine', key: 'meal|lunch|99:00', value: 'taken', date: '2026-11-30' }))
        .status,
    ).toBe(400);
    const care = await call<{ routine: { status: string | null }[]; pain: { area: string; level: number }[] }>(
      'GET',
      `/api/care?profileId=${id}&date=2026-11-30`,
    );
    expect(care.json.routine[0].status).toBe('taken');
    expect(care.json.pain[0]).toMatchObject({ area: 'head', level: 6 });
    const sum = await call<{ text: string }>('GET', `/api/care/summary?profileId=${id}&date=2026-11-30&clarity=70&attempts=3`);
    expect(sum.json.text).toMatch(/Route Test/);
  });

  it('conversation turns and the transcript; progress', async () => {
    expect(
      (
        await call('POST', '/api/conversation/turn', {
          sessionId: 's-1',
          profileId: id,
          role: 'listener',
          text: 'How are you?',
          lang: 'en',
        })
      ).status,
    ).toBe(200);
    expect(
      (await call('POST', '/api/conversation/turn', { sessionId: 's-1', profileId: id, role: 'speaker', text: 'I am okay' })).status,
    ).toBe(200);
    const t = await call<{ turns: { role: string; text: string }[] }>('GET', '/api/conversation/s-1');
    expect(t.json.turns.map((x) => x.role)).toEqual(['listener', 'speaker']);
    const p = await call<{ totalAttempts: number; phrasesLearned: number }>('GET', `/api/progress?profileId=${id}`);
    expect(p.json.totalAttempts).toBeGreaterThan(0);
    expect(p.json.phrasesLearned).toBeGreaterThan(0);
    const csv = await fetch(`${base}/api/progress.csv?profileId=${id}`);
    expect(csv.headers.get('content-type')).toMatch(/text\/csv/);
  });

  it('backup → restore as a new speaker (learned forms kept) → delete', async () => {
    const backup = await call<{ phrases: { meaningEn: string; variants: unknown[] }[] }>('GET', `/api/profile/${id}/backup`);
    expect(backup.json.phrases.find((p) => p.meaningEn === 'I want water')?.variants.length).toBeGreaterThan(0);
    const restored = await call<P>('POST', '/api/profile/import', backup.json);
    expect(restored.status).toBe(200);
    expect(restored.json.profile.id).not.toBe(id);
    expect((await call('POST', '/api/profile/import', { format: 'nope' })).status).toBe(400);
    for (const pid of [id, restored.json.profile.id]) expect((await call('DELETE', `/api/profile/${pid}`)).status).toBe(200);
    expect((await call('GET', `/api/profile?id=${id}`)).status).toBe(404);
  });

  it('alerts: simulated WhatsApp link without SMS; cancel marks a false alarm', async () => {
    const r = await call<P>('POST', '/api/profile', {
      name: 'Alert Test',
      languages: ['en'],
      caregiverName: 'Anu',
      caregiverPhone: '98765 43210',
    });
    const a = await call<{ id: number; status: string; whatsappUrl: string; message: string }>('POST', '/api/alert', {
      profileId: r.json.profile.id,
      phraseText: 'help',
      location: { lat: 13.08, lng: 80.27 },
    });
    expect(a.json.status).toBe('simulated');
    expect(a.json.whatsappUrl).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(a.json.message).toMatch(/maps/);
    expect((await call('POST', `/api/alert/${a.json.id}/cancel`)).json).toMatchObject({ status: 'cancelled' });
    expect((await call('POST', '/api/tile', { profileId: r.json.profile.id, phraseId: 999999 })).status).toBe(400);
    await call('DELETE', `/api/profile/${r.json.profile.id}`);
  });
});
