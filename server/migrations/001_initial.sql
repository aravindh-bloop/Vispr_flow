-- 001 — initial schema (v0.3). Every later change is a new numbered file (002_….sql); never edit an applied one.
-- Applied once, in a transaction, and recorded in schema_version.
CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  family_json TEXT NOT NULL DEFAULT '[]',
  languages_json TEXT NOT NULL DEFAULT '["en"]',
  reply_lang TEXT NOT NULL DEFAULT 'en',
  region TEXT,
  routine_json TEXT NOT NULL DEFAULT '[]',
  caregiver_name TEXT,
  caregiver_phone TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS phrases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  meaning_en TEXT NOT NULL,
  text_native TEXT,
  lang TEXT NOT NULL DEFAULT 'en',
  category TEXT,
  icon TEXT,
  is_emergency INTEGER NOT NULL DEFAULT 0,
  use_count INTEGER NOT NULL DEFAULT 0,
  weight REAL NOT NULL DEFAULT 1.0,
  -- Custom phrases' texts in the other reply languages: {"ta": "...", "hi": "..."}.
  texts_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_phrases_profile ON phrases(profile_id);

CREATE TABLE IF NOT EXISTS variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phrase_id INTEGER NOT NULL REFERENCES phrases(id) ON DELETE CASCADE,
  heard_text TEXT NOT NULL,
  phonetic TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'seed',
  confirmed_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_variants_phrase ON variants(phrase_id);

CREATE TABLE IF NOT EXISTS utterances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  heard_text TEXT,
  engine_stt TEXT,
  engine_decoder TEXT,
  top_phrase_id INTEGER REFERENCES phrases(id) ON DELETE SET NULL,
  confidence REAL,
  outcome TEXT CHECK (outcome IN ('spoken_auto','confirmed','picked','rejected','retry','emergency')),
  -- Which card the speaker picked (1 = first guess). Drives the clarity score.
  picked_rank INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_utterances_profile ON utterances(profile_id, created_at);

CREATE TABLE IF NOT EXISTS conversation_turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('speaker','listener')),
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_turns_session ON conversation_turns(session_id, created_at);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  phrase_text TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent','cancelled','simulated')),
  lat REAL,
  lng REAL,
  accuracy_m REAL,
  message TEXT,
  channel TEXT,
  error TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Care log: pain reports (scale + where) and meal/medicine reminders (taken / skipped).
-- local_date is the speaker's own calendar day (sent by the client), so "today" never depends on server timezone.
CREATE TABLE IF NOT EXISTS health_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('pain','routine')),
  item TEXT NOT NULL,
  value TEXT NOT NULL,
  local_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_health_profile ON health_log(profile_id, local_date);

-- Phase 2B: contextual bandit (Thompson sampling). context_key "*" is the phrase's global arm.
CREATE TABLE IF NOT EXISTS bandit_arms (
  profile_id INTEGER NOT NULL,
  phrase_id INTEGER NOT NULL REFERENCES phrases(id) ON DELETE CASCADE,
  context_key TEXT NOT NULL,
  alpha REAL NOT NULL DEFAULT 1.0,
  beta REAL NOT NULL DEFAULT 1.0,
  pulls INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (profile_id, phrase_id, context_key)
);

CREATE TABLE IF NOT EXISTS bandit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER,
  utterance_id INTEGER REFERENCES utterances(id) ON DELETE CASCADE,
  phrase_id INTEGER,
  context_key TEXT,
  sampled_theta REAL,
  rank_shown INTEGER,
  reward REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bandit_events_utt ON bandit_events(utterance_id);
