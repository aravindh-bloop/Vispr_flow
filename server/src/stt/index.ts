import { engines } from '../config.js';
import { log } from '../log.js';
import { parseWav } from '../audio/wav.js';
import { transcribeLocal } from './local-whisper.js';
import { transcribeWispr } from './wispr-flow.js';
import { SttError, type SttContext, type SttResult } from './types.js';
import { detectionFromText, type SpokenLang } from './language.js';

export type TranscribeResult = SttResult & { fellBack: boolean; fallbackReason?: string };

/** Uses Wispr Flow when a key is set, otherwise (or on any Wispr failure) local Whisper. */
export async function transcribe(wavBytes: Uint8Array, ctx: SttContext): Promise<TranscribeResult> {
  const wav = parseWav(wavBytes); // throws WavError on bad input, before any engine runs

  if (engines.stt === 'wispr') {
    try {
      const r = await transcribeWispr(wavBytes, ctx);
      log.info('stt', { engine: r.engine, ms: r.ms, chars: r.text.length, langs: ctx.languages });
      // Flow got all the speaker's languages and handles code-mixing; the language is read from its transcript.
      const fallback = (['ta', 'hi', 'en'].includes(ctx.languages[0]) ? ctx.languages[0] : 'en') as SpokenLang;
      return { ...r, ...(ctx.detect ? { detected: detectionFromText(r.text, fallback) } : {}), fellBack: false };
    } catch (err) {
      const reason = err instanceof SttError ? `${err.code}: ${err.message}` : String(err);
      log.warn('stt_fallback', { from: 'wispr-flow', to: 'local-whisper', reason });
      const r = await transcribeLocal(wav, ctx);
      log.info('stt', { engine: r.engine, ms: r.ms, chars: r.text.length, langs: ctx.languages, fellBack: true });
      return { ...r, fellBack: true, fallbackReason: reason };
    }
  }

  const r = await transcribeLocal(wav, ctx);
  log.info('stt', { engine: r.engine, ms: r.ms, chars: r.text.length, langs: ctx.languages });
  return { ...r, fellBack: false };
}
