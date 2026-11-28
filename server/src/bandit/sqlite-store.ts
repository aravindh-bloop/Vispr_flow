import type Database from 'better-sqlite3';
import type { Arm, ArmStore } from './store.js';

type ArmRow = { profile_id: number; phrase_id: number; context_key: string; alpha: number; beta: number; pulls: number };

export class SqliteArmStore implements ArmStore {
  private getStmt;
  private putStmt;
  constructor(db: Database.Database) {
    this.getStmt = db.prepare('SELECT * FROM bandit_arms WHERE profile_id = ? AND phrase_id = ? AND context_key = ?');
    this.putStmt = db.prepare(
      `INSERT INTO bandit_arms (profile_id, phrase_id, context_key, alpha, beta, pulls, updated_at)
       VALUES (@profileId, @phraseId, @contextKey, @alpha, @beta, @pulls, datetime('now'))
       ON CONFLICT (profile_id, phrase_id, context_key)
       DO UPDATE SET alpha = excluded.alpha, beta = excluded.beta, pulls = excluded.pulls, updated_at = excluded.updated_at`,
    );
  }
  get(profileId: number, phraseId: number, contextKey: string): Arm | undefined {
    const r = this.getStmt.get(profileId, phraseId, contextKey) as ArmRow | undefined;
    return r && { profileId: r.profile_id, phraseId: r.phrase_id, contextKey: r.context_key, alpha: r.alpha, beta: r.beta, pulls: r.pulls };
  }
  put(arm: Arm): void {
    this.putStmt.run(arm);
  }
}
