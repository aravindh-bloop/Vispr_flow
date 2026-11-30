/**
 * Build-time helper: downloads the Piper voices (one per reply language) into PIPER_VOICES_DIR.
 * Voices: https://huggingface.co/rhasspy/piper-voices. The Dockerfile tolerates failure; the app then
 * falls back to the browser's voices.
 */
import fs from 'node:fs';

/** Same JSON-lines format as src/log.ts (this runs at image build time, before the server source is copied). */
const log = (event: string, fields: Record<string, unknown> = {}) =>
  process.stdout.write(`${JSON.stringify({ t: new Date().toISOString(), level: 'info', event, ...fields })}\n`);
import path from 'node:path';

const dir = process.env.PIPER_VOICES_DIR ?? path.join(process.env.MODELS_DIR ?? '/models', 'piper');
const base = process.env.PIPER_VOICES_URL ?? 'https://huggingface.co/rhasspy/piper-voices/resolve/main';
const voices = [
  process.env.PIPER_VOICE_TA ?? 'ta_IN-google-medium',
  process.env.PIPER_VOICE_HI ?? 'hi_IN-pratham-medium',
  process.env.PIPER_VOICE_EN ?? 'en_GB-alba-medium',
];

/** "ta_IN-google-medium" → "ta/ta_IN/google/medium/ta_IN-google-medium" */
function repoPath(voice: string): string {
  const [locale, name, quality] = voice.split('-');
  return `${locale.split('_')[0]}/${locale}/${name}/${quality}/${voice}`;
}

fs.mkdirSync(dir, { recursive: true });
for (const v of voices) {
  for (const ext of ['.onnx', '.onnx.json']) {
    const file = path.join(dir, v + ext);
    if (fs.existsSync(file)) continue;
    const started = Date.now();
    const res = await fetch(`${base}/${repoPath(v)}${ext}`);
    if (!res.ok) throw new Error(`${v}${ext}: HTTP ${res.status}`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    log('voice_file_ready', {
      voice: v,
      file: `${v}${ext}`,
      mb: Number((fs.statSync(file).size / 1e6).toFixed(1)),
      seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    });
  }
}
