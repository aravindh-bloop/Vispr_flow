import { config, engines } from '../config.js';
import { LruCache } from './cache.js';
import { withFallback } from '../engines/fallback.js';
import type { TtsEngine } from '../engines/types.js';
import { metrics, since } from '../metrics.js';
import { synthesizePiper } from './piper.js';
import { synthesize, TtsError } from './sarvam.js';

/** Cloud: Sarvam bulbul (keyed). */
export const sarvamEngine: TtsEngine = { name: 'sarvam', cloud: true, synthesize: (text, lang) => synthesize(text, lang) };
/** Local: Piper neural voices, run as a separate process. */
export const piperEngine: TtsEngine = { name: 'piper', cloud: false, synthesize: (text, lang, rate) => synthesizePiper(text, lang, rate) };

/**
 * Text → WAV. Sarvam when enabled (Piper if a request fails), Piper otherwise.
 * A 400 from Sarvam (text the caller must fix) is surfaced, not hidden behind Piper.
 */
/** Recently synthesised audio, keyed by engine + language + rate + text (TTS_CACHE_ENTRIES, default 200). */
export const ttsCache = new LruCache<{ wav: Buffer; engine: string }>(config.ttsCacheEntries);

export async function speakText(
  text: string,
  lang: string,
  rate = 1,
): Promise<{ wav: Buffer; engine: string; fellBack: boolean; cached?: boolean }> {
  const started = Date.now();
  const key = `${engines.tts}|${lang}|${rate}|${text}`;
  const hit = ttsCache.get(key);
  if (hit) {
    metrics.stageSeconds.observe({ stage: 'tts', engine: `${hit.engine}-cache` }, since(started));
    return { ...hit, fellBack: false, cached: true };
  }
  const r = await withFallback<Buffer>(
    'tts',
    engines.tts === 'sarvam' ? { name: sarvamEngine.name, run: () => sarvamEngine.synthesize(text, lang, rate) } : null,
    { name: piperEngine.name, run: () => piperEngine.synthesize(text, lang, rate) },
    (err) => err instanceof TtsError && err.status === 400,
  );
  metrics.stageSeconds.observe({ stage: 'tts', engine: r.engine }, since(started));
  // Only cache what the intended engine produced: a fallback answer must not hide a recovered cloud voice.
  if (!r.fellBack) ttsCache.set(key, { wav: r.value, engine: r.engine });
  return { wav: r.value, engine: r.engine, fellBack: r.fellBack };
}
