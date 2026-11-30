import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateJson, geminiRequest, openaiRequest, parseGemini, parseOpenAi } from '../src/llm/client';
import { CANDIDATES_SCHEMA, parseCandidates } from '../src/decoder/llm';

const gemini = {
  provider: 'gemini' as const,
  apiKey: 'g-key',
  model: 'gemini-3.8-flash',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  timeoutMs: 200,
};
const openai = {
  provider: 'openai' as const,
  apiKey: 'o-key',
  model: 'gpt-6-luna',
  baseUrl: 'https://api.openai.com/v1',
  timeoutMs: 200,
  reasoningEffort: 'none',
};
const req = { name: 'vispr_candidates', system: 'SYS', user: '{"heard":"x"}', schema: CANDIDATES_SCHEMA, maxOutputTokens: 600 };

afterEach(() => vi.unstubAllGlobals());

describe('Gemini generateContent contract', () => {
  it('builds the documented request', () => {
    const { url, init } = geminiRequest(gemini, req);
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('g-key');
    const body = JSON.parse(init.body as string);
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'SYS' }] });
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: '{"heard":"x"}' }] }]);
    expect(body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      responseJsonSchema: CANDIDATES_SCHEMA,
      maxOutputTokens: 600,
    });
  });
  it('reads candidates[].content.parts[].text and rejects blocks / non-STOP finishes', () => {
    expect(parseGemini({ candidates: [{ content: { parts: [{ text: '{"a":' }, { text: '1}' }] }, finishReason: 'STOP' }] })).toEqual({
      text: '{"a":1}',
    });
    expect(parseGemini({ promptFeedback: { blockReason: 'SAFETY' } })).toHaveProperty('error');
    expect(parseGemini({ candidates: [{ content: { parts: [{ text: '{' }] }, finishReason: 'MAX_TOKENS' }] })).toHaveProperty('error');
  });
});

describe('OpenAI Responses contract', () => {
  it('builds the documented request with strict json_schema', () => {
    const { url, init } = openaiRequest(openai, req);
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer o-key');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({
      model: 'gpt-6-luna',
      instructions: 'SYS',
      input: '{"heard":"x"}',
      store: false,
      max_output_tokens: 600,
      reasoning: { effort: 'none' },
      text: { format: { type: 'json_schema', name: 'vispr_candidates', strict: true, schema: CANDIDATES_SCHEMA } },
    });
  });
  it('reads the output_text part and rejects refusals / incomplete responses', () => {
    const msg = (content: object[]) => ({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content }] });
    expect(parseOpenAi(msg([{ type: 'output_text', text: '{"a":1}' }]))).toEqual({ text: '{"a":1}' });
    expect(parseOpenAi(msg([{ type: 'refusal', refusal: 'no' }]))).toHaveProperty('error');
    expect(parseOpenAi({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } })).toHaveProperty('error');
  });
});

describe('generateJson', () => {
  it('returns parsed JSON on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }] })),
      ),
    );
    expect(await generateJson(req, gemini)).toEqual({ ok: true });
  });
  it('returns null on HTTP errors, bad JSON and timeouts — never throws', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })),
    );
    expect(await generateJson(req, openai)).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'not json' }] }] }),
          ),
      ),
    );
    expect(await generateJson(req, openai)).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_u: string, init: RequestInit) =>
          new Promise((_, reject) =>
            init.signal!.addEventListener('abort', () => reject(Object.assign(new Error('t'), { name: 'TimeoutError' }))),
          ),
      ),
    );
    expect(await generateJson(req, gemini)).toBeNull();
  });
  it('returns null with no provider configured', async () => {
    expect(await generateJson(req, null)).toBeNull();
  });
});

describe('LLM output validation', () => {
  const bank = new Set([1, 2, 3]);
  it('accepts valid output, clamps confidence, turns unknown phrase ids into free text', () => {
    const out = parseCandidates(
      {
        candidates: [
          { text_en: 'I want water', text_reply_lang: 'தண்ணி வேணும்', matches_phrase_id: 1, confidence: 1.4 },
          { text_en: 'Bring my glasses', text_reply_lang: 'கண்ணாடி', matches_phrase_id: 999, confidence: 0.5 },
        ],
      },
      bank,
    )!;
    expect(out[0]).toEqual({ textEn: 'I want water', textReply: 'தண்ணி வேணும்', phraseId: 1, confidence: 1 });
    expect(out[1].phraseId).toBeNull();
  });
  it('rejects malformed output', () => {
    expect(parseCandidates({ candidates: [] }, bank)).toBeNull();
    expect(parseCandidates({ candidates: [{ text_en: 'x' }] }, bank)).toBeNull();
    expect(parseCandidates('nope', bank)).toBeNull();
  });
  it('keeps at most 3', () => {
    const c = { text_en: 'a', text_reply_lang: 'a', matches_phrase_id: null, confidence: 0.5 };
    expect(parseCandidates({ candidates: [c, c, c, c, c] }, bank)).toHaveLength(3);
  });
});
