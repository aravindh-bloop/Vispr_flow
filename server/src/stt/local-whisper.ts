import { metrics } from '../metrics.js';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { log } from '../log.js';
import type { ParsedWav } from '../audio/wav.js';
import { collapseRepeats, trimSilence } from './postprocess.js';
import { SttError, type SttContext, type SttResult } from './types.js';
import { detection, restrictProbs, type SpokenLang } from './language.js';

export type ModelStatus = 'ready' | 'loading' | 'unavailable';

const TIMEOUT_MS = 45_000;

/** Whisper takes language names; profiles store ISO 639-1 codes. */
const WHISPER_LANG: Record<string, string> = {
  ta: 'tamil',
  hi: 'hindi',
  en: 'english',
  te: 'telugu',
  kn: 'kannada',
  ml: 'malayalam',
  mr: 'marathi',
  bn: 'bengali',
  gu: 'gujarati',
  pa: 'punjabi',
  ur: 'urdu',
};

/** Minimal shape of the transformers.js ASR pipeline we use (plus its model/processor/tokenizer for detection). */
type AsrPipeline = ((audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>) & {
  processor: (audio: Float32Array) => Promise<{ input_features: unknown }>;
  tokenizer: { batch_decode: (ids: unknown, o: { skip_special_tokens: boolean }) => string[] };
  model: {
    generation_config: { decoder_start_token_id: number; lang_to_id: Record<string, number> };
    _prepare_encoder_decoder_kwargs_for_generation: (a: Record<string, unknown>) => Promise<{ encoder_outputs: unknown }>;
    generate: (a: Record<string, unknown>) => Promise<unknown>;
    (a: Record<string, unknown>): Promise<{ logits: { data: Float32Array; dims: number[] } }>;
  };
};

const DETECT_LANGS: SpokenLang[] = ['ta', 'hi', 'en'];
/** Whisper sees 30 s windows; longer audio is detected on the first window, then transcribed by the pipeline. */
const WINDOW_S = 28;

/**
 * transformers.js 3.x has no Whisper language detection (it defaults to English). We do what Whisper does: run the
 * encoder once, take the decoder's language-token logits after <|startoftranscript|>, keep ta/hi/en, and reuse the
 * same encoder output for transcription in the detected language (~0.15 s extra).
 */
async function detectAndTranscribe(asr: AsrPipeline, audio: Float32Array, seconds: number, forceLang?: SpokenLang) {
  const { Tensor } = await import('@huggingface/transformers');
  const started = Date.now();
  const model = asr.model;
  const gc = model.generation_config;
  const { input_features } = await asr.processor(audio);
  const { encoder_outputs } = await model._prepare_encoder_decoder_kwargs_for_generation({
    inputs_tensor: input_features,
    model_inputs: { input_features },
    model_input_name: 'input_features',
    generation_config: gc,
  });
  const sot = new Tensor('int64', BigInt64Array.from([BigInt(gc.decoder_start_token_id)]), [1, 1]);
  const { logits } = await model({ input_features, encoder_outputs, decoder_input_ids: sot });
  const vocab = logits.dims[logits.dims.length - 1];
  const row = logits.data.subarray(logits.data.length - vocab);
  const scores = Object.fromEntries(DETECT_LANGS.map((l) => [l, row[gc.lang_to_id[`<|${l}|>`]]])) as Record<SpokenLang, number>;
  const probs = restrictProbs(scores, DETECT_LANGS);
  const lang = forceLang ?? DETECT_LANGS.reduce((a, b) => (probs[b] > probs[a] ? b : a));
  // Encoder pass + one decoder step (shared with the transcription that follows).
  const detectMs = Date.now() - started;
  let text: string;
  if (seconds <= WINDOW_S) {
    const ids = await model.generate({
      inputs: input_features,
      encoder_outputs,
      language: WHISPER_LANG[lang],
      task: 'transcribe',
      max_new_tokens: maxTokens(seconds),
    });
    text = asr.tokenizer.batch_decode(ids, { skip_special_tokens: true })[0] ?? '';
  } else {
    const out = await asr(audio, {
      language: WHISPER_LANG[lang],
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      max_new_tokens: maxTokens(seconds),
    });
    text = Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text;
  }
  return { text, probs, detectMs };
}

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
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * Transcribes 16 kHz audio with the baked-in Whisper model (one inference at a time, 45 s timeout). With
 * ctx.detect, the language is detected from the same encoder pass and the transcript is decoded in
 * ctx.forceLang (the app's selected language) or the detected one.
 */
export async function transcribeLocal(wav: ParsedWav, ctx: SttContext): Promise<SttResult> {
  const started = Date.now();
  const primary = ctx.languages[0] ?? 'en';
  const audio = trimSilence(wav.samples, wav.sampleRate);
  if (audio.length < wav.sampleRate * 0.15) return { text: '', engine: 'local-whisper', ms: Date.now() - started };
  const seconds = audio.length / wav.sampleRate;
  if (ctx.detect) {
    const forced = ctx.forceLang && (DETECT_LANGS as string[]).includes(ctx.forceLang) ? (ctx.forceLang as SpokenLang) : undefined;
    const runDetect = async () => detectAndTranscribe(await load(), audio, seconds, forced);
    const job = queue.then(runDetect, runDetect);
    queue = job.catch(() => undefined);
    try {
      const { text: raw, probs, detectMs } = await withTimeout(job, TIMEOUT_MS);
      const text = collapseRepeats(clean(raw));
      const detected = detection(probs, text);
      metrics.stageSeconds.observe({ stage: 'lang_detect', engine: 'local-whisper' }, detectMs / 1000);
      log.info('language_detected', {
        lang: detected.lang,
        prob: detected.prob,
        mixed: detected.mixed,
        decodedIn: forced ?? detected.lang,
        detectMs,
      });
      return { text, engine: 'local-whisper', ms: Date.now() - started, detected };
    } catch (err) {
      if (err instanceof SttError) throw err;
      // Library internals changed? Fall back to the fixed-language path below.
      log.warn('language_detect_failed', { message: err instanceof Error ? err.message : String(err) });
    }
  }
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
