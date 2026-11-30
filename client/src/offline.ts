/**
 * Offline support: send-or-queue for actions that must not be lost (tile taps, alerts),
 * flushed in order when the connection returns.
 */
import { useEffect, useState } from 'react';
import { queue } from './idb';

export type QueuedAction = {
  path: '/api/tile' | '/api/alert' | '/api/feedback' | '/api/care/log';
  body: Record<string, unknown>;
  at: string;
};

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

/** Try now; on a network failure keep it in IndexedDB. Returns the server's JSON when it went through. */
export async function sendOrQueue<T>(
  path: QueuedAction['path'],
  body: Record<string, unknown>,
): Promise<{ sent: true; data: T } | { sent: false }> {
  const action: QueuedAction = { path, body: { ...body, at: new Date().toISOString() }, at: new Date().toISOString() };
  if (navigator.onLine) {
    try {
      const res = await post(path, action.body);
      if (res.ok || (res.status >= 400 && res.status < 500)) return { sent: true, data: (await res.json().catch(() => ({}))) as T };
    } catch {
      // network error → queue below
    }
  }
  await queue.push(action).catch(() => undefined);
  return { sent: false };
}

let flushing = false;
/** Replay queued actions oldest-first; stop at the first network failure. */
export async function flushQueue(): Promise<number> {
  if (flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const item of await queue.all<QueuedAction>()) {
      try {
        const res = await post(item.value.path, item.value.body);
        // 4xx will never succeed on retry (e.g. a deleted phrase): drop it rather than block the queue.
        if (res.ok || (res.status >= 400 && res.status < 500)) {
          await queue.remove(item.key);
          sent++;
        } else break;
      } catch {
        break;
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => {
      setOnline(true);
      void flushQueue();
    };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
