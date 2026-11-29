import type { ReactNode } from 'react';
import { buzz } from '../haptics';

/** The half-screen mic button; pulses and grows with the voice level while listening. */
export function ListeningRing({ active, level, onClick, disabled, children }: { active: boolean; level: number; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  const scale = active ? 1 + Math.min(0.25, level * 2.5) : 1;
  return (
    <div className="relative flex items-center justify-center">
      {active && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-accent/30" />}
      <span aria-hidden className="absolute inset-0 rounded-full bg-accent/20 transition-transform duration-100" style={{ transform: `scale(${scale})` }} />
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          buzz();
          onClick();
        }}
        className={`relative aspect-square w-[min(80vw,46vh)] rounded-full text-[40px] font-extrabold leading-tight shadow-2xl disabled:opacity-50 ${
          active ? 'bg-danger text-ink' : 'bg-accent text-ink'
        }`}
      >
        {children}
      </button>
    </div>
  );
}
