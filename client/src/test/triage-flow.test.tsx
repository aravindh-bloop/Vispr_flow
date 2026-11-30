/**
 * Integration: the pain check-in → the speaker decides "Yes, emergency" → the Emergency screen shows and speaks the
 * summary → CANCEL logs a false alarm. Server, recorder and voice are mocked.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Profile } from '../api';
import type { RecordingResult } from '../audio/recorder';

const spoken = vi.hoisted(() => [] as string[]);
const posted = vi.hoisted(() => [] as { url: string; body: Record<string, unknown> }[]);
vi.mock('../audio/tts', async (orig) => ({
  ...(await orig<typeof import('../audio/tts')>()),
  speak: vi.fn(async (text: string) => void spoken.push(text)),
  stopSpeaking: vi.fn(),
  setServerTts: vi.fn(),
}));
vi.mock('../offline', async (orig) => ({
  ...(await orig<typeof import('../offline')>()),
  flushQueue: vi.fn(async () => 0),
  sendOrQueue: vi.fn(async (url: string, body: Record<string, unknown>) => {
    posted.push({ url, body });
    return { sent: true, data: { ok: true, status: 'simulated', message: 'msg', whatsappUrl: 'https://wa.me/1' } };
  }),
}));
vi.mock('../alert', async (orig) => ({ ...(await orig<typeof import('../alert')>()), getLocation: vi.fn(async () => null) }));
vi.mock('../audio/recorder', async (orig) => ({
  ...(await orig<typeof import('../audio/recorder')>()),
  useRecorder: () => {
    const ref = useRef<{ cb?: (r: RecordingResult) => void } | null>(null);
    ref.current ??= {};
    return {
      state: 'idle' as const,
      level: 0,
      silenceMs: 0,
      noisy: false,
      error: null,
      start: async () => undefined,
      stop: () => undefined,
      cancel: () => undefined,
      onResult: () => undefined,
    };
  },
}));

const profile = {
  id: 7,
  name: 'Ravi',
  family: [{ name: 'Lakshmi', relation: 'wife' }],
  languages: ['en'],
  replyLang: 'en',
  routine: [],
  caregiverName: 'Lakshmi',
  caregiverPhone: null,
} as unknown as Profile;

beforeEach(() => {
  spoken.length = 0;
  posted.length = 0;
  localStorage.setItem('vf.profileId', '7');
  localStorage.setItem('vf.uiMode', 'en');
  window.history.replaceState(null, '', '/triage');
  const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('/api/health'))
        return json({ ok: true, version: 't', engines: { stt: 'local', decoder: 'phonetic', tts: 'piper' }, localStt: 'ready' });
      if (url.startsWith('/api/profile')) return json({ ok: true, profile });
      if (url.startsWith('/api/phrases')) return json({ ok: true, phrases: [] });
      // Keyless server: the template text comes back unchanged.
      if (url.startsWith('/api/triage/polish'))
        return json({ ok: true, text: (JSON.parse(String(init?.body)) as { text: string }).text, polished: false });
      return json({ ok: true });
    }),
  );
});

describe('pain check-in → emergency', () => {
  it('asks, the speaker answers, decides, and the caregiver summary is built from the answers only', async () => {
    const { default: App } = await import('../App');
    render(<App />);
    expect(await screen.findByText(/Not a medical assessment/i)).toBeTruthy();
    expect(spoken.at(-1)).toMatch(/where/i);

    fireEvent.click(await screen.findByRole('button', { name: /Head/ }));
    fireEvent.click(await screen.findByRole('button', { name: '9 out of 10' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' })); // getting worse
    fireEvent.click(await screen.findByRole('button', { name: 'No' })); // no red-flag symptoms
    const yes = await screen.findByRole('button', { name: /Yes, it's an emergency/ });
    expect(screen.getByText(/answers sound serious/i)).toBeTruthy(); // 9/10 pre-highlights Yes; the speaker still decides
    expect(screen.getByRole('button', { name: /No, I'm okay/ })).toBeTruthy();

    await act(async () => {
      fireEvent.click(yes);
    });
    // Emergency screen: the summary (head, 9 out of 10) is shown and spoken; the pain was logged.
    await waitFor(() => expect(screen.getByRole('button', { name: /CANCEL/ })).toBeTruthy());
    const summary = spoken.find((x) => /head/i.test(x) && /9/.test(x));
    expect(summary).toBeTruthy();
    expect(posted.find((p) => p.url === '/api/care/log')?.body).toMatchObject({ kind: 'pain', area: 'head', level: 9 });

    // CANCEL within the countdown: logged as a false alarm.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /CANCEL/ }));
    });
    await waitFor(() => expect(posted.some((p) => p.url === '/api/alert' && p.body.cancelled === true)).toBe(true));
  });

  it('"No, I\'m okay" goes back without an alert', async () => {
    const { default: App } = await import('../App');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Head/ }));
    fireEvent.click(await screen.findByRole('button', { name: '3 out of 10' }));
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: /No, I'm okay/ }));
    });
    expect(posted.some((p) => p.url === '/api/alert')).toBe(false);
    expect(spoken.at(-1)).toMatch(/noted|okay/i);
  });
});
