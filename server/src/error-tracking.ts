/**
 * Optional error tracking. With SENTRY_DSN set, unhandled server errors are sent to Sentry (no request bodies,
 * no personal data: speech and phrases stay on the server). Without it this module does nothing and the SDK is
 * never loaded.
 */
import { VERSION, config } from './config.js';
import { log } from './log.js';

type SentryLike = { captureException: (err: unknown, ctx?: { tags?: Record<string, string> }) => string };
let sentry: SentryLike | null = null;

export async function initErrorTracking(): Promise<void> {
  if (!config.sentryDsn) return;
  try {
    const Sentry = await import('@sentry/node');
    Sentry.init({
      dsn: config.sentryDsn,
      environment: config.sentryEnvironment,
      release: `vispr-flow@${VERSION}`,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      // Never send what the speaker said: drop request bodies, query strings and cookies.
      beforeSend(event) {
        if (event.request) {
          delete event.request.data;
          delete event.request.query_string;
          delete event.request.cookies;
        }
        return event;
      },
    });
    sentry = Sentry;
    log.info('error_tracking', { provider: 'sentry', environment: config.sentryEnvironment });
  } catch (err) {
    log.warn('error_tracking_failed', { reason: err instanceof Error ? err.message : String(err) });
  }
}

/** Reports an unexpected error (no-op without SENTRY_DSN). */
export function captureError(err: unknown, tags: Record<string, string> = {}): void {
  sentry?.captureException(err, { tags });
}
