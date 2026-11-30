/**
 * Structured logging: one JSON object per line on stdout (warn/error on stderr), with a level, an event name,
 * the request ID of the request being handled (if any) and any fields. LOG_LEVEL filters (default info).
 */
import { config } from './config.js';
import { currentRequestId } from './http/context.js';

export type Level = 'debug' | 'info' | 'warn' | 'error';
type Fields = Record<string, unknown>;

const RANK: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** Sink for log lines (replaceable in tests). */
export const sink = {
  write(level: Level, line: string): void {
    (level === 'warn' || level === 'error' ? process.stderr : process.stdout).write(`${line}\n`);
  },
};

function emit(level: Level, event: string, fields: Fields = {}): void {
  if (RANK[level] < RANK[config.logLevel]) return;
  const requestId = currentRequestId();
  sink.write(level, JSON.stringify({ t: new Date().toISOString(), level, event, ...(requestId ? { requestId } : {}), ...fields }));
}

export const log = {
  debug: (event: string, fields?: Fields) => emit('debug', event, fields),
  info: (event: string, fields?: Fields) => emit('info', event, fields),
  warn: (event: string, fields?: Fields) => emit('warn', event, fields),
  error: (event: string, fields?: Fields) => emit('error', event, fields),
};
