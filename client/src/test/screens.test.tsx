/**
 * Every screen renders through the real app (routing, provider, header, banner) against a mocked server:
 * the right title shows, no screen crashes, and nothing is spoken just by opening a screen.
 */
import { render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecordingResult } from '../audio/recorder';

const spoken = vi.hoisted(() => [] as string[]);
vi.mock('../audio/tts', async (orig) => ({
  ...(await orig<typeof import('../audio/tts')>()),
  speak: vi.fn(async (text: string) => void spoken.push(text)),
  stopSpeaking: vi.fn(),
  setServerTts: vi.fn(),
  loadVoices: vi.fn(async () => undefined),
  voicesAvailable: vi.fn(() => ({ ta: true, hi: true, en: true })),
}));
vi.mock('../offline', async (orig) => ({
  ...(await orig<typeof import('../offline')>()),
  flushQueue: vi.fn(async () => 0),
  sendOrQueue: vi.fn(async () => ({ sent: true, data: { ok: true } })),
}));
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
  languages: ['ta', 'en'],
  replyLang: 'ta',
  region: null,
  routine: [{ type: 'medicine', time: '08:00', name: 'BP tablet' }],
  caregiverName: 'Lakshmi',
  caregiverPhone: '9876543210',
  createdAt: '2026-11-30 10:00:00',
};
const phrases = [
  {
    id: 1,
    meaningEn: 'I want water',
    texts: { en: 'I want water', ta: 'தண்ணி வேணும்' },
    icon: '💧',
    category: 'needs',
    isEmergency: false,
    useCount: 4,
    learnedVariants: 2,
  },
  {
    id: 2,
    meaningEn: 'I need help',
    texts: { en: 'I need help', ta: 'உதவி வேணும்' },
    icon: '🆘',
    category: 'emergency',
    isEmergency: true,
    useCount: 0,
    learnedVariants: 0,
  },
];
const day = { date: '2026-11-30', attempts: 10, firstGuess: 7, clarity: 0.7 };
const responses: Record<string, unknown> = {
  '/api/health': {
    ok: true,
    version: 't',
    engines: { stt: 'local', decoder: 'phonetic', tts: 'piper' },
    localStt: 'ready',
    models: { stt: 'whisper-small', decoder: 'phonetic', tts: 'piper' },
    alerts: 'whatsapp-link',
  },
  '/api/profiles': { ok: true, profiles: [profile, { ...profile, id: 8, name: 'Murugan' }] },
  '/api/profile': { ok: true, profile },
  '/api/phrases': { ok: true, phrases },
  '/api/progress': {
    ok: true,
    today: day,
    days: [day],
    learningCurve: [{ n: 20, at: '2026-11-30', accuracy: 0.7 }],
    totalAttempts: 10,
    phrasesLearned: 3,
    needsPractice: [],
  },
  '/api/care': {
    ok: true,
    date: '2026-11-30',
    routine: [{ key: 'medicine-08:00', type: 'medicine', name: 'BP tablet', time: '08:00', status: null, at: null }],
    adherence: [{ date: '2026-11-30', taken: 0, due: 1 }],
    pain: [],
  },
};

beforeEach(() => {
  spoken.length = 0;
  localStorage.setItem('vf.profileId', '7');
  localStorage.setItem('vf.uiMode', 'en');
  localStorage.setItem('vf.welcomed', '1');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input).split('?')[0];
      const body = responses[path] ?? { ok: true };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
  );
});

const SCREENS: [string, RegExp][] = [
  ['/tiles', /Quick phrases/],
  ['/conversation', /Call/],
  ['/progress', /Progress/],
  ['/settings', /Settings/],
  ['/phrases', /Phrases/],
  ['/pain', /hurt/i],
  ['/train', /Train my voice/],
  ['/setup', /Set up|Welcome|Edit/],
];

describe('every screen renders', () => {
  it.each(SCREENS)('%s', async (path, title) => {
    window.history.replaceState(null, '', path);
    const { default: App } = await import('../App');
    render(<App />);
    expect((await screen.findAllByText(title)).length).toBeGreaterThan(0);
    expect(spoken).toEqual([]); // opening a screen never speaks by itself
  });

  it('settings lists the other speaker and the voice status', async () => {
    window.history.replaceState(null, '', '/settings');
    const { default: App } = await import('../App');
    render(<App />);
    expect(await screen.findByText(/Switch to Murugan/)).toBeTruthy();
    expect((await screen.findAllByText(/built-in voice ✓/)).length).toBe(3);
  });
});
