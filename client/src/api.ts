/** Typed fetch wrapper for the Vispr Flow backend. */
export type Engines = {
  stt: 'local' | 'wispr';
  decoder: 'phonetic' | 'hybrid';
  tts: 'browser' | 'sarvam';
};

export type Health = {
  ok: boolean;
  version: string;
  engines: Engines;
  localStt: 'ready' | 'loading' | 'unavailable';
};

async function request<T>(url: string, init?: RequestInit, timeoutMs = 10_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
      throw new Error(body.detail ?? body.error ?? `${init?.method ?? 'GET'} ${url} failed: ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export type TranscribeResponse = {
  ok: boolean;
  text: string;
  engine: 'local-whisper' | 'wispr-flow';
  ms: number;
  fellBack: boolean;
};

export type TranscribeArgs = { audio: Blob; profileId?: number; sessionId?: string; lang?: string[] };

export const api = {
  health: () => request<Health>('/api/health'),
  transcribe: ({ audio, profileId, sessionId, lang }: TranscribeArgs) => {
    const form = new FormData();
    form.append('audio', audio, 'speech.wav');
    if (profileId) form.append('profileId', String(profileId));
    if (sessionId) form.append('sessionId', sessionId);
    if (lang?.length) form.append('lang', lang.join(','));
    // Local Whisper on CPU can take a while on long utterances; the server caps it at 45 s.
    return request<TranscribeResponse>('/api/transcribe', { method: 'POST', body: form }, 60_000);
  },
};
