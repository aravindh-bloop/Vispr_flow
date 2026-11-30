import { engines } from '../config.js';
import { withFallback } from '../engines/fallback.js';
import type { SttEngine } from '../engines/types.js';
import { log } from '../log.js';
import { metrics } from '../metrics.js';
import { parseWav } from '../audio/wav.js';
import { transcribeLocal } from './local-whisper.js';
import { transcribeWispr } from './wispr-flow.js';
import type { SttContext, SttResult } from './types.js';
import { detectionFromText, type SpokenLang } from './language.js';

export type TranscribeResult = SttResult & { fellBack: boolean; fallbackReason?: string };

/** Cloud: Wispr Flow (keyed). */
export const wisprEngine: SttEngine = { name: 'wispr-flow', cloud: true, transcribe: (bytes, _wav, ctx) => transcribeWispr(bytes, ctx) };
/** Local: Whisper via transformers.js, baked into the image. */
export const localWhisperEngine: SttEngine = {
  name: 'local-whisper',
  cloud: false,
  transcribe: (_bytes, wav, ctx) => transcribeLocal(wav, ctx),
};

/**
 * Speech → text. Wispr Flow when the resolver enabled it, local Whisper otherwise; any Wispr failure on a request
 * falls back to local Whisper for that request (logged, counted, shown in the banner).
 */
export async function transcribe(wavBytes: Uint8Array, ctx: SttContext): Promise<TranscribeResult> {
  const wav = parseWav(wavBytes); // throws WavError on bad input, before any engine runs
  const cloud = engines.stt === 'wispr' ? wisprEngine : null;
  const r = await withFallback<SttResult>('stt', cloud && { name: cloud.name, run: () => cloud.transcribe(wavBytes, wav, ctx) }, {
    name: localWhisperEngine.name,
    run: () => localWhisperEngine.transcribe(wavBytes, wav, ctx),
  });
  let result = r.value;
  if (result.engine === 'wispr-flow' && ctx.detect) {
    // Flow got all the speaker's languages and handles code-mixing; the language is read from its transcript.
    const fallback = (['ta', 'hi', 'en'].includes(ctx.languages[0]) ? ctx.languages[0] : 'en') as SpokenLang;
    result = { ...result, detected: detectionFromText(result.text, fallback) };
  }
  metrics.stageSeconds.observe({ stage: 'stt', engine: result.engine }, result.ms / 1000);
  log.info('stt', { engine: result.engine, ms: result.ms, chars: result.text.length, langs: ctx.languages, fellBack: r.fellBack });
  return { ...result, fellBack: r.fellBack, ...(r.reason ? { fallbackReason: r.reason } : {}) };
}
