import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  process.env.SARVAM_API_KEY = 's-key';
  process.env.SARVAM_SPEAKER = 'kavitha';
});
afterEach(() => vi.unstubAllGlobals());

describe('Sarvam TTS contract', () => {
  it('builds the documented request', async () => {
    const { sarvamRequest } = await import('../src/tts/sarvam');
    const { url, init } = sarvamRequest('தண்ணி வேணும்', 'ta');
    expect(url).toBe('https://api.sarvam.ai/text-to-speech');
    expect((init.headers as Record<string, string>)['api-subscription-key']).toBe('s-key');
    expect(JSON.parse(init.body)).toEqual({
      text: 'தண்ணி வேணும்',
      language_code: 'ta-IN',
      model: 'bulbul:v3',
      pace: 0.9,
      speaker: 'kavitha',
    });
  });
  it('decodes audios[] base64 into WAV bytes, and errors are TtsError', async () => {
    const { synthesize, TtsError } = await import('../src/tts/sarvam');
    const wav = Buffer.from('RIFF....WAVE');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ request_id: 'r', audios: [wav.toString('base64')] }))),
    );
    expect((await synthesize('hello', 'en')).toString()).toBe('RIFF....WAVE');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: { message: 'Invalid speaker', code: 'x' } }), { status: 400 })),
    );
    await expect(synthesize('hello', 'en')).rejects.toBeInstanceOf(TtsError);
    await expect(synthesize('x'.repeat(2501), 'en')).rejects.toBeInstanceOf(TtsError);
  });
});
