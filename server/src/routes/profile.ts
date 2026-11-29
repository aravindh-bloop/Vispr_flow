import { Router } from 'express';
import multer from 'multer';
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
import { buildSttContext } from '../stt/context.js';
import { transcribe } from '../stt/index.js';
import { SttError } from '../stt/types.js';
import { decode } from '../decoder/phonetic.js';
import { toPhonetic } from '../decoder/transliterate.js';
import { evidenceOf } from '../decoder/phonetic.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const LANGS = ['ta', 'hi', 'en', 'te', 'kn', 'ml'];

type ProfileRow = {
  id: number; name: string; family_json: string; languages_json: string; reply_lang: string; region: string | null;
  routine_json: string; caregiver_name: string | null; caregiver_phone: string | null; created_at: string;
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
    id: r.id, name: r.name, family: json(r.family_json, []), languages: json<string[]>(r.languages_json, ['en']), replyLang: r.reply_lang,
    region: r.region, routine: json(r.routine_json, []), caregiverName: r.caregiver_name, caregiverPhone: r.caregiver_phone, createdAt: r.created_at,
  };
}

function getProfileRow(id: number): ProfileRow | undefined {
  return db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as ProfileRow | undefined;
}

/** Validates and normalises a profile body; returns an error message or the clean input. */
function validate(body: Record<string, unknown>): ProfileInput | string {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name) return 'name is required';
  const languages = Array.isArray(body.languages) ? body.languages.filter((l): l is string => typeof l === 'string' && LANGS.includes(l)) : [];
  const family = Array.isArray(body.family)
    ? body.family
        .filter((f): f is { name: string; relation?: string } => Boolean(f) && typeof (f as { name?: unknown }).name === 'string')
        .map((f) => ({ name: f.name.trim(), relation: typeof f.relation === 'string' ? f.relation : 'family' }))
        .filter((f) => f.name)
    : [];
  const routine = Array.isArray(body.routine)
    ? body.routine
        .filter((r): r is { type: string; time: string; label?: string; name?: string } => Boolean(r) && typeof (r as { time?: unknown }).time === 'string')
        .filter((r) => /^\d{2}:\d{2}$/.test(r.time) && (r.type === 'meal' || r.type === 'medicine'))
    : [];
  const langs = languages.length ? languages : ['en'];
  const replyLang = typeof body.replyLang === 'string' && ['ta', 'hi', 'en'].includes(body.replyLang) ? body.replyLang : langs.find((l) => ['ta', 'hi', 'en'].includes(l)) ?? 'en';
  return {
    name, family, languages: langs, replyLang, routine,
    region: typeof body.region === 'string' ? body.region : null,
    caregiverName: typeof body.caregiverName === 'string' && body.caregiverName ? body.caregiverName : family[0]?.name ?? null,
    caregiverPhone: typeof body.caregiverPhone === 'string' ? body.caregiverPhone : null,
  };
}

export const profileRouter = Router();

profileRouter.get('/profiles', (_req, res) => {
  const rows = db.prepare('SELECT * FROM profiles ORDER BY id').all() as ProfileRow[];
  res.json({ ok: true, profiles: rows.map(toApi) });
});

/** GET /api/profile?id= — defaults to the first profile. */
profileRouter.get('/profile', (req, res) => {
  const id = Number(req.query.id) || repo.defaultProfileId();
  const row = id ? getProfileRow(id) : undefined;
  if (!row) return res.status(404).json({ ok: false, error: 'no_profile' });
  res.json({ ok: true, profile: toApi(row) });
});

/** POST /api/profile — create (with starter phrases) or update when `id` is given. */
profileRouter.post('/profile', (req, res) => {
  const input = validate(req.body ?? {});
  if (typeof input === 'string') return res.status(400).json({ ok: false, error: 'bad_profile', detail: input });
  const id = Number(req.body.id);
  if (id) {
    if (!getProfileRow(id)) return res.status(404).json({ ok: false, error: 'no_profile' });
    db.prepare(
      `UPDATE profiles SET name = ?, family_json = ?, languages_json = ?, reply_lang = ?, region = ?, routine_json = ?, caregiver_name = ?, caregiver_phone = ?
       WHERE id = ?`,
    ).run(input.name, JSON.stringify(input.family), JSON.stringify(input.languages), input.replyLang, input.region, JSON.stringify(input.routine), input.caregiverName, input.caregiverPhone, id);
    return res.json({ ok: true, profile: toApi(getProfileRow(id)!) });
  }
  const { profileId } = createProfile(db, input);
  log.info('profile_created', { profileId, languages: input.languages });
  res.json({ ok: true, profile: toApi(getProfileRow(profileId)!) });
});

