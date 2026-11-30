/**
 * Per-request fallback: try the stage's cloud engine, and on failure answer with the local engine.
 * Every fallback is logged (with the reason), counted in /api/metrics and shown in the app's banner.
 */
import { log } from '../log.js';
import { metrics } from '../metrics.js';
import { noteFallback, noteRecovered } from './status.js';
import type { Stage } from './types.js';

export type Attempt<T> = { name: string; run: () => Promise<T> };
export type FallbackResult<T> = { value: T; engine: string; fellBack: boolean; reason?: string; code?: string };

/** A short machine-readable code for the failure, used as a metrics label. */
export function failureCode(err: unknown): string {
  const c = (err as { code?: unknown })?.code;
  if (typeof c === 'string' && /^[a-z_]{2,20}$/.test(c)) return c;
  const name = (err as { name?: unknown })?.name;
  if (name === 'TimeoutError' || name === 'AbortError') return 'timeout';
  return 'error';
}

/**
 * Runs `cloud` (if any), else `local`. `keepError` lets a stage surface an error that is the caller's fault
 * (e.g. text too long) instead of hiding it behind the local engine.
 */
export async function withFallback<T>(
  stage: Stage,
  cloud: Attempt<T> | null,
  local: Attempt<T>,
  keepError: (err: unknown) => boolean = () => false,
): Promise<FallbackResult<T>> {
  if (!cloud) return { value: await local.run(), engine: local.name, fellBack: false };
  try {
    const value = await cloud.run();
    noteRecovered(stage);
    return { value, engine: cloud.name, fellBack: false };
  } catch (err) {
    if (keepError(err)) throw err;
    const reason = err instanceof Error ? err.message : String(err);
    const code = failureCode(err);
    log.warn('engine_fallback', { stage, from: cloud.name, to: local.name, code, reason });
    metrics.fallbacks.inc({ stage, from: cloud.name, to: local.name, reason: code });
    noteFallback(stage, cloud.name, local.name, reason);
    return { value: await local.run(), engine: local.name, fellBack: true, reason, code };
  }
}
