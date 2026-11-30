/**
 * Which engine each stage is using right now, and why. Set by the resolver at startup; updated when a cloud
 * engine fails during a request (runtime fallback) and cleared when it works again. Exposed in /api/health so
 * the app's banner can explain itself.
 */
import { STAGES, type Stage } from './types.js';

export type StageStatus = {
  /** Engine in use for new requests. */
  engine: string;
  /** True when a cloud engine is in use. */
  cloud: boolean;
  /** Why this engine was chosen ("WISPR_API_KEY not found → using local Whisper"). */
  reason: string;
  /** Set while the cloud engine is failing during requests and the local engine is covering for it. */
  fallback?: { at: string; reason: string; message: string };
};

const LOCAL: Record<Stage, StageStatus> = {
  stt: { engine: 'local-whisper', cloud: false, reason: 'not resolved yet' },
  decoder: { engine: 'phonetic', cloud: false, reason: 'not resolved yet' },
  tts: { engine: 'piper', cloud: false, reason: 'not resolved yet' },
  alerts: { engine: 'whatsapp-link', cloud: false, reason: 'not resolved yet' },
};

let state: Record<Stage, StageStatus> = structuredClone(LOCAL);
let resolvedAt: string | null = null;

/** Human names used in banner messages. */
export const ENGINE_LABEL: Record<string, string> = {
  'wispr-flow': 'Wispr Flow',
  'local-whisper': 'local Whisper',
  hybrid: 'AI decoder',
  phonetic: 'phonetic decoder',
  sarvam: 'Sarvam voice',
  piper: 'Piper voice',
  browser: 'browser voice',
  sms: 'SMS',
  'whatsapp-link': 'WhatsApp link',
};

export function setStages(next: Record<Stage, StageStatus>): void {
  state = structuredClone(next);
  resolvedAt = new Date().toISOString();
}

export function engineStatus(): { resolvedAt: string | null; stages: Record<Stage, StageStatus> } {
  return { resolvedAt, stages: structuredClone(state) };
}

/** A cloud engine failed on a request and the local engine answered instead. */
export function noteFallback(stage: Stage, from: string, to: string, reason: string): void {
  state[stage].fallback = {
    at: new Date().toISOString(),
    reason,
    message: `${ENGINE_LABEL[from] ?? from} unavailable — switched to ${ENGINE_LABEL[to] ?? to}.`,
  };
}

/** The cloud engine answered again: clear the runtime fallback note. */
export function noteRecovered(stage: Stage): void {
  delete state[stage].fallback;
}

/** Test helper. */
export function resetStatus(): void {
  state = structuredClone(LOCAL);
  resolvedAt = null;
}

export { STAGES };
