import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../http/admin.js';
import { limits } from '../http/security.js';
import { audioUpload } from '../http/upload.js';
import { sendAudioError } from '../http/stt-errors.js';
import type { PhraseRecord } from '../decoder/types.js';
import { body, Id, IdParam, OptId, OptLang, params, ProfileLang, query, text } from '../http/validate.js';
import { applyReward } from '../bandit/update.js';
import { GLOBAL_KEY } from '../bandit/context.js';
import { WavError } from '../audio/wav.js';
import { db } from '../db.js';
import { learnVariant } from '../learning.js';
import { log } from '../log.js';
import { textsFor } from '../phrase-texts.js';
import { createDemoProfile, createProfile, type ProfileInput } from '../seed.js';
import { arms, repo } from '../services.js';
import { describeDraft, parseProfileSpeech } from '../setup-parser.js';
import { parseProfileWithLlm } from '../setup-llm.js';
import { engines } from '../config.js';
import { translate } from '../translate.js';
import { buildSttContext } from '../stt/context.js';
import { transcribe } from '../stt/index.js';
import { SttError } from '../stt/types.js';
import { decode } from '../decoder/phonetic.js';
import { toPhonetic } from '../decoder/transliterate.js';
import { evidenceOf } from '../decoder/phonetic.js';
import { BACKUP_FORMAT, BACKUP_VERSION, parseBackup, type Backup } from '../backup.js';

const ICON_MAX = 8; // one emoji (may be several code units)
const blank = (v: unknown) => (v === '' ? null : v);

const ProfileBody = z.object({
  id: OptId,
  name: text(80).min(1, 'name is required'),
  languages: z.array(ProfileLang).max(6).optional(),
  replyLang: OptLang,
  family: z
    .array(z.object({ name: text(60), relation: text(40).optional() }))
    .max(20)
    .optional(),
  routine: z
    .array(
      z.object({
        type: z.enum(['meal', 'medicine']),
        time: z.string().regex(/^\d{2}:\d{2}$/),
        label: text(60).optional(),
        name: text(60).optional(),
      }),
    )
    .max(20)
    .optional(),
  region: z.preprocess(blank, text(80).nullish()),
  caregiverName: z.preprocess(blank, text(60).nullish()),
  caregiverPhone: z.preprocess(
    blank,
    z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d\s()-]*$/, 'digits, spaces, +, -, ( ) only')
      .nullish(),
  ),
});
type ProfileBodyT = z.infer<typeof ProfileBody>;

const Texts = z.object({ ta: text(200).optional(), hi: text(200).optional() });
const PhraseBody = z.object({
  profileId: Id,
  meaningEn: text(200).min(1),
  texts: Texts.optional(),
  textNative: text(200).optional(),
  icon: z.string().trim().max(ICON_MAX).optional(),
  category: text(30).optional(),
});
const PhrasePatch = PhraseBody.omit({ profileId: true, category: true }).partial();
const ParseBody = z.object({ text: z.string().max(2000).default('') });
const RecordBody = z.object({ lang: OptLang });
const YesNoBody = z.object({ profileId: OptId });

type ProfileRow = {
  id: number;
  name: string;
  family_json: string;
  languages_json: string;
  reply_lang: string;
  region: string | null;
  routine_json: string;
  caregiver_name: string | null;
  caregiver_phone: string | null;
  created_at: string;
};

function json<T>(s: string | null, fallback: T): T {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
}

function toApi(r: ProfileRow) {
  return {
    id: r.id,
    name: r.name,
    family: json(r.family_json, []),
    languages: json<string[]>(r.languages_json, ['en']),
    replyLang: r.reply_lang,
    region: r.region,
    routine: json(r.routine_json, []),
    caregiverName: r.caregiver_name,
    caregiverPhone: r.caregiver_phone,
    createdAt: r.created_at,
  };
}

function getProfileRow(id: number): ProfileRow | undefined {
  return db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as ProfileRow | undefined;
}

