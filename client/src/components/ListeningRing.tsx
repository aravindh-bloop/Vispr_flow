import type { ReactNode } from 'react';
import { buzz } from '../haptics';

export type RingMode = 'ready' | 'armed' | 'recording' | 'busy';

const FILL: Record<RingMode, string> = {
  ready: 'bg-saffron',
  armed: 'bg-listen',
  recording: 'bg-danger',
  busy: 'bg-saffron opacity-60',
};

function MicIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="mx-auto mb-2 h-16 w-16"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3.5" />
      <path d="M8.5 21.5h7" />
    </svg>
  );
}

/** The big mic button. Colour = state (yellow ready · blue waiting for voice · red listening); grows with the voice. */
export function ListeningRing({
  mode,
  level,
  onClick,
  disabled,
  children,
}: {
  mode: RingMode;
  level: number;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const live = mode === 'recording' || mode === 'armed';
  const scale = mode === 'recording' ? 1 + Math.min(0.22, level * 2.5) : 1;
  return (
    <div className="relative flex items-center justify-center">
      {live && (
        <span
          aria-hidden
          className={`absolute inset-0 animate-ping rounded-full ${mode === 'recording' ? 'bg-danger/25' : 'bg-listen/25'}`}
        />
      )}
      <span
        aria-hidden
        className="absolute inset-[-16px] rounded-full border border-accent/30 transition-transform duration-100"
        style={{ transform: `scale(${scale})` }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          buzz();
          onClick();
        }}
        className={`relative aspect-square w-[min(76cqi,42vh)] rounded-full px-6 text-[34px] font-semibold leading-tight text-on-bright shadow-[0_0_80px_-10px_rgba(255,140,50,0.45),0_24px_60px_-16px_rgba(0,0,0,0.7)] transition-colors disabled:opacity-60 ${FILL[mode]}`}
      >
        <MicIcon />
        {children}
      </button>
    </div>
  );
}
