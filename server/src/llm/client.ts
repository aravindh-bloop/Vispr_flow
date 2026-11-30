/**
 * Provider-agnostic "give me JSON matching this schema" call.
 * Gemini:  POST {GEMINI_API_URL}/models/{model}:generateContent   (x-goog-api-key)
 *          systemInstruction + generationConfig.responseMimeType/responseJsonSchema;
 *          text at candidates[].content.parts[].text; blocks via promptFeedback.blockReason / finishReason.
 * OpenAI:  POST {OPENAI_API_URL}/responses                        (Bearer)
 *          instructions + input + text.format {type: json_schema, strict: true};
 *          text in the output "message" item's "output_text" part; refusals as "refusal" parts.
 * Never throws: any timeout, HTTP error, refusal, block or unparsable output → null (callers fall back).
 */
import { noteFallback, noteRecovered } from '../engines/status.js';
import { metrics } from '../metrics.js';
import { config, type LlmProvider } from '../config.js';
import { log } from '../log.js';

export type JsonSchema = Record<string, unknown>;
export type JsonRequest = { name: string; system: string; user: string; schema: JsonSchema; maxOutputTokens?: number };

type ProviderConfig = {
  provider: Exclude<LlmProvider, 'none'>;
  apiKey: string;
  model: string;
  baseUrl: string;
  timeoutMs: number;
  reasoningEffort?: string;
};

export function activeProvider(): ProviderConfig | null {
  if (config.llmProvider === 'gemini' && config.geminiApiKey) {
    return {
      provider: 'gemini',
      apiKey: config.geminiApiKey,
      model: config.geminiModel,
      baseUrl: config.geminiApiUrl,
      timeoutMs: config.llmTimeoutMs,
    };
  }
  if (config.llmProvider === 'openai' && config.openaiApiKey) {
    return {
      provider: 'openai',
      apiKey: config.openaiApiKey,
      model: config.openaiModel,
      baseUrl: config.openaiApiUrl,
      timeoutMs: config.llmTimeoutMs,
      reasoningEffort: config.openaiReasoningEffort,
    };
  }
  return null;
}

// ---------- request builders (exported for contract tests) ----------

export function geminiRequest(p: ProviderConfig, req: JsonRequest): { url: string; init: RequestInit } {
  return {
    url: `${p.baseUrl.replace(/\/$/, '')}/models/${encodeURIComponent(p.model)}:generateContent`,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': p.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: 'user', parts: [{ text: req.user }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: req.schema,
          ...(req.maxOutputTokens ? { maxOutputTokens: req.maxOutputTokens } : {}),
        },
      }),
    },
  };
}

export function openaiRequest(p: ProviderConfig, req: JsonRequest): { url: string; init: RequestInit } {
  return {
    url: `${p.baseUrl.replace(/\/$/, '')}/responses`,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.apiKey}` },
      body: JSON.stringify({
        model: p.model,
        instructions: req.system,
        input: req.user,
        text: { format: { type: 'json_schema', name: req.name, schema: req.schema, strict: true } },
        ...(p.reasoningEffort ? { reasoning: { effort: p.reasoningEffort } } : {}),
        ...(req.maxOutputTokens ? { max_output_tokens: req.maxOutputTokens } : {}),
        store: false, // speech of a patient: don't keep it on the provider side
      }),
    },
  };
}

// ---------- response parsers ----------

type GeminiResponse = {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
};

export function parseGemini(body: GeminiResponse): { text: string } | { error: string } {
  if (body.promptFeedback?.blockReason) return { error: `prompt blocked: ${body.promptFeedback.blockReason}` };
  const c = body.candidates?.[0];
  if (!c) return { error: 'no candidates' };
  if (c.finishReason && c.finishReason !== 'STOP') return { error: `finishReason ${c.finishReason}` };
  const text = (c.content?.parts ?? []).map((p) => p.text ?? '').join('');
  return text ? { text } : { error: 'empty text' };
}

type OpenAiResponse = {
  status?: string;
  incomplete_details?: { reason?: string } | null;
  error?: { message?: string } | null;
  output?: { type?: string; content?: { type?: string; text?: string; refusal?: string }[] }[];
};

export function parseOpenAi(body: OpenAiResponse): { text: string } | { error: string } {
  if (body.error?.message) return { error: body.error.message };
  if (body.status && body.status !== 'completed')
    return { error: `status ${body.status}${body.incomplete_details?.reason ? ` (${body.incomplete_details.reason})` : ''}` };
  const message = body.output?.find((o) => o.type === 'message');
  const refusal = message?.content?.find((c) => c.type === 'refusal');
  if (refusal) return { error: `refusal: ${refusal.refusal ?? ''}` };
  const text =
    message?.content
      ?.filter((c) => c.type === 'output_text')
      .map((c) => c.text ?? '')
      .join('') ?? '';
  return text ? { text } : { error: 'no output_text' };
}

/** The AI decoder failed on a request: the phonetic decoder answers (logged, counted, shown in the banner). */
function decoderFellBack(reason: string, code: string): void {
  metrics.fallbacks.inc({ stage: 'decoder', from: 'hybrid', to: 'phonetic', reason: code });
  noteFallback('decoder', 'hybrid', 'phonetic', reason);
}

/** JSON from the active provider, or null. Logs provider, model, latency and any failure reason. */
export async function generateJson(req: JsonRequest, provider: ProviderConfig | null = activeProvider()): Promise<unknown | null> {
  if (!provider) return null;
  const started = Date.now();
  const { url, init } = provider.provider === 'gemini' ? geminiRequest(provider, req) : openaiRequest(provider, req);
  const meta = { provider: provider.provider, model: provider.model, task: req.name };
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(provider.timeoutMs) });
    const body = (await res.json().catch(() => ({}))) as GeminiResponse & OpenAiResponse;
    if (!res.ok) {
      const detail = (body as { error?: { message?: string } }).error?.message ?? `HTTP ${res.status}`;
      log.warn('llm_failed', { ...meta, ms: Date.now() - started, status: res.status, reason: detail });
      decoderFellBack(
        `HTTP ${res.status}: ${detail}`,
        res.status === 401 || res.status === 403
          ? 'auth'
          : res.status === 429
            ? 'rate_limited'
            : res.status >= 500
              ? 'upstream'
              : 'bad_request',
      );
      return null;
    }
    const parsed = provider.provider === 'gemini' ? parseGemini(body) : parseOpenAi(body);
    if ('error' in parsed) {
      log.warn('llm_failed', { ...meta, ms: Date.now() - started, reason: parsed.error });
      decoderFellBack(parsed.error, 'malformed');
      return null;
    }
    const json = JSON.parse(parsed.text) as unknown;
    log.info('llm', { ...meta, ms: Date.now() - started });
    noteRecovered('decoder');
    return json;
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    const reason = timedOut
      ? `timeout after ${provider.timeoutMs} ms`
      : err instanceof SyntaxError
        ? `malformed JSON: ${err.message}`
        : String(err);
    log.warn('llm_failed', { ...meta, ms: Date.now() - started, reason });
    decoderFellBack(reason, timedOut ? 'timeout' : err instanceof SyntaxError ? 'malformed' : 'network');
    return null;
  }
}