/** Normalises a validated profile body: defaults for languages, reply language and caregiver. */
function toInput(b: ProfileBodyT): ProfileInput {
  const family = (b.family ?? []).filter((f) => f.name).map((f) => ({ name: f.name, relation: f.relation || 'family' }));
  const langs = b.languages?.length ? b.languages : ['en'];
  const replyLang = b.replyLang ?? langs.find((l) => l === 'ta' || l === 'hi' || l === 'en') ?? 'en';
  return {
    name: b.name,
    family,
    languages: langs,
    replyLang,
    routine: b.routine ?? [],
    region: b.region ?? null,
    caregiverName: b.caregiverName || family[0]?.name || null,
    caregiverPhone: b.caregiverPhone || null,
  };
}

/** Reads a profile row that must exist (just inserted or checked). */
function mustGetProfile(id: number): ProfileRow {
  const row = getProfileRow(id);
  if (!row) throw new Error(`profile ${id} vanished`);
  return row;
}

export const profileRouter = Router();

profileRouter.get('/profiles', (_req, res) => {
  const rows = db.prepare('SELECT * FROM profiles ORDER BY id').all() as ProfileRow[];
  res.json({ ok: true, profiles: rows.map(toApi) });
});

/** GET /api/profile?id= — defaults to the first profile. */
profileRouter.get('/profile', (req, res) => {
  const q = query(z.object({ id: OptId }), req, res);
  if (!q) return;
  const id = q.id ?? repo.defaultProfileId();
  const row = id ? getProfileRow(id) : undefined;
  if (!row) return res.status(404).json({ ok: false, error: 'no_profile' });
  res.json({ ok: true, profile: toApi(row) });
});

/** POST /api/profile — create (with starter phrases) or update when `id` is given. */
profileRouter.post('/profile', limits.setup, (req, res) => {
  const b = body(ProfileBody, req, res);
  if (!b) return;
  const input = toInput(b);
  const id = b.id;
  if (id) {
    if (!getProfileRow(id)) return res.status(404).json({ ok: false, error: 'no_profile' });
    db.prepare(
      `UPDATE profiles SET name = ?, family_json = ?, languages_json = ?, reply_lang = ?, region = ?, routine_json = ?, caregiver_name = ?, caregiver_phone = ?
       WHERE id = ?`,
    ).run(
      input.name,
      JSON.stringify(input.family),
      JSON.stringify(input.languages),
      input.replyLang,
      input.region,
      JSON.stringify(input.routine),
      input.caregiverName,
      input.caregiverPhone,
      id,
    );
    return res.json({ ok: true, profile: toApi(mustGetProfile(id)) });
  }
  const { profileId } = createProfile(db, input);
  log.info('profile_created', { profileId, languages: input.languages });
  res.json({ ok: true, profile: toApi(mustGetProfile(profileId)) });
});

/** POST /api/profile/parse { text } — LLM extraction when a key is set, else (or on failure) the rule parser. */
profileRouter.post('/profile/parse', limits.setup, async (req, res) => {
  const b = body(ParseBody, req, res);
  if (!b) return;
  const text = b.text;
  const llmDraft = engines.decoder === 'hybrid' && text.trim() ? await parseProfileWithLlm(text) : null;
  const draft = llmDraft ?? parseProfileSpeech(text);
  res.json({ ok: true, engine: llmDraft ? 'llm' : 'rules', draft, readBack: describeDraft(draft) });
});

