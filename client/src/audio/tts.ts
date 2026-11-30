/**
 * Text-to-speech. The server's voice (/api/tts: Sarvam when keyed, otherwise the offline Piper voices built into
 * the image) is used first; the browser's speechSynthesis is the fallback (e.g. server unreachable).
 * Never throws: worst case it resolves silently.
 */
import type { Lang } from '../i18n';

export type SpeakOptions = { volume?: number; rate?: number };

const LOCALE: Record<Lang, string> = { ta: 'ta-IN', hi: 'hi-IN', en: 'en-IN' };
let voices: SpeechSynthesisVoice[] = [];
let serverVoice = false;

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

function refreshVoices() {
  voices = synth?.getVoices() ?? [];
}
if (synth) {
  refreshVoices();
  synth.addEventListener?.('voiceschanged', refreshVoices);
}

/** Wait briefly for voices (Chrome loads them asynchronously). */
export async function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  if (!synth || voices.length) return voices;
  await new Promise<void>((resolve) => {
    const done = () => resolve();
    synth.addEventListener?.('voiceschanged', done, { once: true });
    setTimeout(done, timeoutMs);
  });
  refreshVoices();
  return voices;
}

/** The server can speak (Piper or Sarvam). */
/** Switches between server voices (Piper/Sarvam) and the browser's speechSynthesis. Not a React hook. */
export function setServerTts(enabled: boolean): void {
  serverVoice = enabled;
}
export function serverTtsEnabled(): boolean {
  return serverVoice;
}

function pickVoice(lang: Lang): SpeechSynthesisVoice | undefined {
  const want = LOCALE[lang].toLowerCase();
  const prefix = lang;
  return (
    voices.find((v) => v.lang.toLowerCase().replace('_', '-') === want) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ??
    (lang === 'en' ? (voices.find((v) => v.lang.toLowerCase() === 'en-us') ?? voices.find((v) => v.lang.startsWith('en'))) : undefined)
  );
}

/** Which reply languages this device can actually voice. */
export function voicesAvailable(): Record<Lang, boolean> {
  return { ta: Boolean(pickVoice('ta')), hi: Boolean(pickVoice('hi')), en: Boolean(pickVoice('en')) };
}

let current: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  synth?.cancel();
  current?.pause();
  current = null;
}

async function speakServer(text: string, lang: Lang, opts: SpeakOptions): Promise<boolean> {
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, rate: opts.rate ?? 1 }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return false;
    const url = URL.createObjectURL(await res.blob());
    const audio = new Audio(url);
    audio.volume = Math.min(1, Math.max(0, opts.volume ?? 1));
    current = audio;
    const played = await new Promise<boolean>((resolve) => {
      audio.onended = () => resolve(true);
      audio.onerror = () => resolve(false);
      // Autoplay blocked (no tap yet) → let the browser voice try instead.
      audio.play().catch(() => resolve(false));
    });
    URL.revokeObjectURL(url);
    return played;
  } catch {
    return false;
  }
}

/** Speak and resolve when finished (or when it can't be spoken). */
export async function speak(text: string, lang: Lang, opts: SpeakOptions = {}): Promise<void> {
  if (!text.trim()) return;
  stopSpeaking();
  if (serverVoice && (await speakServer(text, lang, opts))) return;
  if (!synth) return;
  await loadVoices();
  await new Promise<void>((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LOCALE[lang];
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = opts.rate ?? 0.9;
    u.volume = opts.volume ?? 1;
    // Safety net: some engines never fire onend.
    const timer = setTimeout(resolve, 3000 + text.length * 120);
    u.onend = u.onerror = () => {
      clearTimeout(timer);
      resolve();
    };
    synth.speak(u);
  });
}