/** POST /api/profile/parse { text } — LLM extraction when a key is set, else (or on failure) the rule parser. */
profileRouter.post('/profile/parse', async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  const llmDraft = engines.decoder === 'hybrid' && text.trim() ? await parseProfileWithLlm(text) : null;
  const draft = llmDraft ?? parseProfileSpeech(text);
  res.json({ ok: true, engine: llmDraft ? 'llm' : 'rules', draft, readBack: describeDraft(draft) });
});

/** POST /api/profile/demo — the demo speaker Murugan (reused if it already exists). */
profileRouter.post('/profile/demo', (_req, res) => {
  const existing = db.prepare("SELECT id FROM profiles WHERE name = 'Murugan' ORDER BY id LIMIT 1").get() as { id: number } | undefined;
  const id = existing?.id ?? createDemoProfile(db);
  res.json({ ok: true, profile: toApi(getProfileRow(id)!) });
});

/** GET /api/phrases?profileId= — with texts in every language we know. */
profileRouter.get('/phrases', (req, res) => {
  const profileId = Number(req.query.profileId) || repo.defaultProfileId();
  if (!profileId) return res.status(404).json({ ok: false, error: 'no_profile' });
  const phrases = repo.listPhrases(profileId).map((p) => ({
    id: p.id, meaningEn: p.meaningEn, texts: textsFor(p), icon: p.icon, category: p.category, isEmergency: p.isEmergency,
    useCount: p.useCount, learnedVariants: p.variants.length,
  }));
  res.json({ ok: true, phrases });
});

/** POST /api/phrases { profileId, meaningEn, textNative?, icon?, category? } */
profileRouter.post('/phrases', (req, res) => {
  const profileId = Number(req.body?.profileId);
  const profile = profileId ? repo.getProfile(profileId) : undefined;
  const meaningEn = typeof req.body?.meaningEn === 'string' ? req.body.meaningEn.trim() : '';
  if (!profile || !meaningEn) return res.status(400).json({ ok: false, error: 'bad_phrase', detail: 'need profileId and meaningEn' });
  const textNative = typeof req.body.textNative === 'string' && req.body.textNative.trim() ? req.body.textNative.trim() : null;
  const lang = /[஀-௿]/.test(textNative ?? '') ? 'ta' : /[ऀ-ॿ]/.test(textNative ?? '') ? 'hi' : 'en';
  const id = repo.createPhrase({
    profileId, meaningEn, textNative, lang,
    category: typeof req.body.category === 'string' ? req.body.category : 'custom',
    icon: typeof req.body.icon === 'string' ? req.body.icon : '💬',
    isEmergency: false,
  });
  res.json({ ok: true, id });
});

/**
 * POST /api/phrases/:id/record (multipart `audio`) — setup's starter recording:
 * the speaker says the phrase; the transcript becomes a confirmed variant (and bandit evidence).
 */
profileRouter.post('/phrases/:id/record', upload.single('audio'), async (req, res, next) => {
  const phraseId = Number(req.params.id);
  const row = db.prepare('SELECT profile_id FROM phrases WHERE id = ?').get(phraseId) as { profile_id: number } | undefined;
  if (!row || !req.file) return res.status(400).json({ ok: false, error: !row ? 'unknown_phrase' : 'missing_audio' });
  try {
    const stt = await transcribe(new Uint8Array(req.file.buffer), buildSttContext(row.profile_id));
    const phrase = repo.listPhrases(row.profile_id).find((p) => p.id === phraseId)!;
    const learned = Boolean(toPhonetic(stt.text));
    if (learned) {
      learnVariant(repo, phrase, stt.text, 'setup');
      applyReward(arms, row.profile_id, phraseId, GLOBAL_KEY, 1);
    }
    log.info('starter_recorded', { phraseId, heard: stt.text, engine: stt.engine, ms: stt.ms, learned });
    res.json({ ok: true, heardText: stt.text, engine: stt.engine, learned });
  } catch (err) {
    if (err instanceof WavError) return res.status(400).json({ ok: false, error: 'bad_audio', detail: err.message });
    if (err instanceof SttError) return res.status(503).json({ ok: false, error: err.code, detail: err.message });
    next(err);
  }
});

/**
 * POST /api/yesno (multipart `audio`, `profileId`) — while cards cycle, did the speaker say their "yes" (or "no")?
 * Decodes only against the profile's Yes / No phrases and their learned variants. No utterance is stored.
 */
profileRouter.post('/yesno', upload.single('audio'), async (req, res, next) => {
  const profileId = Number(req.body?.profileId) || repo.defaultProfileId();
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