/** POST /api/profile/demo — the demo speaker Murugan (reused if it already exists). */
profileRouter.post('/profile/demo', limits.setup, (_req, res) => {
  const existing = db.prepare("SELECT id FROM profiles WHERE name = 'Murugan' ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  const id = existing?.id ?? createDemoProfile(db);
  res.json({ ok: true, profile: toApi(mustGetProfile(id)) });
});

/** GET /api/phrases?profileId= — with texts in every language we know. */
profileRouter.get('/phrases', (req, res) => {
  const q = query(z.object({ profileId: OptId }), req, res);
  if (!q) return;
  const profileId = q.profileId ?? repo.defaultProfileId();
  if (!profileId) return res.status(404).json({ ok: false, error: 'no_profile' });
  const phrases = repo.listPhrases(profileId).map((p) => ({
    id: p.id,
    meaningEn: p.meaningEn,
    texts: textsFor(p),
    icon: p.icon,
    category: p.category,
    isEmergency: p.isEmergency,
    useCount: p.useCount,
    learnedVariants: p.variants.length,
  }));
  res.json({ ok: true, phrases });
});

/**
 * Texts for a custom phrase in each reply language. Typed texts win; with an AI key, blank languages are
 * translated from the English meaning (reported back as machine-translated); keyless, they stay blank (→ English).
 */
async function phraseTexts(
  meaningEn: string,
  typed: { ta?: string; hi?: string },
): Promise<{ texts: { ta?: string; hi?: string }; translated: string[] }> {
  const texts: { ta?: string; hi?: string } = {};
  const translated: string[] = [];
  for (const l of ['ta', 'hi'] as const) {
    const v = typed[l]?.trim().slice(0, 200);
    if (v) texts[l] = v;
    else if (engines.decoder === 'hybrid') {
      const t = await translate(meaningEn, 'en', l);
      if (t) {
        texts[l] = t;
        translated.push(l);
      }
    }
  }
  return { texts, translated };
}

function typedTexts(b: { texts?: { ta?: string; hi?: string }; textNative?: string }): { ta?: string; hi?: string } {
  const out: { ta?: string; hi?: string } = { ...b.texts };
  // Older clients send a single textNative: file it under its script's language.
  if (b.textNative) {
    const lang = /[\u0B80-\u0BFF]/.test(b.textNative) ? 'ta' : /[\u0900-\u097F]/.test(b.textNative) ? 'hi' : null;
    if (lang && !out[lang]) out[lang] = b.textNative;
  }
  return out;
}

/** POST /api/phrases { profileId, meaningEn, texts?: {ta, hi}, icon?, category? } */
profileRouter.post('/phrases', async (req, res) => {
  const b = body(PhraseBody, req, res);
  if (!b) return;
  const { profileId, meaningEn } = b;
  const profile = repo.getProfile(profileId);
  if (!profile) return res.status(404).json({ ok: false, error: 'no_profile' });
  const { texts, translated } = await phraseTexts(meaningEn, typedTexts(b));
  // The decoder matches the speaker's own language: that text is the phrase's native text.
  const primary = profile.languages[0];
  const native = primary === 'ta' || primary === 'hi' ? (texts[primary] ?? null) : null;
  const id = repo.createPhrase({
    profileId,
    meaningEn,
    textNative: native,
    lang: native ? primary : 'en',
    category: b.category || 'custom',
    icon: b.icon || '💬',
    isEmergency: false,
    translations: texts,
  });
  log.info('phrase_created', { id, translated });
  res.json({ ok: true, id, translated });
});

/** PATCH /api/phrases/:id { meaningEn?, texts?: {ta, hi}, icon? } — caregiver edits a phrase. */
profileRouter.patch('/phrases/:id', async (req, res) => {
  const pr = params(IdParam, req, res);
  const b = pr && body(PhrasePatch, req, res);
  if (!pr || !b) return;
  const { id } = pr;
  const row = db
    .prepare(
      'SELECT p.id, p.meaning_en, p.texts_json, pr.languages_json FROM phrases p JOIN profiles pr ON pr.id = p.profile_id WHERE p.id = ?',
    )
    .get(id) as { id: number; meaning_en: string; texts_json: string | null; languages_json: string } | undefined;
  if (!row) return res.status(404).json({ ok: false, error: 'unknown_phrase' });
  const meaningEn = b.meaningEn ?? row.meaning_en;
  const icon = b.icon || null;
  let texts: { ta?: string; hi?: string } = json(row.texts_json, {});
  let translated: string[] = [];
  if (b.texts !== undefined || b.textNative !== undefined) ({ texts, translated } = await phraseTexts(meaningEn, typedTexts(b)));
  const primary = json<string[]>(row.languages_json, ['en'])[0];
  const native = primary === 'ta' || primary === 'hi' ? (texts[primary] ?? null) : null;
  db.prepare('UPDATE phrases SET meaning_en = ?, text_native = ?, lang = ?, texts_json = ?, icon = COALESCE(?, icon) WHERE id = ?').run(
    meaningEn,
    native,
    native ? primary : 'en',
    JSON.stringify(texts),
    icon,
    id,
  );
  log.info('phrase_updated', { id, translated });
  res.json({ ok: true, id, translated });
});

/** DELETE /api/phrases/:id — removes the phrase with its learned forms and bandit evidence (FK cascade). */
profileRouter.delete('/phrases/:id', (req, res) => {
  const pr = params(IdParam, req, res);
  if (!pr) return;
  const r = db.prepare('DELETE FROM phrases WHERE id = ?').run(pr.id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'unknown_phrase' });
  log.info('phrase_deleted', { id: pr.id });
  res.json({ ok: true });
});

