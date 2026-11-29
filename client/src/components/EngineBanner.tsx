import type { Health } from '../api';
import { useApp } from '../state';

function describe(h: Health): { text: string; tone: 'local' | 'cloud' } {
  const { stt, decoder, tts } = h.engines;
  const cloud = [stt === 'wispr' && 'Wispr Flow', decoder === 'hybrid' && 'AI decoder + phonetic check', tts === 'sarvam' && 'Sarvam voice'].filter(Boolean) as string[];
  const model = h.localStt === 'unavailable' && stt === 'local' ? ' Local speech model unavailable; use Tiles or add WISPR_API_KEY.' : '';
  if (cloud.length === 0) return { text: `Running local engine (private, offline). Add a key for higher accuracy.${model}`, tone: 'local' };
  return { text: `${cloud.join(' + ')} active`, tone: 'cloud' };
}

/** Always-visible strip saying which engine is active. */
export function EngineBanner() {
  const { health, healthFailed, online } = useApp();
  const info = health ? describe(health) : null;
  const offline = !online || healthFailed;
  const text = offline ? 'Offline — tiles and SOS still work' : info?.text ?? 'Checking engine…';
  const tone = offline ? 'bg-warn text-on-bright font-bold' : info?.tone === 'cloud' ? 'bg-ok text-on-bright' : 'bg-panel text-paper';
  return (
    <div role="status" aria-live="polite" className={`${tone} w-full px-4 py-2 text-center text-[18px] leading-snug`}>
      {text}
    </div>
  );
}
