import { useEffect } from 'react';

export function Toast({ text, onDone, ms = 4500 }: { text: string | null; onDone: () => void; ms?: number }) {
  useEffect(() => {
    if (!text) return;
    const id = setTimeout(onDone, ms);
    return () => clearTimeout(id);
  }, [text, onDone, ms]);
  if (!text) return null;
  return (
    <div
      role="status"
      aria-live="assertive"
      className="fixed inset-x-4 bottom-6 z-50 mx-auto max-w-xl rounded-3xl bg-ok px-6 py-4 text-center text-[28px] font-bold text-on-bright shadow-2xl"
    >
      {text}
    </div>
  );
}
