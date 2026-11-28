import { config } from '../config.js';
import { SttError, type SttContext, type SttResult } from './types.js';

const TIMEOUT_MS = 12_000;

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

export async function transcribeWispr(wavBytes: Uint8Array, ctx: SttContext): Promise<SttResult> {
  if (!config.wisprApiKey) throw new SttError('WISPR_API_KEY not set', 'wispr-flow', 'unavailable');
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(config.wisprApiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.wisprApiKey}` },
      body: JSON.stringify(buildWisprBody(wavBytes, ctx)),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new SttError(timedOut ? `wispr timed out after ${TIMEOUT_MS} ms` : `wispr network error: ${String(err)}`, 'wispr-flow', timedOut ? 'timeout' : 'upstream');
  }
  const body = (await res.json().catch(() => ({}))) as WisprResponse;
  if (res.status === 401 || res.status === 403) throw new SttError('wispr rejected the API key', 'wispr-flow', 'auth');
  if (!res.ok) throw new SttError(`wispr HTTP ${res.status}: ${body.detail ?? 'unknown error'}`, 'wispr-flow', 'upstream');
  return { text: (body.text ?? '').trim(), engine: 'wispr-flow', ms: Date.now() - started };
}
