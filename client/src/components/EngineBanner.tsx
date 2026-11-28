import { useEffect, useState } from 'react';
import { api, type Health } from '../api';

function describe(h: Health): { text: string; tone: 'local' | 'cloud' | 'mixed' } {
  const { stt, decoder, tts } = h.engines;
  const cloud = [stt === 'wispr' && 'Wispr Flow', decoder === 'hybrid' && 'AI decoder', tts === 'sarvam' && 'Sarvam voice'].filter(
    Boolean,
  ) as string[];
  if (cloud.length === 0) {
    const model = h.localStt === 'unavailable' ? ' Speech model unavailable — use the tiles.' : '';
    return { text: `Running local engine (private, offline). Add a key for higher accuracy.${model}`, tone: 'local' };
  }
  return { text: `${cloud.join(' + ')} active`, tone: cloud.length === 3 ? 'cloud' : 'mixed' };
}

export function EngineBanner() {
  const [health, setHealth] = useState<Health | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.health().then(setHealth).catch(() => setFailed(true));
  }, []);

  const info = health ? describe(health) : null;
  const text = failed ? 'Server not reachable — tiles still work offline.' : info?.text ?? 'Checking engine…';
  const tone = failed ? 'bg-danger text-ink' : info?.tone === 'local' ? 'bg-panel text-paper' : 'bg-ok text-ink';

  return (
    <div role="status" aria-live="polite" className={`${tone} w-full px-4 py-2 text-center text-[18px] leading-snug`}>
      {text}
    </div>
  );
}
