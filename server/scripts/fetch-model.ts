/**
 * Build-time helper: loads the Whisper pipeline once so model files land in MODELS_DIR.
 * The Dockerfile tolerates failure; the app then reports local STT as "unavailable".
 */
import { env, pipeline } from '@huggingface/transformers';

const modelsDir = process.env.MODELS_DIR ?? '/models';
const model = process.env.WHISPER_MODEL ?? 'Xenova/whisper-small';

env.cacheDir = modelsDir;
env.allowLocalModels = true;

const started = Date.now();
console.log(`Downloading ${model} into ${modelsDir} ...`);
await pipeline('automatic-speech-recognition', model, { dtype: 'q8' });
console.log(`Model ready in ${((Date.now() - started) / 1000).toFixed(1)} s`);
