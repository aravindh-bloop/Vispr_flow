import type Database from 'better-sqlite3';
import { SqliteArmStore } from './bandit/sqlite-store.js';
import { GLOBAL_KEY } from './bandit/context.js';
import { toPhonetic } from './decoder/transliterate.js';
import { log } from './log.js';
import { DEMO_PROFILE, DEMO_VARIANTS, STARTER_PHRASES } from './starter-phrases.js';

/** Inserts the 24 starter phrases for a profile in its primary language. Returns phrase ids by key. */
export function insertStarterPhrases(db: Database.Database, profileId: number, lang: string): Record<string, number> {
  const stmt = db.prepare(
    `INSERT INTO phrases (profile_id, meaning_en, text_native, lang, category, icon, is_emergency)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const ids: Record<string, number> = {};
  for (const p of STARTER_PHRASES) {
    const native = lang === 'ta' ? p.ta : lang === 'hi' ? p.hi : null;
    ids[p.key] = Number(stmt.run(profileId, p.meaningEn, native, native ? lang : 'en', p.category, p.icon, p.isEmergency ? 1 : 0).lastInsertRowid);
  }
  return ids;
}

export type ProfileInput = {
  name: string;
  family: { name: string; relation: string }[];
  languages: string[];
  replyLang: string;
  region?: string | null;
  routine: { type: string; time: string; label?: string; name?: string }[];
  caregiverName?: string | null;
  caregiverPhone?: string | null;
};

/** New profile + its 24 starter phrases in the primary language. */
export function createProfile(db: Database.Database, p: ProfileInput): { profileId: number; phraseIds: Record<string, number> } {
  return db.transaction(() => {
    const profileId = Number(
      db
        .prepare(
          `INSERT INTO profiles (name, family_json, languages_json, reply_lang, region, routine_json, caregiver_name, caregiver_phone)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(p.name, JSON.stringify(p.family), JSON.stringify(p.languages), p.replyLang, p.region ?? null, JSON.stringify(p.routine), p.caregiverName ?? null, p.caregiverPhone ?? null)
        .lastInsertRowid,
    );
    return { profileId, phraseIds: insertStarterPhrases(db, profileId, p.languages[0] ?? 'en') };
  })();
}

/** The demo speaker "Murugan" with pre-learned slurred variants and matching bandit evidence. */
export function createDemoProfile(db: Database.Database): number {
  return db.transaction(() => {
    const { profileId, phraseIds: ids } = createProfile(db, DEMO_PROFILE);
    const addVariant = db.prepare("INSERT INTO variants (phrase_id, heard_text, phonetic, source, confirmed_count) VALUES (?, ?, ?, 'seed', ?)");
    const confirmedByPhrase = new Map<number, number>();
    for (const v of DEMO_VARIANTS) {
      addVariant.run(ids[v.key], v.heard, toPhonetic(v.heard), v.confirmed);
      confirmedByPhrase.set(ids[v.key], (confirmedByPhrase.get(ids[v.key]) ?? 0) + v.confirmed);
    }
    const arms = new SqliteArmStore(db);
    for (const [phraseId, n] of confirmedByPhrase) {
      arms.put({ profileId, phraseId, contextKey: GLOBAL_KEY, alpha: 1 + n, beta: 1, pulls: n });
      db.prepare('UPDATE phrases SET use_count = ? WHERE id = ?').run(n, phraseId);
    }
    log.info('seeded_demo_profile', { profileId, variants: DEMO_VARIANTS.length });
    return profileId;
  })();
}

/** First boot: create the demo speaker so the app is usable immediately. */
export function seedDemo(db: Database.Database): void {
  const has = db.prepare('SELECT COUNT(*) AS n FROM profiles').get() as { n: number };
  if (has.n === 0) createDemoProfile(db);
}
