import type Database from 'better-sqlite3';
import { SqliteArmStore } from './bandit/sqlite-store.js';
import { GLOBAL_KEY } from './bandit/context.js';
import { mulberry32 } from './bandit/rng.js';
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
    ids[p.key] = Number(
      stmt.run(profileId, p.meaningEn, native, native ? lang : 'en', p.category, p.icon, p.isEmergency ? 1 : 0).lastInsertRowid,
    );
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
        .run(
          p.name,
          JSON.stringify(p.family),
          JSON.stringify(p.languages),
          p.replyLang,
          p.region ?? null,
          JSON.stringify(p.routine),
          p.caregiverName ?? null,
          p.caregiverPhone ?? null,
        ).lastInsertRowid,
    );
    return { profileId, phraseIds: insertStarterPhrases(db, profileId, p.languages[0] ?? 'en') };
  })();
}

/** The demo speaker "Murugan" with pre-learned slurred variants and matching bandit evidence. */
export function createDemoProfile(db: Database.Database): number {
  return db.transaction(() => {
    const { profileId, phraseIds: ids } = createProfile(db, DEMO_PROFILE);
    const addVariant = db.prepare(
      "INSERT INTO variants (phrase_id, heard_text, phonetic, source, confirmed_count) VALUES (?, ?, ?, 'seed', ?)",
    );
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
    const history = insertDemoHistory(db, profileId, ids);
    log.info('seeded_demo_profile', { profileId, variants: DEMO_VARIANTS.length, syntheticHistory: history });
    return profileId;
  })();
}

/**
 * SYNTHETIC demo history — not real usage. Gives the demo speaker ~10 days of past spoken attempts so the
 * Progress screen has a trend to show. Every row is tagged engine_stt/engine_decoder = 'demo-history'
 * (see README → Demo data). Deterministic (seeded RNG); first-try success rises from ~35% to ~75%.
 */
export const DEMO_HISTORY = {
  DAYS: 10,
  SEED: 2026,
  START_RATE: 0.35,
  END_RATE: 0.75,
  MIN_PER_DAY: 7,
  MAX_PER_DAY: 14,
  TAG: 'demo-history',
} as const;

export function insertDemoHistory(db: Database.Database, profileId: number, phraseIds: Record<string, number>, now = Date.now()): number {
  const rng = mulberry32(DEMO_HISTORY.SEED);
  const stmt = db.prepare(
    `INSERT INTO utterances (profile_id, heard_text, engine_stt, engine_decoder, top_phrase_id, confidence, outcome, picked_rank, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  let n = 0;
  for (let daysAgo = DEMO_HISTORY.DAYS; daysAgo >= 1; daysAgo--) {
    const progress = (DEMO_HISTORY.DAYS - daysAgo) / (DEMO_HISTORY.DAYS - 1);
    const rate = DEMO_HISTORY.START_RATE + (DEMO_HISTORY.END_RATE - DEMO_HISTORY.START_RATE) * progress;
    const count = DEMO_HISTORY.MIN_PER_DAY + Math.floor(rng() * (DEMO_HISTORY.MAX_PER_DAY - DEMO_HISTORY.MIN_PER_DAY + 1));
    for (let i = 0; i < count; i++) {
      const v = DEMO_VARIANTS[Math.floor(rng() * DEMO_VARIANTS.length)];
      const ok = rng() < rate;
      const r = rng();
      const [outcome, rank, conf] = ok
        ? r < 0.5
          ? ['spoken_auto', null, 0.8 + rng() * 0.15]
          : r < 0.8
            ? ['confirmed', 1, 0.8 + rng() * 0.15]
            : ['picked', 1, 0.55 + rng() * 0.24]
        : r < 0.4
          ? ['picked', 2 + Math.floor(rng() * 2), 0.5 + rng() * 0.25]
          : r < 0.7
            ? ['rejected', null, 0.8 + rng() * 0.1]
            : ['retry', null, rng() * 0.45];
      // Daytime in India (UTC+5:30): 08:00–20:00 local ≈ 02:30–14:30 UTC.
      const at = new Date(now - daysAgo * 86_400_000);
      at.setUTCHours(2, 30 + Math.floor(rng() * 12 * 60), 0, 0);
      stmt.run(
        profileId,
        v.heard,
        DEMO_HISTORY.TAG,
        DEMO_HISTORY.TAG,
        phraseIds[v.key],
        Math.round(conf * 1000) / 1000,
        outcome,
        rank,
        at.toISOString().replace('T', ' ').slice(0, 19),
      );
      n++;
    }
  }
  return n;
}

/** First boot: create the demo speaker so the app is usable immediately. */
export function seedDemo(db: Database.Database): void {
  const has = db.prepare('SELECT COUNT(*) AS n FROM profiles').get() as { n: number };
  if (has.n === 0) createDemoProfile(db);
}
