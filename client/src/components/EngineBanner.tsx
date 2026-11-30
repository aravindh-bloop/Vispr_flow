import { useState } from 'react';
import type { Health, Stage, StageStatus } from '../api';
import { useApp } from '../state';

const STAGE_NAME: Record<Stage, string> = { stt: 'Speech recognition', decoder: 'Understanding', tts: 'Voice', alerts: 'Emergency alerts' };

/** Short per-stage label: "Wispr Flow speech recognition active", "local decoder", "Piper voice". */
const LABEL: Record<string, string> = {
  'wispr-flow': 'Wispr Flow speech recognition active',
  'local-whisper': 'local speech recognition',
  hybrid: 'AI decoder active',
  phonetic: 'local decoder',
  sarvam: 'Sarvam voice active',
  piper: 'Piper voice',
  browser: 'browser voice',
  sms: 'SMS alerts active',
  'whatsapp-link': 'WhatsApp alerts',
};

export type BannerInfo = { text: string; tone: 'local' | 'cloud' | 'warn' };

/** The one-line banner text for the current engines (pure; unit-tested). */
export function describeEngines(h: Health): BannerInfo {
  const stages = h.stages;
  const failing = stages ? Object.values(stages).find((s) => s.fallback) : undefined;
  if (failing?.fallback) return { text: failing.fallback.message, tone: 'warn' };
  const model =
    h.localStt === 'unavailable' && h.engines.stt === 'local' ? ' Local speech model unavailable — Quick phrases still work.' : '';
  const anyCloud = stages
    ? Object.values(stages).some((s) => s.cloud)
    : h.engines.stt === 'wispr' || h.engines.decoder === 'hybrid' || h.engines.tts === 'sarvam';
  if (!anyCloud) return { text: `No API keys found — running on Vispr Flow's local engine (private, offline).${model}`, tone: 'local' };
  const parts = stages
    ? (['stt', 'decoder', 'tts'] as Stage[]).map((k) => LABEL[stages[k].engine] ?? stages[k].engine)
    : [LABEL[h.engines.stt === 'wispr' ? 'wispr-flow' : 'local-whisper'], LABEL[h.engines.decoder], LABEL[h.engines.tts]];
  return { text: `${parts.join(' · ')}${model}`, tone: 'cloud' };
}

function StageRow({ stage, s }: { stage: Stage; s: StageStatus }) {
  return (
    <li className="flex flex-col py-1">
      <span className="font-bold">
        {STAGE_NAME[stage]}: {LABEL[s.engine]?.replace(/ active$/, '') ?? s.engine} {s.cloud ? '(cloud)' : '(local)'}
      </span>
      <span className="text-[15px] opacity-80">{s.reason}</span>
      {s.fallback && (
        <span className="text-[15px] font-bold">
          {s.fallback.message} ({s.fallback.reason})
        </span>
      )}
    </li>
  );
}

/** Always-visible strip saying which engine is active. Tap → each stage, the engine in use, and why. */
export function EngineBanner() {
  const { health, healthFailed, online } = useApp();
  const [open, setOpen] = useState(false);
  const info = health ? describeEngines(health) : null;
  const offline = !online || healthFailed;
  const text = offline ? 'Offline — Quick phrases and SOS still work' : (info?.text ?? 'Checking engine…');
  const tone =
    offline || info?.tone === 'warn'
      ? 'bg-warn text-on-bright font-bold'
      : info?.tone === 'cloud'
        ? 'bg-ok text-on-bright'
        : 'bg-panel text-paper';
  const stages = health?.stages;
  return (
    <div role="status" aria-live="polite" className={`${tone} w-full text-[16px] leading-snug`}>
      <button type="button" className="w-full px-4 py-2 text-center" aria-expanded={open} onClick={() => stages && setOpen((v) => !v)}>
        {text}{' '}
        {stages && (
          <span aria-hidden className="opacity-70">
            {open ? '▴' : 'ⓘ'}
          </span>
        )}
      </button>
      {open && stages && (
        <ul className="px-4 pb-2 text-left">
          {(Object.keys(stages) as Stage[]).map((k) => (
            <StageRow key={k} stage={k} s={stages[k]} />
          ))}
        </ul>
      )}
    </div>
  );
}
