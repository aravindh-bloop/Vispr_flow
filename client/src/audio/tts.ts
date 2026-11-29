/**
 * Text-to-speech. Cloud (Sarvam, via /api/tts) when the server has a key; otherwise the browser's
 * speechSynthesis with the best matching Indian-locale voice. Never throws: worst case it resolves silently.
 */
import type { Lang } from '../i18n';

const LOCALE: Record<Lang, string> = { ta: 'ta-IN', hi: 'hi-IN', en: 'en-IN' };
let voices: SpeechSynthesisVoice[] = [];
let cloud = false;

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

export function useCloudTts(enabled: boolean): void {
  cloud = enabled;
}

function pickVoice(lang: Lang): SpeechSynthesisVoice | undefined {
  const want = LOCALE[lang].toLowerCase();
  const prefix = lang;
  return (
    voices.find((v) => v.lang.toLowerCase().replace('_', '-') === want) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ??
    (lang === 'en' ? voices.find((v) => v.lang.toLowerCase() === 'en-us') ?? voices.find((v) => v.lang.startsWith('en')) : undefined)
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

async function speakCloud(text: string, lang: Lang): Promise<boolean> {
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return false;
    const url = URL.createObjectURL(await res.blob());
    const audio = new Audio(url);
    current = audio;
    await new Promise<void>((resolve) => {
      audio.onended = audio.onerror = () => resolve();
      audio.play().catch(() => resolve());
    });
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}

export type SpeakOptions = { volume?: number; rate?: number };

/** Speak and resolve when finished (or when it can't be spoken). */
export async function speak(text: string, lang: Lang, opts: SpeakOptions = {}): Promise<void> {
  if (!text.trim()) return;
  stopSpeaking();
  if (cloud && (await speakCloud(text, lang))) return;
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
