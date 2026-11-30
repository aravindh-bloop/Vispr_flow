/**
 * "Never crash, never blank screen": if a screen throws while rendering, show a calm fallback that keeps
 * the tiles and SOS one tap away instead of a white page.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

type State = { error: Error | null };

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // The browser console is the only log a client-side render error can reach (no telemetry by design).
    // eslint-disable-next-line no-console
    console.error('Vispr Flow screen error', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    const go = (path: string) => {
      window.location.href = path;
    };
    return (
      <div role="alert" className="flex min-h-full flex-col items-center justify-center gap-6 px-6 py-10 text-center">
        <p className="text-[36px] font-extrabold">Something went wrong on this screen.</p>
        <p className="text-[24px] opacity-80">Tiles and SOS still work.</p>
        <button
          type="button"
          onClick={() => go('/tiles')}
          className="min-h-20 w-full max-w-md rounded-3xl bg-accent px-6 text-[32px] font-bold text-on-bright"
        >
          🔲 Open tiles
        </button>
        <button
          type="button"
          onClick={() => go('/emergency')}
          className="min-h-20 w-full max-w-md rounded-3xl bg-sos px-6 text-[32px] font-bold text-white"
        >
          🆘 SOS
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-20 w-full max-w-md rounded-3xl border-2 border-paper/40 px-6 text-[28px] font-bold"
        >
          ↻ Reload
        </button>
        <p className="text-[18px] opacity-60">{this.state.error.message}</p>
      </div>
    );
  }
}
