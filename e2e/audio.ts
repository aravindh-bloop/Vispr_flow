/**
 * Test speech: the app's own Piper voice says a sentence, padded with silence and resampled to what Chromium's
 * fake microphone plays (48 kHz mono PCM16). Synthetic speech, not dysarthric speech.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const AUDIO_DIR = path.resolve('e2e/.audio');
export const MIC = path.join(AUDIO_DIR, 'mic.wav');

export async function makeClip(baseUrl: string, name: string, text: string, lang: 'en' | 'ta' | 'hi'): Promise<string> {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const raw = path.join(AUDIO_DIR, `${name}.raw.wav`);
  const out = path.join(AUDIO_DIR, `${name}.wav`);
  const res = await fetch(`${baseUrl}/api/tts`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, lang }),
  });
  if (!res.ok) throw new Error(`tts ${res.status}`);
  fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-i',
    raw,
    '-filter_complex',
    'aevalsrc=0:d=1:s=22050[s0];aevalsrc=0:d=7:s=22050[s2];[s0][0][s2]concat=n=3:v=0:a=1',
    '-ac',
    '1',
    '-ar',
    '48000',
    '-c:a',
    'pcm_s16le',
    out,
  ]);
  return out;
}

export function silence(): string {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  const out = path.join(AUDIO_DIR, 'silence.wav');
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'anullsrc=r=48000:cl=mono',
    '-t',
    '8',
    '-c:a',
    'pcm_s16le',
    out,
  ]);
  return out;
}

/** The fake microphone plays this file the next time the app opens it. */
export function useMic(file: string): void {
  fs.copyFileSync(file, MIC);
}
