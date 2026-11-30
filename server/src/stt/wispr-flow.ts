import { config } from '../config.js';
import { SttError, type SttContext, type SttResult } from './types.js';

type WisprResponse = { text?: string; detected_language?: string; total_time?: number; detail?: string };

/** Request body per https://api-docs.wisprflow.ai/request_schema */
export function buildWisprBody(wavBytes: Uint8Array, ctx: SttContext) {
  return {
    audio: Buffer.from(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength).toString('base64'),
    language: ctx.languages.length ? ctx.languages : ['en'],
    context: {
      app: { name: 'Vispr Flow', type: 'other' },
      dictionary_context: ctx.dictionary,
      ...(ctx.speakerName ? { user_first_name: ctx.speakerName } : {}),
      ...(ctx.sessionId
        ? {
            conversation: {
              id: ctx.sessionId,
              participants: [ctx.speakerName, ctx.listenerName].filter(Boolean),
              messages: ctx.messages.slice(-6),
            },
          }
        : {}),
    },
  };
}

/** One HTTP attempt. Throws SttError with a code the fallback can report. */
async function attempt(body: string): Promise<{ text: string }> {
  let res: Response;
  try {
    res = await fetch(config.wisprApiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.wisprApiKey}` },
      body,
      signal: AbortSignal.timeout(config.wisprTimeoutMs),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw timedOut
      ? new SttError(`Wispr Flow did not answer within ${config.wisprTimeoutMs} ms`, 'wispr-flow', 'timeout')
      : new SttError(`Wispr Flow unreachable: ${err instanceof Error ? err.message : String(err)}`, 'wispr-flow', 'network');
  }
  const raw = await res.text().catch(() => '');
  let json: WisprResponse | null = null;
  try {
    json = raw ? (JSON.parse(raw) as WisprResponse) : null;
  } catch {
    json = null;
  }
  if (res.status === 401 || res.status === 403)
    throw new SttError(`Wispr Flow rejected the API key (HTTP ${res.status})`, 'wispr-flow', 'auth');
  if (res.status === 429) throw new SttError('Wispr Flow rate limit reached (HTTP 429)', 'wispr-flow', 'rate_limited');
  if (!res.ok)
    throw new SttError(
      `Wispr Flow error (HTTP ${res.status})${json?.detail ? `: ${json.detail}` : ''}`,
      'wispr-flow',
      res.status >= 500 ? 'upstream' : 'bad_audio',
    );
  if (!json || typeof json.text !== 'string')
    throw new SttError('Wispr Flow returned an unexpected response (no "text")', 'wispr-flow', 'malformed');
  return { text: json.text };
}

/**
 * Transcribes with Wispr Flow (https://api-docs.wisprflow.ai/rest_api_transcribe): Bearer auth, base64 16 kHz WAV,
 * the speaker's languages, dictionary_context and the conversation so far. 12 s timeout (WISPR_TIMEOUT_MS).
 * Retries once on a 5xx or network error; never on a 4xx (auth, rate limit, bad request) or a timeout.
 */
export async function transcribeWispr(wavBytes: Uint8Array, ctx: SttContext): Promise<SttResult> {
  if (!config.wisprApiKey) throw new SttError('WISPR_API_KEY not set', 'wispr-flow', 'unavailable');
  const started = Date.now();
  const body = JSON.stringify(buildWisprBody(wavBytes, ctx));
  let r: { text: string };
  try {
    r = await attempt(body);
  } catch (err) {
    if (!(err instanceof SttError) || (err.code !== 'upstream' && err.code !== 'network')) throw err;
    r = await attempt(body);
  }
  return { text: r.text.trim(), engine: 'wispr-flow', ms: Date.now() - started };
}
