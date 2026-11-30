/**
 * Startup engine check. Before the server takes traffic, each stage is resolved independently:
 *
 *   STT      WISPR_API_KEY                     → wispr-flow     else local-whisper
 *   Decoder  LLM_PROVIDER + its key            → hybrid         else phonetic
 *   TTS      SARVAM_API_KEY                    → sarvam         else piper (browser voice if Piper is missing)
 *   Alerts   TWILIO_* (auth + sender)          → sms            else whatsapp-link
 *
 * Placeholders from .env.example count as not set (config.isPlaceholder). When a key is present, one cheap
 * authenticated request checks it (3 s each, all in parallel, 5 s budget in total). A rejected or unreachable
 * key means the local engine for that stage — startup never fails because of a key.
 */
import { config, engines, llmModel, piperAvailable } from '../config.js';
import { twilioConfigured } from '../emergency.js';
import { log } from '../log.js';
import { setStages, type StageStatus } from './status.js';
import type { Stage } from './types.js';

export type Keys = {
  wispr?: { key: string; url: string };
  llm?: { provider: 'gemini' | 'openai'; key: string; url: string; model: string };
  llmProviderWithoutKey?: string;
  sarvam?: { key: string; url: string };
  twilio?: { sid: string; user: string; pass: string; url: string };
  piper: boolean;
};

export function keysFromConfig(): Keys {
  const llmKey = config.llmProvider === 'gemini' ? config.geminiApiKey : config.llmProvider === 'openai' ? config.openaiApiKey : undefined;
  return {
    wispr: config.wisprApiKey ? { key: config.wisprApiKey, url: config.wisprApiUrl } : undefined,
    llm:
      config.llmProvider !== 'none' && llmKey
        ? {
            provider: config.llmProvider,
            key: llmKey,
            url: config.llmProvider === 'gemini' ? config.geminiApiUrl : config.openaiApiUrl,
            model: llmModel() ?? '',
          }
        : undefined,
    llmProviderWithoutKey: config.llmProvider !== 'none' && !llmKey ? config.llmProvider : undefined,
    sarvam: config.sarvamApiKey ? { key: config.sarvamApiKey, url: config.sarvamTtsUrl } : undefined,
    twilio:
      twilioConfigured() && config.twilioAccountSid
        ? {
            sid: config.twilioAccountSid,
            user: config.twilioApiKey ?? config.twilioAccountSid,
            pass: config.twilioApiSecret ?? config.twilioAuthToken ?? '',
            url: config.twilioApiUrl,
          }
        : undefined,
    piper: piperAvailable(),
  };
}

/** A 44-byte, 16 kHz mono PCM16 WAV with zero samples. */
const EMPTY_WAV_BASE64 = 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=';

export type PingResult = { ok: true } | { ok: false; reason: string };
type Fetch = typeof fetch;

/** Rejected credentials → not usable. Any other answer means the key was accepted by the auth layer. */
async function probe(
  fetchImpl: Fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  okWhen: (status: number) => boolean,
): Promise<PingResult> {
  try {
    const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    await res.body?.cancel().catch(() => undefined);
    if (res.status === 401 || res.status === 403) return { ok: false, reason: `key rejected (HTTP ${res.status})` };
    if (!okWhen(res.status)) return { ok: false, reason: `unexpected HTTP ${res.status}` };
    return { ok: true };
  } catch (err) {
    const name = (err as { name?: string })?.name;
    return {
      ok: false,
      reason:
        name === 'TimeoutError' || name === 'AbortError'
          ? `no answer within ${timeoutMs} ms`
          : `unreachable (${(err as Error)?.message ?? err})`,
    };
  }
}

