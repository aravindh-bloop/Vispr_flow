/**
 * Dual pipeline: startup resolver, contract tests for every cloud engine (mocked HTTP), and parity between the
 * local and cloud pipelines. No real keys or network are used.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/stt/local-whisper', () => ({
  transcribeLocal: vi.fn(async () => ({ text: 'தண்ணி வேணும்', engine: 'local-whisper', ms: 7 })),
  localModelStatus: () => 'ready',
  warmUp: () => undefined,
}));
vi.mock('../src/tts/piper', () => ({
  synthesizePiper: vi.fn(async () => Buffer.from('PIPER-WAV')),
  warmUpPiper: () => undefined,
  PIPER_MAX_CHARS: 1000,
}));

import { encodeWav } from '../../client/src/audio/wav';
import { config, engines, isPlaceholder } from '../src/config';
import { plan, pingAll, resolveEngines, summary, type Keys } from '../src/engines/resolver';
import { engineStatus, resetStatus } from '../src/engines/status';
import { generateJson } from '../src/llm/client';
import { metrics, resetMetrics } from '../src/metrics';
import { transcribe } from '../src/stt/index';
import { speakText, ttsCache } from '../src/tts/index';
import { sendSms } from '../src/emergency';
import { understand } from '../src/understand';
import type { LlmDecoder } from '../src/decoder/llm';
import { AFTERNOON, freshSpeaker } from './helpers';

const WAV = new Uint8Array(encodeWav(new Float32Array(16_000), 16_000));
const CTX = { languages: ['ta', 'en'], dictionary: [], messages: [] };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const timeoutError = () => Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
const NO_KEYS: Keys = { piper: true };
const ALL_KEYS: Keys = {
  wispr: { key: 'w', url: 'https://wispr.test/api' },
  llm: { provider: 'gemini', key: 'g', url: 'https://gemini.test/v1beta', model: 'gemini-x' },
  sarvam: { key: 's', url: 'https://sarvam.test/tts' },
  twilio: { sid: 'AC1', user: 'AC1', pass: 't', url: 'https://twilio.test/2010-04-01' },
  piper: true,
};
const saved = { ...config };
const savedEngines = { ...engines };

beforeEach(() => {
  resetStatus();
  resetMetrics();
  ttsCache.clear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.assign(config, saved);
  Object.assign(engines, savedEngines);
});

describe('placeholders count as not set', () => {
  it.each(['', '  ', 'your_wispr_flow_api_key', 'your-gemini-key-here', 'changeme', '<key>', '...', 'xxxx', 'placeholder'])('"%s"', (v) => {
    expect(isPlaceholder(v)).toBe(true);
  });
  it('real-looking keys are kept', () => {
    expect(isPlaceholder('live-openai-key-7f3a9c')).toBe(false);
    expect(isPlaceholder('live-gemini-key-2b8d41')).toBe(false);
  });
});

describe('engine resolver', () => {
  it('no keys → every stage local, one clear summary', () => {
    const s = plan(NO_KEYS);
    expect(Object.values(s).map((x) => x.engine)).toEqual(['local-whisper', 'phonetic', 'piper', 'whatsapp-link']);
    expect(summary(s)).toMatch(
      /^Engine check: WISPR_API_KEY not found → using local Whisper\. LLM key not found → phonetic decoder\. SARVAM_API_KEY not found → Piper voices\..*fully functional on its local engine\.$/,
    );
  });
  it('keys that pass the check → cloud engines', () => {
    expect(Object.values(plan(ALL_KEYS)).map((x) => x.engine)).toEqual(['wispr-flow', 'hybrid', 'sarvam', 'sms']);
  });
  it('a rejected key → local engine for that stage only, with the reason', async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      String(url).includes('wispr') ? json({ detail: 'bad key' }, 401) : String(url).includes('sarvam') ? json({}, 422) : json({}, 200),
    );
    const s = plan(ALL_KEYS, await pingAll(ALL_KEYS, fetchImpl as unknown as typeof fetch));
    expect(s.stt).toMatchObject({ engine: 'local-whisper', cloud: false });
    expect(s.stt.reason).toBe('WISPR_API_KEY key rejected (HTTP 401) → using local Whisper');
    expect(s.tts.engine).toBe('sarvam'); // 422 = passed auth, failed validation of the empty probe
    expect(s.decoder.engine).toBe('hybrid');
    expect(s.alerts.engine).toBe('sms');
  });
  it('Gemini 400 (API_KEY_INVALID) and an unknown model (404) → phonetic', async () => {
    for (const status of [400, 404]) {
      const s = plan(ALL_KEYS, await pingAll(ALL_KEYS, (async () => json({}, status)) as unknown as typeof fetch));
      expect(s.decoder.engine).toBe('phonetic');
    }
  });
  it('unreachable or slow → local, and startup never waits past the budget', async () => {
    const hang = (() => new Promise(() => undefined)) as unknown as typeof fetch;
    const started = Date.now();
    const s = await resolveEngines({ keys: ALL_KEYS, ping: true, fetchImpl: hang, budgetMs: 150 });
    expect(Date.now() - started).toBeLessThan(1000);
    // No answer within the budget: keys stay configured, nothing was rejected.
    expect(s.stt.engine).toBe('wispr-flow');
    const down = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;
    const s2 = await resolveEngines({ keys: ALL_KEYS, ping: true, fetchImpl: down });
    expect(Object.values(s2).every((x) => !x.cloud)).toBe(true);
    expect(s2.stt.reason).toMatch(/unreachable/);
    expect(engines).toMatchObject({ stt: 'local', decoder: 'phonetic', tts: 'piper' });
  });
  it('a per-stage timeout counts as unreachable', async () => {
    const slow = (async () => {
      throw timeoutError();
    }) as unknown as typeof fetch;
    const s = plan(ALL_KEYS, await pingAll(ALL_KEYS, slow, 50));
    expect(s.tts.reason).toMatch(/no answer within 50 ms/);
  });
  it('the result is exposed for /api/health and /api/ready', async () => {
    await resolveEngines({ keys: NO_KEYS, ping: false });
    expect(engineStatus().resolvedAt).not.toBeNull();
    expect(engineStatus().stages.stt.engine).toBe('local-whisper');
  });
});

describe('Wispr Flow contract (mocked HTTP) → local Whisper fallback', () => {
  beforeEach(() => {
    Object.assign(config, { wisprApiKey: 'w-key', wisprApiUrl: 'https://wispr.test/api' });
    engines.stt = 'wispr';
  });
  it('success → Wispr text', async () => {
    const f = vi.fn(async () => json({ text: ' I want water ', detected_language: 'en' }));
    vi.stubGlobal('fetch', f);
    const r = await transcribe(WAV, CTX);
    expect(r).toMatchObject({ engine: 'wispr-flow', text: 'I want water', fellBack: false });
    expect(f).toHaveBeenCalledTimes(1);
  });
  const cases: [string, () => Promise<Response>, number, RegExp, string][] = [
    ['401', async () => json({ detail: 'invalid' }, 401), 1, /rejected the API key/, 'auth'],
    ['429', async () => json({}, 429), 1, /rate limit/, 'rate_limited'],
    ['5xx (retried once)', async () => json({}, 503), 2, /HTTP 503/, 'upstream'],
    [
      'timeout (not retried)',
      async () => {
        throw timeoutError();
      },
      1,
      /did not answer/,
      'timeout',
    ],
    [
      'network (retried once)',
      async () => {
        throw new TypeError('fetch failed');
      },
      2,
      /unreachable/,
      'network',
    ],
    ['malformed', async () => new Response('<html>oops</html>', { status: 200 }), 1, /unexpected response/, 'malformed'],
  ];
  it.each(cases)('%s → local Whisper, reason recorded, banner updated, counted', async (_n, impl, calls, reason, code) => {
    const f = vi.fn(impl);
    vi.stubGlobal('fetch', f);
    const r = await transcribe(WAV, CTX);
    expect(r).toMatchObject({ engine: 'local-whisper', fellBack: true, text: 'தண்ணி வேணும்' });
    expect(r.fallbackReason).toMatch(reason);
    expect(f).toHaveBeenCalledTimes(calls);
    expect(engineStatus().stages.stt.fallback?.message).toBe('Wispr Flow unavailable — switched to local Whisper.');
    expect(metrics.fallbacks.get({ stage: 'stt', from: 'wispr-flow', to: 'local-whisper', reason: code })).toBe(1);
  });
  it('a 5xx then success → Wispr (the retry worked), banner cleared', async () => {
    let n = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => (n++ === 0 ? json({}, 502) : json({ text: 'ok' }))),
    );
    expect((await transcribe(WAV, CTX)).engine).toBe('wispr-flow');
    expect(engineStatus().stages.stt.fallback).toBeUndefined();
  });
});

describe('Sarvam contract (mocked HTTP) → Piper fallback', () => {
  beforeEach(() => {
    Object.assign(config, { sarvamApiKey: 's-key' });
    engines.tts = 'sarvam';
  });
  it('success → Sarvam audio', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ audios: [Buffer.from('SARVAM').toString('base64')] })),
    );
    const r = await speakText('hello', 'en');
    expect(r).toMatchObject({ engine: 'sarvam', fellBack: false });
    expect(r.wav.toString()).toBe('SARVAM');
  });
  it.each([
    ['401', async () => json({ error: { message: 'invalid key' } }, 401)],
    ['429', async () => json({ error: { message: 'rate' } }, 429)],
    ['5xx', async () => json({}, 500)],
    [
      'timeout',
      async () => {
        throw timeoutError();
      },
    ],
    ['malformed', async () => json({ audios: [] })],
  ])('%s → Piper, banner updated', async (_n, impl) => {
    vi.stubGlobal('fetch', vi.fn(impl));
    const r = await speakText('hello', 'en');
    expect(r).toMatchObject({ engine: 'piper', fellBack: true });
    expect(r.wav.toString()).toBe('PIPER-WAV');
    expect(engineStatus().stages.tts.fallback?.message).toBe('Sarvam voice unavailable — switched to Piper voice.');
  });
  it('text the caller must fix (400) is reported, not hidden behind Piper', async () => {
    await expect(speakText('x'.repeat(2501), 'en')).rejects.toMatchObject({ status: 400 });
  });
});

describe('LLM decoder contract (mocked HTTP) → phonetic decoder', () => {
  const providers = [
    { provider: 'gemini' as const, apiKey: 'g', model: 'gemini-x', baseUrl: 'https://gemini.test/v1beta', timeoutMs: 1000 },
    { provider: 'openai' as const, apiKey: 'o', model: 'gpt-x', baseUrl: 'https://openai.test/v1', timeoutMs: 1000 },
  ];
  const req = {
    name: 'probe',
    system: 's',
    user: 'u',
    schema: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false },
  };
  const ok = {
    gemini: { candidates: [{ content: { parts: [{ text: '{"a":"b"}' }] }, finishReason: 'STOP' }] },
    openai: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"a":"b"}' }] }] },
  };
  for (const p of providers) {
    it(`${p.provider}: success → JSON`, async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => json(ok[p.provider])),
      );
      expect(await generateJson(req, p)).toEqual({ a: 'b' });
    });
    it.each([
      ['401', async () => json({ error: { message: 'bad key' } }, 401), 'auth'],
      ['429', async () => json({ error: { message: 'quota' } }, 429), 'rate_limited'],
      ['5xx', async () => json({}, 500), 'upstream'],
      [
        'timeout',
        async () => {
          throw timeoutError();
        },
        'timeout',
      ],
      ['malformed', async () => json({ nothing: true }), 'malformed'],
    ])(`${p.provider}: %s → null (phonetic answers), counted`, async (_n, impl, code) => {
      vi.stubGlobal('fetch', vi.fn(impl));
      expect(await generateJson(req, p)).toBeNull();
      expect(metrics.fallbacks.get({ stage: 'decoder', from: 'hybrid', to: 'phonetic', reason: code })).toBe(1);
      expect(engineStatus().stages.decoder.fallback?.message).toBe('AI decoder unavailable — switched to phonetic decoder.');
    });
  }
});

describe('Twilio contract (mocked HTTP)', () => {
  beforeEach(() => Object.assign(config, { twilioAccountSid: 'AC1', twilioAuthToken: 't', twilioFrom: '+15550001111' }));
  it('success → message sid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ sid: 'SM1', status: 'queued' }, 201)),
    );
    expect(await sendSms('+919876543210', 'help')).toEqual({ ok: true, sid: 'SM1' });
  });
  it.each([
    ['401', async () => json({ message: 'Authenticate' }, 401)],
    ['429', async () => json({ message: 'Too many' }, 429)],
    ['5xx', async () => json({}, 500)],
    [
      'timeout',
      async () => {
        throw timeoutError();
      },
    ],
    ['malformed', async () => json({ status: 'queued' }, 201)],
  ])('%s → not sent (the alert falls back to the WhatsApp link); never throws', async (_n, impl) => {
    vi.stubGlobal('fetch', vi.fn(impl));
    const r = await sendSms('+919876543210', 'help');
    expect(r.ok).toBe(false);
  });
});

describe('parity: local and cloud pipelines return the same schema and routes', () => {
  const keysOf = (o: object) => Object.keys(o).sort();
  it('understand(): phonetic vs hybrid (cloud LLM mocked to agree)', async () => {
    const a = freshSpeaker();
    const b = freshSpeaker();
    const args = { heardText: 'தண்ணி வேணும்', localMinutes: AFTERNOON, spokenLang: 'ta', replyLang: 'ta' };
    const local = await understand({ ...a, llm: null, repairer: null }, { profileId: a.profileId, ...args });
    const water = b.repo.listPhrases(b.profileId).find((p) => p.meaningEn === 'I want water')!;
    const llm: LlmDecoder = vi.fn(async () => [{ textEn: 'I want water', textReply: 'தண்ணி வேணும்', phraseId: water.id, confidence: 0.95 }]);
    const cloud = await understand({ ...b, llm, repairer: null }, { profileId: b.profileId, ...args });
    expect(llm).toHaveBeenCalled();
    expect(keysOf(cloud)).toEqual(keysOf(local));
    expect(keysOf(cloud.candidates[0])).toEqual(keysOf(local.candidates[0]));
    expect(cloud.route).toBe(local.route);
    expect(cloud.candidates[0].meaningEn).toBe(local.candidates[0].meaningEn);
  });
  it('transcribe(): Wispr (mocked) vs local Whisper → same result shape', async () => {
    engines.stt = 'local';
    const local = await transcribe(WAV, CTX);
    Object.assign(config, { wisprApiKey: 'w-key' });
    engines.stt = 'wispr';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ text: 'தண்ணி வேணும்' })),
    );
    const cloud = await transcribe(WAV, CTX);
    expect(keysOf(cloud)).toEqual(keysOf(local));
    expect(cloud.text).toBe(local.text);
  });
});

describe('TTS cache', () => {
  it('LRU: repeated phrases are served from memory, oldest entry evicted', async () => {
    const { LruCache } = await import('../src/tts/cache');
    const c = new LruCache<number>(2);
    c.set('a', 1);
    c.set('b', 2);
    expect(c.get('a')).toBe(1); // a is now most recent
    c.set('c', 3); // evicts b
    expect(c.get('b')).toBeUndefined();
    expect([c.get('a'), c.get('c'), c.size]).toEqual([1, 3, 2]);
    expect(new LruCache<number>(0).size).toBe(0);
  });
  it('speakText: the second request for the same phrase does not re-synthesise; fallbacks are not cached', async () => {
    const piper = (await import('../src/tts/piper')).synthesizePiper as unknown as ReturnType<typeof vi.fn>;
    ttsCache.clear();
    engines.tts = 'piper';
    piper.mockClear();
    expect((await speakText('I want water', 'en')).cached).toBeUndefined();
    expect((await speakText('I want water', 'en')).cached).toBe(true);
    expect(piper).toHaveBeenCalledTimes(1);
    Object.assign(config, { sarvamApiKey: 's-key' });
    engines.tts = 'sarvam';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({}, 500)),
    );
    await speakText('hello there', 'en');
    expect((await speakText('hello there', 'en')).fellBack).toBe(true); // not served from cache
  });
});
