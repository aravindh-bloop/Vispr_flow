/**
 * App-level tests with a mocked server and recorder: the Speak screen renders, error states are shown but never
 * spoken, quick phrases render, the language toggle switches labels, and the engine banner explains itself.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Health, Phrase, Profile, UnderstandResponse } from '../api';
import type { RecordingResult } from '../audio/recorder';
import { describeEngines } from '../components/EngineBanner';

const spoken = vi.hoisted(() => [] as { text: string; lang: string }[]);
vi.mock('../audio/tts', async (orig) => ({
  ...(await orig<typeof import('../audio/tts')>()),
  speak: vi.fn(async (text: string, lang: string) => void spoken.push({ text, lang })),
  stopSpeaking: vi.fn(),
  setServerTts: vi.fn(),
}));

// The offline queue uses IndexedDB (not in jsdom): send straight away instead.
vi.mock('../offline', async (orig) => ({
  ...(await orig<typeof import('../offline')>()),
  flushQueue: vi.fn(async () => 0),
  sendOrQueue: vi.fn(async (url: string, body: unknown) => fetch(url, { method: 'POST', body: JSON.stringify(body) })),
}));

/** A recorder whose start() immediately "hears" one utterance. */
vi.mock('../audio/recorder', async (orig) => ({
  ...(await orig<typeof import('../audio/recorder')>()),
  useRecorder: () => {
    const ref = useRef<{ cb?: (r: RecordingResult) => void } | null>(null);
    ref.current ??= {};
    const box = ref.current;
    return {
      state: 'idle' as const,
      level: 0,
      silenceMs: 0,
      noisy: false,
      error: null,
      start: async () => box.cb?.({ wav: new Blob(['RIFF']), durationMs: 1500, speechDetected: true, stopReason: 'silence' }),
      stop: () => undefined,
      cancel: () => undefined,
      onResult: (cb: (r: RecordingResult) => void) => {
        box.cb = cb;
      },
    };
  },
}));

const profile: Profile = {
  id: 7,
  name: 'Test Speaker',
  family: [],
  languages: ['en', 'ta'],
  replyLang: 'en',
  region: null,
  routine: [],
  caregiverName: null,
  caregiverPhone: null,
  createdAt: '2026-11-30',
} as unknown as Profile;
const phrases = [
  {
    id: 1,
    meaningEn: 'I want water',
    texts: { en: 'I want water', ta: 'தண்ணி வேணும்' },
    icon: '💧',
    category: 'needs',
    isEmergency: false,
    useCount: 0,
    learnedVariants: 0,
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
] as unknown as Phrase[];
const health: Health = {
  ok: true,
  version: 'test',
  engines: { stt: 'local', decoder: 'phonetic', tts: 'piper' },
  localStt: 'ready',
  stages: {
    stt: { engine: 'local-whisper', cloud: false, reason: 'WISPR_API_KEY not found → using local Whisper' },
    decoder: { engine: 'phonetic', cloud: false, reason: 'LLM key not found → phonetic decoder' },
    tts: { engine: 'piper', cloud: false, reason: 'SARVAM_API_KEY not found → Piper voices' },
    alerts: { engine: 'whatsapp-link', cloud: false, reason: 'TWILIO_* not set → alerts open a WhatsApp message' },
  },
};
const retry: UnderstandResponse = {
  ok: true,
  utteranceId: 1,
  heardText: 'blorf',
  sttEngine: 'local-whisper',
  decoderEngine: 'phonetic',
  candidates: [],
  route: 'retry',
  emergency: false,
  bandit: null,
  previous: null,
  heardPhonetic: 'blorf',
};

function server(understand: UnderstandResponse) {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('/api/health')) return json(health);
      if (url.startsWith('/api/profile')) return json({ ok: true, profile });
      if (url.startsWith('/api/phrases')) return json({ ok: true, phrases });
      if (url.startsWith('/api/transcribe'))
        return json({ ok: true, text: 'blorf', rawText: 'blorf', engine: 'local-whisper', ms: 5, fellBack: false, detected: null });
      if (url.startsWith('/api/understand')) return json(understand);
      return json({ ok: true });
    }),
  );
}

async function renderApp() {
  const { default: App } = await import('../App');
  render(<App />);
  return screen.findByRole('button', { name: /Tap and speak/i });
}

beforeEach(() => {
  spoken.length = 0;
  localStorage.setItem('vf.profileId', '7');
  localStorage.setItem('vf.uiMode', 'en');
  window.history.replaceState(null, '', '/');
});

describe('Speak screen', () => {
  it('renders the big mic, quick phrases, call and SOS for a speaker', async () => {
    server(retry);
    expect(await renderApp()).toBeTruthy();
    expect(screen.getByText('Test Speaker')).toBeTruthy();
    const more = screen.getByRole('navigation', { name: 'More' });
    expect(more.textContent).toMatch(/Quick phrases/);
    expect(more.textContent).toMatch(/Call/);
    expect(more.textContent).toMatch(/SOS/);
  });

  it('an error state is shown on screen but never spoken aloud', async () => {
    server(retry);
    const mic = await renderApp();
    await act(async () => {
      fireEvent.click(mic);
    });
    expect(await screen.findByText(/I heard you, but I don't know that one yet/)).toBeTruthy();
    expect(screen.getByText(/Heard: “blorf”/)).toBeTruthy();
    expect(spoken).toEqual([]);
  });
});

describe('Quick phrases', () => {
  it('render every phrase as a card', async () => {
    server(retry);
    await renderApp();
    fireEvent.click(screen.getByRole('button', { name: /Quick phrases/ }));
    expect(await screen.findByText('I want water')).toBeTruthy();
    expect(screen.getByText('I need help')).toBeTruthy();
  });
});

describe('language toggle', () => {
  it('switching to Tamil switches the labels', async () => {
    server(retry);
    await renderApp();
    expect(screen.queryByText('விரைவு வாக்கியங்கள்')).toBeNull();
    fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'ta' } });
    await waitFor(() => expect(screen.getByText('விரைவு வாக்கியங்கள்')).toBeTruthy());
    expect(localStorage.getItem('vf.uiMode')).toBe('ta');
  });
});

describe('engine banner', () => {
  it('no keys → local engine message; tap → each stage and why', async () => {
    server(retry);
    await renderApp();
    const banner = await screen.findByText(/No API keys found — running on Vispr Flow's local engine/);
    fireEvent.click(banner.closest('button') as HTMLElement);
    expect(await screen.findByText('WISPR_API_KEY not found → using local Whisper')).toBeTruthy();
  });
  it('per-stage text with cloud engines; a runtime fallback takes over the banner', () => {
    const cloud: Health = {
      ...health,
      stages: { ...health.stages!, stt: { engine: 'wispr-flow', cloud: true, reason: 'WISPR_API_KEY found' } },
    };
    expect(describeEngines(cloud)).toEqual({ text: 'Wispr Flow speech recognition active · local decoder · Piper voice', tone: 'cloud' });
    const failing: Health = {
      ...cloud,
      stages: {
        ...cloud.stages!,
        stt: {
          ...cloud.stages!.stt,
          fallback: { at: 'now', reason: 'HTTP 503', message: 'Wispr Flow unavailable — switched to local Whisper.' },
        },
      },
    };
    expect(describeEngines(failing)).toEqual({ text: 'Wispr Flow unavailable — switched to local Whisper.', tone: 'warn' });
  });
});
