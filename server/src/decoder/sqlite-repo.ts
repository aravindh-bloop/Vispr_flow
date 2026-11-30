import type Database from 'better-sqlite3';
import type {
  BanditEvent,
  NewPhrase,
  Outcome,
  PhraseRecord,
  ProfileRecord,
  Repo,
  RoutineItem,
  UtteranceRecord,
  VariantRecord,
} from './types.js';

type PhraseRow = {
  id: number;
  profile_id: number;
  meaning_en: string;
  text_native: string | null;
  lang: string;
  category: string | null;
  icon: string | null;
  is_emergency: number;
  use_count: number;
  weight: number;
  texts_json: string | null;
};
type VariantRow = {
  id: number;
  phrase_id: number;
  heard_text: string;
  phonetic: string;
  source: string;
  confirmed_count: number;
  rejected_count: number;
};
type ProfileRow = {
  id: number;
  name: string;
  family_json: string;
  languages_json: string;
  reply_lang: string;
  region: string | null;
  routine_json: string;
};
type UtteranceRow = {
  id: number;
  profile_id: number;
  heard_text: string;
  engine_stt: string | null;
  engine_decoder: string;
  top_phrase_id: number | null;
  confidence: number;
  outcome: Outcome | null;
};
type EventRow = {
  profile_id: number;
  utterance_id: number;
  phrase_id: number;
  context_key: string;
  sampled_theta: number;
  rank_shown: number;
  reward: number | null;
};

