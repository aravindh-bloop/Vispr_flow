import { describe, expect, it, vi } from 'vitest';
import { api } from '../api';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('api client', () => {
  it('turns a JSON error into an Error with the server detail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ ok: false, error: 'bad_request', detail: 'text: required' }, 400)),
    );
    await expect(api.health()).rejects.toThrow('text: required');
  });

  it('asks for the admin token once when the server requires it, then retries with it', async () => {
    const calls: Headers[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const h = new Headers(init?.headers);
        calls.push(h);
        return h.get('x-admin-token') === 'right-token-123' ? json({ ok: true }) : json({ ok: false, error: 'admin_token_required' }, 401);
      }),
    );
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('right-token-123');
    expect(await api.deleteProfile(5)).toEqual({ ok: true });
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(calls.map((h) => h.get('x-admin-token'))).toEqual([null, 'right-token-123']);
    // Remembered for the session: no second prompt.
    await api.deleteProfile(6);
    expect(prompt).toHaveBeenCalledTimes(1);
    prompt.mockRestore();
  });

  it('a 401 for another reason does not prompt', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ ok: false, error: 'unauthorised' }, 401)),
    );
    const prompt = vi.spyOn(window, 'prompt');
    await expect(api.profiles()).rejects.toThrow();
    expect(prompt).not.toHaveBeenCalled();
    prompt.mockRestore();
  });

  it('transcribe() sends the audio, language, detection flag and recording length as form fields', async () => {
    let form: FormData | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        form = init?.body as FormData;
        return json({ ok: true, text: 'x', engine: 'local-whisper', ms: 1, fellBack: false });
      }),
    );
    await api.transcribe({ audio: new Blob(['RIFF']), profileId: 3, sessionId: 's1', lang: ['ta', 'en'], detect: true, recordMs: 1234.6 });
    expect(form?.get('lang')).toBe('ta,en');
    expect(form?.get('detect')).toBe('1');
    expect(form?.get('recordMs')).toBe('1235');
    expect(form?.get('profileId')).toBe('3');
    expect(form?.get('audio')).toBeInstanceOf(Blob);
  });
});
