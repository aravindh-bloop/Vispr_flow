/**
 * Build-time helper: loads the Whisper pipeline once so model files land in MODELS_DIR.
 * The Dockerfile tolerates failure; the app then reports local STT as "unavailable".
 */

/** Same JSON-lines format as src/log.ts (this runs at image build time, before the server source is copied). */
const log = (event: string, fields: Record<string, unknown> = {}) =>
  process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), level: 'info', event, ...fields })}\n`);
import { env, pipeline } from '@huggingface/transformers';

const modelsDir = process.env.MODELS_DIR ?? '/models';
const model = process.env.WHISPER_MODEL ?? 'Xenova/whisper-small';

env.cacheDir = modelsDir;
env.allowLocalModels = true;

const started = Date.now();
log('model_download_started', { model, modelsDir });
await pipeline('automatic-speech-recognition', model, { dtype: 'q8' });
log('model_ready', { model, seconds: Number(((Date.now() - started) / 1000).toFixed(1)) });