function json<T>(s: string, fallback: T): T {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export class SqliteRepo implements Repo {
  constructor(private db: Database.Database) {}

  getProfile(id: number): ProfileRecord | undefined {
    const r = this.db
      .prepare('SELECT id, name, family_json, languages_json, reply_lang, region, routine_json FROM profiles WHERE id = ?')
      .get(id) as ProfileRow | undefined;
    return (
      r && {
        id: r.id,
        name: r.name,
        family: json(r.family_json, []),
        region: r.region,
        languages: json(r.languages_json, ['en']),
        replyLang: r.reply_lang,
        routine: json<RoutineItem[]>(r.routine_json, []),
      }
    );
  }
  defaultProfileId(): number | undefined {
    return (this.db.prepare('SELECT id FROM profiles ORDER BY id LIMIT 1').get() as { id: number } | undefined)?.id;
  }
  listPhrases(profileId: number): PhraseRecord[] {
    const phrases = this.db.prepare('SELECT * FROM phrases WHERE profile_id = ? ORDER BY id').all(profileId) as PhraseRow[];
    const variants = this.db
      .prepare('SELECT v.* FROM variants v JOIN phrases p ON p.id = v.phrase_id WHERE p.profile_id = ?')
      .all(profileId) as VariantRow[];
    const byPhrase = new Map<number, VariantRecord[]>();
    for (const v of variants) {
      const list = byPhrase.get(v.phrase_id) ?? [];
      list.push({
        id: v.id,
        phraseId: v.phrase_id,
        heardText: v.heard_text,
        phonetic: v.phonetic,
        source: v.source,
        confirmedCount: v.confirmed_count,
        rejectedCount: v.rejected_count,
      });
      byPhrase.set(v.phrase_id, list);
    }
    return phrases.map((p) => ({
      id: p.id,
      profileId: p.profile_id,
      meaningEn: p.meaning_en,
      textNative: p.text_native,
      lang: p.lang,
      category: p.category,
      icon: p.icon,
      isEmergency: Boolean(p.is_emergency),
      useCount: p.use_count,
      weight: p.weight,
      variants: byPhrase.get(p.id) ?? [],
      translations: json<{ ta?: string; hi?: string }>(p.texts_json ?? '{}', {}),
    }));
  }
  createPhrase(p: NewPhrase): number {
    return Number(
      this.db
        .prepare(
          `INSERT INTO phrases (profile_id, meaning_en, text_native, lang, category, icon, is_emergency, use_count, texts_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          p.profileId,
          p.meaningEn,
          p.textNative,
          p.lang,
          p.category,
          p.icon,
          p.isEmergency ? 1 : 0,
          p.useCount ?? 0,
          p.translations ? JSON.stringify(p.translations) : null,
        ).lastInsertRowid,
    );
  }
  addVariant(phraseId: number, heardText: string, phonetic: string, source: string, confirmedCount: number): number {
    return Number(
      this.db
        .prepare('INSERT INTO variants (phrase_id, heard_text, phonetic, source, confirmed_count) VALUES (?, ?, ?, ?, ?)')
        .run(phraseId, heardText, phonetic, source, confirmedCount).lastInsertRowid,
    );
  }
  updateVariant(id: number, patch: { confirmedCount?: number; rejectedCount?: number }): void {
    if (patch.confirmedCount !== undefined)
      this.db.prepare('UPDATE variants SET confirmed_count = ? WHERE id = ?').run(patch.confirmedCount, id);
    if (patch.rejectedCount !== undefined)
      this.db.prepare('UPDATE variants SET rejected_count = ? WHERE id = ?').run(patch.rejectedCount, id);
  }
  deleteVariant(id: number): void {
    this.db.prepare('DELETE FROM variants WHERE id = ?').run(id);
  }
  bumpUseCount(phraseId: number): void {
    this.db.prepare('UPDATE phrases SET use_count = use_count + 1 WHERE id = ?').run(phraseId);
  }
  setPhraseWeight(phraseId: number, weight: number): void {
    this.db.prepare('UPDATE phrases SET weight = ? WHERE id = ?').run(weight, phraseId);
  }
  lastListenerTurn(sessionId: string): string | undefined {
    return (
      this.db
        .prepare("SELECT text FROM conversation_turns WHERE session_id = ? AND role = 'listener' ORDER BY id DESC LIMIT 1")
        .get(sessionId) as { text: string } | undefined
    )?.text;
  }
  recentTurns(sessionId: string, limit: number): { role: 'speaker' | 'listener'; text: string }[] {
    return (
      this.db.prepare('SELECT role, text FROM conversation_turns WHERE session_id = ? ORDER BY id DESC LIMIT ?').all(sessionId, limit) as {
        role: 'speaker' | 'listener';
        text: string;
      }[]
    ).reverse();
  }
  recentConfirmedPairs(profileId: number, limit: number): { heardText: string; phraseId: number; meaningEn: string }[] {
    return (
      this.db
        .prepare(
          `SELECT v.heard_text, v.phrase_id, p.meaning_en FROM variants v JOIN phrases p ON p.id = v.phrase_id
           WHERE p.profile_id = ? AND v.confirmed_count > 0 ORDER BY v.id DESC LIMIT ?`,
        )
        .all(profileId, limit) as { heard_text: string; phrase_id: number; meaning_en: string }[]
    ).map((r) => ({ heardText: r.heard_text, phraseId: r.phrase_id, meaningEn: r.meaning_en }));
  }
  createUtterance(u: Omit<UtteranceRecord, 'id' | 'outcome'>): number {
    return Number(
      this.db
        .prepare(
          `INSERT INTO utterances (profile_id, heard_text, engine_stt, engine_decoder, top_phrase_id, confidence)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(u.profileId, u.heardText, u.engineStt, u.engineDecoder, u.topPhraseId, u.confidence).lastInsertRowid,
    );
  }
  getUtterance(id: number): UtteranceRecord | undefined {
    const r = this.db.prepare('SELECT * FROM utterances WHERE id = ?').get(id) as UtteranceRow | undefined;
    return (
      r && {
        id: r.id,
        profileId: r.profile_id,
        heardText: r.heard_text ?? '',
        engineStt: r.engine_stt,
        engineDecoder: r.engine_decoder,
        topPhraseId: r.top_phrase_id,
        confidence: r.confidence,
        outcome: r.outcome,
      }
    );
  }
  recentUtterances(profileId: number, limit: number): UtteranceRecord[] {
    return (
      this.db.prepare('SELECT * FROM utterances WHERE profile_id = ? ORDER BY id DESC LIMIT ?').all(profileId, limit) as UtteranceRow[]
    ).map((r) => ({
      id: r.id,
      profileId: r.profile_id,
      heardText: r.heard_text ?? '',
      engineStt: r.engine_stt,
      engineDecoder: r.engine_decoder,
      topPhraseId: r.top_phrase_id,
      confidence: r.confidence,
      outcome: r.outcome,
    }));
  }
  setUtteranceOutcome(id: number, outcome: Outcome, pickedRank: number | null = null): void {
    this.db.prepare('UPDATE utterances SET outcome = ?, picked_rank = ? WHERE id = ?').run(outcome, pickedRank, id);
  }
  addBanditEvents(events: BanditEvent[]): void {
    const stmt = this.db.prepare(
      `INSERT INTO bandit_events (profile_id, utterance_id, phrase_id, context_key, sampled_theta, rank_shown, reward, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
    );
    this.db.transaction(() => {
      for (const e of events) stmt.run(e.profileId, e.utteranceId, e.phraseId, e.contextKey, e.sampledTheta, e.rankShown, e.reward);
    })();
  }
  getBanditEvents(utteranceId: number): BanditEvent[] {
    return (this.db.prepare('SELECT * FROM bandit_events WHERE utterance_id = ? ORDER BY rank_shown').all(utteranceId) as EventRow[]).map(
      (e) => ({
        profileId: e.profile_id,
        utteranceId: e.utterance_id,
        phraseId: e.phrase_id,
        contextKey: e.context_key,
        sampledTheta: e.sampled_theta,
        rankShown: e.rank_shown,
        reward: e.reward,
      }),
    );
  }
  setBanditReward(utteranceId: number, phraseId: number, reward: number): void {
    this.db.prepare('UPDATE bandit_events SET reward = ? WHERE utterance_id = ? AND phrase_id = ?').run(reward, utteranceId, phraseId);
  }
}