/**
 * DELETE /api/profile/:id — deletes a speaker and everything learned about them: phrases, variants, bandit arms,
 * utterances (+ bandit events), conversation turns and alerts. Health data: nothing is kept.
 */
profileRouter.delete('/profile/:id', requireAdmin, (req, res) => {
  const pr = params(IdParam, req, res);
  if (!pr) return;
  const { id } = pr;
  const r = db.transaction(() => {
    db.prepare('DELETE FROM bandit_arms WHERE profile_id = ?').run(id);
    db.prepare('DELETE FROM bandit_events WHERE profile_id = ?').run(id);
    return db.prepare('DELETE FROM profiles WHERE id = ?').run(id);
  })();
  if (!r.changes) return res.status(404).json({ ok: false, error: 'no_profile' });
  log.info('profile_deleted', { id });
  res.json({ ok: true });
});

/**
 * POST /api/phrases/:id/record (multipart `audio`) — setup's starter recording:
 * the speaker says the phrase; the transcript becomes a confirmed variant (and bandit evidence).
 */
/**
 * Guard for teaching: if the recording is word for word a *different* saved phrase (or a form already confirmed
 * for it), it must not be taught as this one. Returns that other phrase's meaning.
 */
function soundsLikeOtherPhrase(
  heard: string,
  all: PhraseRecord[],
  phraseId: number,
  profileId: number,
  spokenLang?: string,
): string | undefined {
  if (!toPhonetic(heard)) return undefined;
  const others = all.filter((p) => p.id !== phraseId);
  const exact = decode({
    heardText: heard,
    phrases: others,
    ctx: { localMinutes: 0, routine: [] },
    profileId,
    policy: 'none',
    spokenLang,
  }).candidates.find((c) => ['native', 'meaning', 'variant'].includes(c.match.kind) && c.match.rawSimilarity >= 0.95);
  return exact ? others.find((p) => p.id === exact.phraseId)?.meaningEn : undefined;
}

profileRouter.post('/phrases/:id/record', limits.record, audioUpload, async (req, res, next) => {
  const pr = params(IdParam, req, res);
  const b = pr && body(RecordBody, req, res);
  if (!pr || !b) return;
  const phraseId = pr.id;
  const row = db.prepare('SELECT profile_id FROM phrases WHERE id = ?').get(phraseId) as { profile_id: number } | undefined;
  if (!row || !req.file) return res.status(400).json({ ok: false, error: !row ? 'unknown_phrase' : 'missing_audio' });
  try {
    const lang = b.lang ? [b.lang] : undefined;
    const stt = await transcribe(new Uint8Array(req.file.buffer), buildSttContext(row.profile_id, undefined, lang));
    const all = repo.listPhrases(row.profile_id);
    const phrase = all.find((p) => p.id === phraseId);
    if (!phrase) return res.status(400).json({ ok: false, error: 'unknown_phrase' });
    const soundsLike = soundsLikeOtherPhrase(stt.text, all, phraseId, row.profile_id, lang?.[0]);
    const learned = Boolean(toPhonetic(stt.text)) && !soundsLike;
    if (learned) {
      learnVariant(repo, phrase, stt.text, 'setup');
      applyReward(arms, row.profile_id, phraseId, GLOBAL_KEY, 1);
    }
    log.info('starter_recorded', { phraseId, heard: stt.text, engine: stt.engine, ms: stt.ms, learned, soundsLike });
    res.json({ ok: true, heardText: stt.text, engine: stt.engine, learned, soundsLike: soundsLike ?? null });
  } catch (err) {
    if (!sendAudioError(err, res)) next(err);
  }
});

/**
 * POST /api/yesno (multipart `audio`, `profileId`) — while cards cycle, did the speaker say their "yes" (or "no")?
 * Decodes only against the profile's Yes / No phrases and their learned variants. No utterance is stored.
 */
