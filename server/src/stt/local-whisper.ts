import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { log } from '../log.js';
import type { ParsedWav } from '../audio/wav.js';
import { collapseRepeats, trimSilence } from './postprocess.js';
import { SttError, type SttContext, type SttResult } from './types.js';

export type ModelStatus = 'ready' | 'loading' | 'unavailable';

const TIMEOUT_MS = 45_000;

/** Whisper takes language names; profiles store ISO 639-1 codes. */
const WHISPER_LANG: Record<string, string> = {
  ta: 'tamil', hi: 'hindi', en: 'english', te: 'telugu', kn: 'kannada', ml: 'malayalam',
  mr: 'marathi', bn: 'bengali', gu: 'gujarati', pa: 'punjabi', ur: 'urdu',
};

/** Minimal shape of the transformers.js ASR pipeline we use. */
type AsrPipeline = (
  audio: Float32Array,
  opts: Record<string, unknown>,
) => Promise<{ text: string } | { text: string }[]>;

let loading: Promise<AsrPipeline> | null = null;
let loaded = false;
let loadFailed = false;
// Inference is CPU-bound; run one at a time so concurrent requests don't thrash.
let queue: Promise<unknown> = Promise.resolve();

function modelFilesPresent(): boolean {
  const dir = path.join(config.modelsDir, config.whisperModel);
  try {
    return fs.readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith('.onnx'));
  } catch {
    return false;
  }
}

/** The model is downloaded into MODELS_DIR at Docker build time; if that failed we report "unavailable". */
export function localModelStatus(): ModelStatus {
  if (loaded) return 'ready';
  if (loadFailed || !modelFilesPresent()) return 'unavailable';
  return loading ? 'loading' : 'ready';
}

function load(): Promise<AsrPipeline> {
  if (!loading) {
    const started = Date.now();
    loading = (async () => {
      const { env, pipeline } = await import('@huggingface/transformers');
      env.cacheDir = config.modelsDir;
      // Offline by default: only fetch from the Hub if the build-time download is missing.
      env.allowRemoteModels = !modelFilesPresent();
      const asr = (await pipeline('automatic-speech-recognition', config.whisperModel, { dtype: 'q8' })) as unknown as AsrPipeline;
      loaded = true;
      log.info('whisper_loaded', { model: config.whisperModel, ms: Date.now() - started });
      return asr;
    })().catch((err: unknown) => {
      loadFailed = true;
      loading = null;
      log.error('whisper_load_failed', { message: err instanceof Error ? err.message : String(err) });
      throw new SttError('local speech model unavailable', 'local-whisper', 'unavailable');
    });
  }
  return loading;
}

/** Start loading in the background at boot so the first request isn't slow. */
export function warmUp(): void {
  if (modelFilesPresent()) load().catch(() => undefined);
}

/** Whisper's usual hallucinations on silence/noise. */
function clean(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // [Music], (inaudible) …
    .replace(/\[[^\]]*$|\([^)]*$/g, ' ') // …and the same tags cut off mid-way: "[inaudible"
    .replace(/\s+/g, ' ')
    .trim();
}

/** Short utterances need few tokens; a cap also bounds the cost of any remaining loop. */
function maxTokens(seconds: number): number {
  return Math.min(224, 48 + Math.ceil(seconds * 24));
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new SttError(`local whisper timed out after ${ms} ms`, 'local-whisper', 'timeout')), ms);
    p.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

export async function transcribeLocal(wav: ParsedWav, ctx: SttContext): Promise<SttResult> {
  const started = Date.now();
  const primary = ctx.languages[0] ?? 'en';
  const audio = trimSilence(wav.samples, wav.sampleRate);
  if (audio.length < wav.sampleRate * 0.15) return { text: '', engine: 'local-whisper', ms: Date.now() - started };
  const run = async () => {
    const asr = await load();
    const out = await asr(audio, {
      language: WHISPER_LANG[primary] ?? primary,
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      max_new_tokens: maxTokens(audio.length / wav.sampleRate),
    });
    return Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text;
  };
  const job = queue.then(run, run);
  queue = job.catch(() => undefined);
  const raw = await withTimeout(job, TIMEOUT_MS);
  return { text: collapseRepeats(clean(raw)), engine: 'local-whisper', ms: Date.now() - started };
}
