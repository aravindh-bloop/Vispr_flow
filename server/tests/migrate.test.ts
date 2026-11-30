/** Versioned migrations: fresh database, a pre-versioning (v0.2) database, ordering and idempotence. */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { currentVersion, loadMigrations, migrate } from '../src/migrate';

const columns = (db: Database.Database, table: string) =>
  (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

describe('migrations', () => {
  it('the files are numbered without gaps', () => {
    const list = loadMigrations();
    expect(list[0]).toMatchObject({ version: 1, name: 'initial' });
    expect(list.map((m) => m.version)).toEqual(list.map((_, i) => i + 1));
  });

  it('fresh database → every table and column of the current schema, version recorded', () => {
    const db = new Database(':memory:');
    expect(migrate(db)).toEqual(loadMigrations().map((m) => m.version));
    expect(currentVersion(db)).toBe(loadMigrations().length);
    expect(columns(db, 'alerts')).toEqual(expect.arrayContaining(['lat', 'lng', 'message', 'channel', 'resolved_at']));
    expect(columns(db, 'phrases')).toContain('texts_json');
    expect(columns(db, 'utterances')).toContain('picked_rank');
    expect(migrate(db)).toEqual([]); // idempotent
  });

  it('a v0.2 database (no schema_version, older columns) is baselined without losing data', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, family_json TEXT NOT NULL DEFAULT '[]',
      languages_json TEXT NOT NULL DEFAULT '["en"]', reply_lang TEXT NOT NULL DEFAULT 'en', region TEXT, routine_json TEXT NOT NULL DEFAULT '[]',
      caregiver_name TEXT, caregiver_phone TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
      CREATE TABLE alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, profile_id INTEGER NOT NULL, phrase_text TEXT NOT NULL, status TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO profiles (name) VALUES ('Ashwin');
      INSERT INTO alerts (profile_id, phrase_text, status) VALUES (1, 'help', 'simulated');`);
    const applied = migrate(db);
    expect(applied[0]).toBe(1);
    expect(currentVersion(db)).toBe(loadMigrations().length);
    expect(columns(db, 'alerts')).toEqual(expect.arrayContaining(['lat', 'message', 'resolved_at']));
    expect(db.prepare('SELECT name FROM profiles').all()).toEqual([{ name: 'Ashwin' }]);
    expect(db.prepare('SELECT phrase_text FROM alerts').all()).toEqual([{ phrase_text: 'help' }]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'bandit_arms'").get()).toBeTruthy();
  });

  it('new files apply once, in order, each in a transaction (a failing one leaves no trace)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vispr-mig-'));
    fs.writeFileSync(path.join(dir, '001_initial.sql'), 'CREATE TABLE a (x INTEGER);');
    fs.writeFileSync(path.join(dir, '002_add_b.sql'), 'CREATE TABLE b (y INTEGER);');
    const db = new Database(':memory:');
    expect(migrate(db, loadMigrations(dir))).toEqual([1, 2]);
    fs.writeFileSync(path.join(dir, '003_broken.sql'), 'CREATE TABLE c (z INTEGER); THIS IS NOT SQL;');
    expect(() => migrate(db, loadMigrations(dir))).toThrow();
    expect(currentVersion(db)).toBe(2);
    expect(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'c'").get()).toBeUndefined();
    fs.writeFileSync(path.join(dir, '005_gap.sql'), 'SELECT 1;');
    expect(() => loadMigrations(dir)).toThrow(/without gaps/);
  });
});
