import type { Health } from '../api';
import { useApp } from '../state';

function describe(h: Health): { text: string; tone: 'local' | 'cloud' } {
  const { stt, decoder, tts } = h.engines;
  const cloud = [stt === 'wispr' && 'Wispr Flow', decoder === 'hybrid' && 'AI decoder + phonetic check', tts === 'sarvam' && 'Sarvam voice'].filter(Boolean) as string[];
  const model = h.localStt === 'unavailable' ? ' Speech model unavailable — use the tiles.' : '';
  if (cloud.length === 0) return { text: `Running local engine (private, offline). Add a key for higher accuracy.${model}`, tone: 'local' };
  return { text: `${cloud.join(' + ')} active`, tone: 'cloud' };
}

/** Always-visible strip saying which engine is active. */
export function EngineBanner() {
  const { health, healthFailed } = useApp();
  const info = health ? describe(health) : null;
  const text = healthFailed ? 'Server not reachable — tiles still work offline.' : info?.text ?? 'Checking engine…';
  const tone = healthFailed ? 'bg-danger text-ink' : info?.tone === 'cloud' ? 'bg-ok text-ink' : 'bg-panel text-paper';
  return (
    <div role="status" aria-live="polite" className={`${tone} w-full px-4 py-2 text-center text-[18px] leading-snug`}>
      {text}
    </div>
  );
}
