/**
 * Versioned database migrations. Each change to the schema is a numbered SQL file in server/migrations
 * (001_initial.sql, 002_….sql). Pending files run in order, each in its own transaction, and are recorded in
 * schema_version. Applied files are never edited.
 *
 * Databases created before versioning (v0.2: tables exist, no schema_version) are baselined once: the old
 * additive column changes are applied if missing, then version 1 is recorded without re-running 001.
 */
import type Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { log } from './log.js';

export type Migration = { version: number; name: string; sql: string };

/** server/migrations, from src/ (tsx, tests) or dist/ (production). */
export const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');

/** Reads NNN_name.sql files, sorted by version; rejects gaps and duplicates. */
export function loadMigrations(dir = MIGRATIONS_DIR): Migration[] {
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort();
  const list = files.map((f) => ({
    version: Number(f.slice(0, 3)),
    name: f.slice(4, -4),
    sql: fs.readFileSync(path.join(dir, f), 'utf8'),
  }));
  list.forEach((m, i) => {
    if (m.version !== i + 1) throw new Error(`migrations must be numbered 001, 002, … without gaps (found ${files[i]})`);
  });
  return list;
}

/** Column changes made by v0.2's ad-hoc migrations; a legacy database may lack some of them. */
const LEGACY_COLUMNS: { table: string; column: string; ddl: string }[] = [
  { table: 'alerts', column: 'lat', ddl: 'ALTER TABLE alerts ADD COLUMN lat REAL' },
  { table: 'alerts', column: 'lng', ddl: 'ALTER TABLE alerts ADD COLUMN lng REAL' },
  { table: 'alerts', column: 'accuracy_m', ddl: 'ALTER TABLE alerts ADD COLUMN accuracy_m REAL' },
  { table: 'alerts', column: 'message', ddl: 'ALTER TABLE alerts ADD COLUMN message TEXT' },
  { table: 'alerts', column: 'channel', ddl: 'ALTER TABLE alerts ADD COLUMN channel TEXT' },
  { table: 'alerts', column: 'error', ddl: 'ALTER TABLE alerts ADD COLUMN error TEXT' },
  { table: 'alerts', column: 'resolved_at', ddl: 'ALTER TABLE alerts ADD COLUMN resolved_at TEXT' },
  { table: 'phrases', column: 'texts_json', ddl: 'ALTER TABLE phrases ADD COLUMN texts_json TEXT' },
  { table: 'utterances', column: 'picked_rank', ddl: 'ALTER TABLE utterances ADD COLUMN picked_rank INTEGER' },
];

const hasTable = (db: Database.Database, name: string) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

/** Brings a pre-versioning database to the state of 001_initial (tables are created IF NOT EXISTS). */
function baselineLegacy(db: Database.Database, initial: Migration): void {
  db.exec(initial.sql);
  for (const m of LEGACY_COLUMNS) {
    const cols = db.prepare(`PRAGMA table_info(${m.table})`).all() as { name: string }[];
    if (!cols.some((c) => c.name === m.column)) db.exec(m.ddl);
  }
}

export function currentVersion(db: Database.Database): number {
  if (!hasTable(db, 'schema_version')) return 0;
  return (db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM schema_version').get() as { v: number }).v;
}

/** Applies pending migrations. Returns the versions applied in this call. */
export function migrate(db: Database.Database, migrations: Migration[] = loadMigrations()): number[] {
  const legacy = !hasTable(db, 'schema_version') && hasTable(db, 'profiles');
  db.exec(`CREATE TABLE IF NOT EXISTS schema_version (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  const record = db.prepare('INSERT INTO schema_version (version, name) VALUES (?, ?)');
  const applied: number[] = [];
  if (legacy && migrations[0]) {
    db.transaction(() => {
      baselineLegacy(db, migrations[0]);
      record.run(1, `${migrations[0].name} (baseline of a v0.2 database)`);
    })();
    applied.push(1);
  }
  const from = currentVersion(db);
  for (const m of migrations.filter((x) => x.version > from)) {
    db.transaction(() => {
      db.exec(m.sql);
      record.run(m.version, m.name);
    })();
    applied.push(m.version);
  }
  if (applied.length) log.info('db_migrated', { applied, version: currentVersion(db), legacyBaseline: legacy });
  return applied;
}
