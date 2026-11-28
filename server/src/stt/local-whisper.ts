import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

export type ModelStatus = 'ready' | 'unavailable';

/**
 * The model is downloaded into MODELS_DIR at Docker build time.
 * If that failed, local STT reports "unavailable" instead of crashing the app.
 */
export function localModelStatus(): ModelStatus {
  const dir = path.join(config.modelsDir, config.whisperModel);
  try {
    return fs.readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith('.onnx'))
      ? 'ready'
      : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
