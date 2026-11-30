/**
 * Local neural TTS: a long-lived Piper worker (server/piper/worker.py) with the Tamil, Hindi and English voices
 * loaded once. Requests are JSON lines; replies carry base64 WAV. If the worker dies it restarts on next use.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { config, piperAvailable } from '../config.js';
import { log } from '../log.js';
import { TtsError } from './sarvam.js';

type Pending = { resolve: (b: Buffer) => void; reject: (e: Error) => void; timer: NodeJS.Timeout };

let proc: ChildProcessWithoutNullStreams | null = null;
let ready: Promise<string[]> | null = null;
const pending = new Map<string, Pending>();
let seq = 0;

export const PIPER_MAX_CHARS = 1000;

function start(): Promise<string[]> {
  if (ready) return ready;
  const spec = Object.fromEntries(
    Object.entries(config.piperVoices).map(([lang, v]) => [
      lang,
      { path: path.join(config.piperVoicesDir, `${v}.onnx`), speaker: lang === 'ta' ? config.piperSpeakerTa : null },
    ]),
  );
  const started = Date.now();
  const p = spawn(config.piperPython, [config.piperWorker, JSON.stringify(spec)], { stdio: ['pipe', 'pipe', 'pipe'] });
  proc = p;
  ready = new Promise<string[]>((resolve, reject) => {
    const rl = readline.createInterface({ input: p.stdout });
    rl.on('line', (line) => {
      let msg: { ready?: string[]; warn?: string; id?: string; wav?: string; error?: string };
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.ready) {
        log.info('piper_ready', { voices: msg.ready, ms: Date.now() - started });
        resolve(msg.ready);
      } else if (msg.warn) log.warn('piper_voice', { message: msg.warn });
      else if (msg.id && pending.has(msg.id)) {
        const req = pending.get(msg.id);
        if (!req) return;
        pending.delete(msg.id);
        clearTimeout(req.timer);
        if (msg.wav) req.resolve(Buffer.from(msg.wav, 'base64'));
        else req.reject(new TtsError(msg.error ?? 'piper failed', 502));
      }
    });
    p.stderr.on('data', (d: Buffer) => log.warn('piper_stderr', { message: d.toString().slice(0, 300) }));
    p.on('exit', (code) => {
      log.warn('piper_exit', { code });
      for (const req of pending.values()) {
        clearTimeout(req.timer);
        req.reject(new TtsError('piper worker exited', 502));
      }
      pending.clear();
      proc = null;
      ready = null;
      reject(new TtsError('piper worker exited', 503));
    });
    p.on('error', (e) => reject(new TtsError(`piper not runnable: ${e.message}`, 503)));
  });
  ready.catch(() => undefined);
  return ready;
}

/** Load the voices in the background at boot so the first sentence is fast. */
export function warmUpPiper(): void {
  if (piperAvailable()) start().catch(() => undefined);
}

/** rate: 1 = normal, 0.8 = slower (listener replies). */
export async function synthesizePiper(text: string, lang: string, rate = 1): Promise<Buffer> {
  const clean = text.trim();
  if (!clean || clean.length > PIPER_MAX_CHARS) throw new TtsError(`text must be 1–${PIPER_MAX_CHARS} characters`, 400);
  if (!piperAvailable()) throw new TtsError('piper not installed', 503);
  const voices = await start();
  const voiceLang = voices.includes(lang) ? lang : 'en';
  if (!voices.includes(voiceLang)) throw new TtsError(`no piper voice for ${lang}`, 503);
  const id = String(++seq);
  const worker = proc;
  if (!worker) throw new TtsError('piper is not running', 503);
  return new Promise<Buffer>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new TtsError(`piper timed out after ${config.piperTimeoutMs} ms`, 504));
    }, config.piperTimeoutMs);
    pending.set(id, { resolve, reject, timer });
    worker.stdin.write(`${JSON.stringify({ id, lang: voiceLang, text: clean, lengthScale: 1 / Math.min(2, Math.max(0.5, rate)) })}\n`);
  });
}