/**
 * One cheap authenticated request per configured cloud engine:
 *  - Gemini / OpenAI: GET the configured model (documented, free; also catches a wrong model name).
 *  - Twilio: GET the account resource (documented, free).
 *  - Wispr Flow: no documented free endpoint. It validates the body before the key (an empty body gets
 *    400 "Incorrect request structure" whatever the key), so the probe is a well-formed request whose audio is a
 *    WAV header with no samples: a bad key gets 401, nothing is transcribed.
 *  - Sarvam: checks the key first, so an empty POST is enough (bad key → 403; good key → 400/422 validation).
 * Only 401/403 means "bad key"; 404 or 5xx mean "not usable"; a validation error means the key passed auth.
 */
export async function pingAll(keys: Keys, fetchImpl: Fetch = fetch, timeoutMs = 3000): Promise<Partial<Record<Stage, PingResult>>> {
  const jobs: [Stage, Promise<PingResult>][] = [];
  const auth = (s: number) => s < 500 && s !== 404;
  if (keys.wispr) {
    const body = JSON.stringify({ audio: EMPTY_WAV_BASE64, language: ['en'] });
    jobs.push([
      'stt',
      probe(
        fetchImpl,
        keys.wispr.url,
        { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keys.wispr.key}` }, body },
        timeoutMs,
        auth,
      ),
    ]);
  }
  if (keys.llm) {
    const l = keys.llm;
    const base = l.url.replace(/\/$/, '');
    const req =
      l.provider === 'gemini'
        ? probe(
            fetchImpl,
            `${base}/models/${encodeURIComponent(l.model)}`,
            { headers: { 'x-goog-api-key': l.key } },
            timeoutMs,
            (s) => s === 200,
          )
        : probe(
            fetchImpl,
            `${base}/models/${encodeURIComponent(l.model)}`,
            { headers: { Authorization: `Bearer ${l.key}` } },
            timeoutMs,
            (s) => s === 200,
          );
    // Gemini answers 400 API_KEY_INVALID for a bad key.
    jobs.push(['decoder', req.then((r) => (!r.ok && /HTTP 400/.test(r.reason) ? { ok: false, reason: 'key rejected (HTTP 400)' } : r))]);
  }
  if (keys.sarvam) {
    jobs.push([
      'tts',
      probe(
        fetchImpl,
        keys.sarvam.url,
        { method: 'POST', headers: { 'Content-Type': 'application/json', 'api-subscription-key': keys.sarvam.key }, body: '{}' },
        timeoutMs,
        auth,
      ),
    ]);
  }
  if (keys.twilio) {
    const t = keys.twilio;
    jobs.push([
      'alerts',
      probe(
        fetchImpl,
        `${t.url.replace(/\/$/, '')}/Accounts/${encodeURIComponent(t.sid)}.json`,
        { headers: { Authorization: `Basic ${Buffer.from(`${t.user}:${t.pass}`).toString('base64')}` } },
        timeoutMs,
        (s) => s === 200,
      ),
    ]);
  }
  const out: Partial<Record<Stage, PingResult>> = {};
  await Promise.all(jobs.map(async ([stage, p]) => (out[stage] = await p)));
  return out;
}

/** Pure: keys + ping results → the engine and reason for each stage. */
export function plan(keys: Keys, pings: Partial<Record<Stage, PingResult>> = {}): Record<Stage, StageStatus> {
  const failed = (s: Stage) => {
    const p = pings[s];
    return p && !p.ok ? p.reason : null;
  };

  const sttFail = failed('stt');
  const stt: StageStatus = !keys.wispr
    ? { engine: 'local-whisper', cloud: false, reason: 'WISPR_API_KEY not found → using local Whisper' }
    : sttFail
      ? { engine: 'local-whisper', cloud: false, reason: `WISPR_API_KEY ${sttFail} → using local Whisper` }
      : { engine: 'wispr-flow', cloud: true, reason: 'WISPR_API_KEY found → using Wispr Flow (local Whisper if a request fails)' };

  const llmName = keys.llm ? `${keys.llm.provider === 'gemini' ? 'GEMINI' : 'OPENAI'}_API_KEY` : '';
  const decFail = failed('decoder');
  const decoder: StageStatus = !keys.llm
    ? {
        engine: 'phonetic',
        cloud: false,
        reason: keys.llmProviderWithoutKey
          ? `LLM_PROVIDER=${keys.llmProviderWithoutKey} but its key is not found → phonetic decoder`
          : 'LLM key not found → phonetic decoder',
      }
    : decFail
      ? { engine: 'phonetic', cloud: false, reason: `${llmName} ${decFail} → phonetic decoder` }
      : { engine: 'hybrid', cloud: true, reason: `${llmName} found → AI decoder (${keys.llm.model}) checked by the phonetic decoder` };

  const local = keys.piper ? 'piper' : 'browser';
  const localName = keys.piper ? 'Piper voices' : 'browser voices (Piper not installed)';
  const ttsFail = failed('tts');
  const tts: StageStatus = !keys.sarvam
    ? { engine: local, cloud: false, reason: `SARVAM_API_KEY not found → ${localName}` }
    : ttsFail
      ? { engine: local, cloud: false, reason: `SARVAM_API_KEY ${ttsFail} → ${localName}` }
      : { engine: 'sarvam', cloud: true, reason: `SARVAM_API_KEY found → Sarvam voice (${localName} if a request fails)` };

  const smsFail = failed('alerts');
  const alerts: StageStatus = !keys.twilio
    ? { engine: 'whatsapp-link', cloud: false, reason: 'TWILIO_* not set → alerts open a WhatsApp message' }
    : smsFail
      ? { engine: 'whatsapp-link', cloud: false, reason: `Twilio credentials ${smsFail} → alerts open a WhatsApp message` }
      : { engine: 'sms', cloud: true, reason: 'Twilio credentials found → SMS alerts (WhatsApp link if sending fails)' };

  return { stt, decoder, tts, alerts };
}

/** "Engine check: WISPR_API_KEY not found → using local Whisper. … Vispr Flow is fully functional on its local engine." */
export function summary(stages: Record<Stage, StageStatus>): string {
  const parts = Object.values(stages).map((s) => s.reason);
  const allLocal = Object.values(stages).every((s) => !s.cloud);
  return `Engine check: ${parts.join('. ')}. ${allLocal ? 'Vispr Flow is fully functional on its local engine.' : 'Each cloud stage falls back to its local engine if a request fails.'}`;
}

/**
 * Resolves every stage, records it (status.ts), and applies it to the `engines` switch the routes read.
 * Never throws; never takes longer than `budgetMs`.
 */
export async function resolveEngines(opts: { keys?: Keys; ping?: boolean; fetchImpl?: Fetch; timeoutMs?: number; budgetMs?: number } = {}) {
  const keys = opts.keys ?? keysFromConfig();
  const ping = opts.ping ?? config.enginePing;
  const budget = opts.budgetMs ?? 5000;
  const started = Date.now();
  let pings: Partial<Record<Stage, PingResult>> = {};
  if (ping && (keys.wispr || keys.llm || keys.sarvam || keys.twilio)) {
    const timeout = new Promise<Partial<Record<Stage, PingResult>>>((resolve) => setTimeout(() => resolve({}), budget).unref());
    pings = await Promise.race([pingAll(keys, opts.fetchImpl, opts.timeoutMs ?? 3000).catch(() => ({})), timeout]);
  }
  const stages = plan(keys, pings);
  setStages(stages);
  engines.stt = stages.stt.engine === 'wispr-flow' ? 'wispr' : 'local';
  engines.decoder = stages.decoder.engine === 'hybrid' ? 'hybrid' : 'phonetic';
  engines.tts = stages.tts.engine === 'sarvam' ? 'sarvam' : stages.tts.engine === 'piper' ? 'piper' : 'browser';
  log.info('engine_check', {
    summary: summary(stages),
    ms: Date.now() - started,
    pinged: Object.keys(pings),
    stages: Object.fromEntries(Object.entries(stages).map(([k, v]) => [k, v.engine])),
  });
  return stages;
}