profileRouter.post('/yesno', limits.yesno, audioUpload, async (req, res, next) => {
  const b = body(YesNoBody, req, res);
  if (!b) return;
  const profileId = b.profileId ?? repo.defaultProfileId();
  if (!profileId || !req.file) return res.status(400).json({ ok: false, error: 'bad_request' });
  try {
    const stt = await transcribe(new Uint8Array(req.file.buffer), buildSttContext(profileId));
    const phrases = repo.listPhrases(profileId).filter((p) => p.meaningEn === 'Yes' || p.meaningEn === 'No');
    const r = decode({ heardText: stt.text, phrases, ctx: { localMinutes: 0, routine: [] }, profileId, policy: 'none' });
    const top = r.candidates[0];
    // Two-way choice: require real evidence, not just "less bad than the other".
    const answer = top && evidenceOf(top.similarity) >= 0.45 ? (top.meaningEn === 'Yes' ? 'yes' : 'no') : null;
    res.json({ ok: true, answer, heardText: stt.text });
  } catch (err) {
    if (err instanceof WavError || err instanceof SttError) return res.json({ ok: true, answer: null, heardText: '' });
    next(err);
  }
});

/** GET /api/profile/:id/backup — the speaker, their phrases in every language and all learned speech forms. */
profileRouter.get('/profile/:id/backup', (req, res) => {
  const pr = params(IdParam, req, res);
  if (!pr) return;
  const row = getProfileRow(pr.id);
  if (!row) return res.status(404).json({ ok: false, error: 'unknown_profile' });
  const profile = toApi(row);
  const backup: Backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    profile: {
      name: profile.name,
      family: profile.family,
      languages: profile.languages,
      replyLang: profile.replyLang,
      region: profile.region ?? null,
      routine: profile.routine as Backup['profile']['routine'],
      caregiverName: profile.caregiverName,
      caregiverPhone: profile.caregiverPhone,
    },
    phrases: repo.listPhrases(profile.id).map((p) => ({
      meaningEn: p.meaningEn,
      textNative: p.textNative,
      lang: p.lang,
      category: p.category,
      icon: p.icon,
      isEmergency: p.isEmergency,
      useCount: p.useCount,
      translations: p.translations ?? {},
      variants: p.variants.map((v) => ({
        heardText: v.heardText,
        confirmedCount: v.confirmedCount,
        rejectedCount: v.rejectedCount,
        source: v.source,
      })),
    })),
  };
  const safe = profile.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'speaker';
  res.attachment(`vispr-flow-${safe}-${backup.exportedAt.slice(0, 10)}.json`).json(backup);
});

/** POST /api/profile/import <backup JSON> — restores as a NEW speaker (never overwrites one). */
profileRouter.post('/profile/import', limits.setup, requireAdmin, (req, res) => {
  const parsed = parseBackup(req.body);
  if (!parsed.ok) return res.status(400).json({ ok: false, error: 'bad_backup', detail: parsed.error });
  const { profile: p, phrases } = parsed.backup;
  const profileId = db.transaction(() => {
    const id = Number(
      db
        .prepare(
          `INSERT INTO profiles (name, family_json, languages_json, reply_lang, region, routine_json, caregiver_name, caregiver_phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          p.name,
          JSON.stringify(p.family),
          JSON.stringify(p.languages),
          p.replyLang,
          p.region,
          JSON.stringify(p.routine),
          p.caregiverName,
          p.caregiverPhone,
        ).lastInsertRowid,
    );
    for (const ph of phrases) {
      const phraseId = repo.createPhrase({
        profileId: id,
        meaningEn: ph.meaningEn,
        textNative: ph.textNative,
        lang: ph.lang,
        category: ph.category ?? 'custom',
        icon: ph.icon,
        isEmergency: ph.isEmergency,
        useCount: ph.useCount,
        translations: ph.translations,
      });
      const addV = db.prepare(
        'INSERT INTO variants (phrase_id, heard_text, phonetic, source, confirmed_count, rejected_count) VALUES (?, ?, ?, ?, ?, ?)',
      );
      for (const v of ph.variants) addV.run(phraseId, v.heardText, toPhonetic(v.heardText), v.source, v.confirmedCount, v.rejectedCount);
    }
    return id;
  })();
  log.info('profile_imported', { profileId, phrases: phrases.length });
  res.json({ ok: true, profile: toApi(mustGetProfile(profileId)) });
});
