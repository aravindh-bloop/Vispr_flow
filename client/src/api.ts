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
  localStt: 'ready' | 'unavailable';
};

async function request<T>(url: string, init?: RequestInit, timeoutMs = 10_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${url} failed: ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  health: () => request<Health>('/api/health'),
};
