import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { log } from './log.js';
import { migrate } from './migrate.js';

/** Use DATA_DIR if writable, otherwise fall back to ./data so local dev never crashes. */
function resolveDataDir(): string {
  for (const dir of [config.dataDir, path.resolve('data')]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      log.warn('data_dir_unwritable', { dir });
    }
  }
  return ':memory:';
}

function open(): Database.Database {
  const dir = resolveDataDir();
  const file = dir === ':memory:' ? ':memory:' : path.join(dir, 'vispr.db');
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  log.info('db_ready', { file });
  return db;
}

export const db = open();
