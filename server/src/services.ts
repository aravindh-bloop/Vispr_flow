/** Process-wide singletons wiring the storage-agnostic core to SQLite. */
import { SqliteArmStore } from './bandit/sqlite-store.js';
import { config } from './config.js';
import { parseHHMM } from './decoder/context.js';
import { SqliteRepo } from './decoder/sqlite-repo.js';
import { db } from './db.js';
import { seedDemo } from './seed.js';

seedDemo(db);

export const repo = new SqliteRepo(db);
export const arms = new SqliteArmStore(db);

/** Speaker's local minutes since midnight: client-supplied "HH:MM" if valid, else now in APP_TIMEZONE. */
export function localMinutes(clientTime?: unknown): number {
  if (typeof clientTime === 'string') {
    const m = parseHHMM(clientTime);
    if (m !== undefined) return m;
  }
  const [h, min] = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date())
    .split(':')
    .map(Number);
  return h * 60 + min;
}
