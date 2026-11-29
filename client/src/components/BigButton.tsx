import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { buzz } from '../haptics';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'light';
  children: ReactNode;
};

const styles = {
  primary: 'bg-accent text-ink',
  secondary: 'bg-panel text-paper border-2 border-paper/40',
  danger: 'bg-danger text-ink',
  /** Dark text on white — for use on coloured screens (e.g. the red emergency screen). */
  light: 'bg-white text-ink border-2 border-ink/20',
};

/** Large touch target (>= 80 px tall) with haptic feedback on tap. */
export function BigButton({ variant = 'primary', className = '', onClick, children, ...rest }: Props) {
  return (
    <button
      type="button"
      {...rest}
      onClick={(e) => {
        buzz();
        onClick?.(e);
      }}
      className={`${styles[variant]} min-h-20 rounded-3xl px-8 py-4 text-[32px] font-bold active:scale-[0.98] disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}
