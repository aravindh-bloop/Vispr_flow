import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { buzz } from '../haptics';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'light';
  children: ReactNode;
};

const styles = {
  primary: 'bg-saffron text-on-bright shadow-[0_10px_30px_-10px_rgba(255,130,40,0.55)]',
  secondary: 'glass text-paper',
  danger: 'bg-danger text-on-bright shadow-[0_10px_30px_-10px_rgba(255,95,82,0.5)]',
  /** Dark text on white — for use on coloured screens (e.g. the red emergency screen). */
  light: 'bg-white text-on-bright border-2 border-ink/20',
};

const BASE = ['min-h-20', 'rounded-full', 'px-8', 'py-4', 'text-[30px]', 'font-semibold', 'active:scale-[0.98]', 'disabled:opacity-50'];
/** Utility groups a caller may override; Tailwind can't resolve two classes of one group by order, so drop the base one. */
const GROUPS: [RegExp, RegExp][] = [
  [/^px-/, /^px-/],
  [/^py-/, /^py-/],
  [/^text-\[\d/, /^text-\[\d/],
  [/^min-h-/, /^min-h-/],
  [/^rounded-/, /^rounded-/],
];
function merge(extra: string): string {
  const mine = extra.split(/\s+/).filter(Boolean);
  const base = BASE.filter((b) => !GROUPS.some(([g, m]) => g.test(b) && mine.some((x) => m.test(x))));
  return [...base, ...mine].join(' ');
}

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
      className={`${styles[variant]} ${merge(className)}`}
    >
      {children}
    </button>
  );
}
