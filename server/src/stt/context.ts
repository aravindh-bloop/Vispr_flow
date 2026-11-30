import { db } from '../db.js';
import type { ConversationMessage, SttContext } from './types.js';

const DEFAULT_LANGUAGES = ['ta', 'en'];

type ProfileRow = {
  id: number;
  name: string;
  family_json: string;
  languages_json: string;
  region: string | null;
  routine_json: string;
  caregiver_name: string | null;
};

function json<T>(text: string | null | undefined, fallback: T): T {
  try {
    return text ? (JSON.parse(text) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Pull every name-like string out of loosely-shaped JSON (family members, medicines in the routine…). */
function names(value: unknown, keys = ['name', 'medicine', 'medicines', 'place', 'label']): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((v) => names(v, keys));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => (keys.includes(k) ? names(v, keys) : []));
  }
  return [];
}

/** Names, places, learned slurred forms and native phrase texts: what Wispr Flow's dictionary_context gets. */
function dictionaryFor(profile: ProfileRow): string[] {
  const dictionary = new Set<string>();
  for (const n of names(json(profile.family_json, []))) dictionary.add(n);
  for (const n of names(json(profile.routine_json, []))) dictionary.add(n);
  if (profile.region) dictionary.add(profile.region);
  if (profile.caregiver_name) dictionary.add(profile.caregiver_name);
  const variants = db
    .prepare(
      `SELECT v.heard_text FROM variants v JOIN phrases p ON p.id = v.phrase_id
       WHERE p.profile_id = ? ORDER BY v.confirmed_count DESC, v.created_at DESC LIMIT 50`,
    )
    .all(profile.id) as { heard_text: string }[];
  for (const v of variants) dictionary.add(v.heard_text);
  const phrases = db
    .prepare('SELECT text_native FROM phrases WHERE profile_id = ? AND text_native IS NOT NULL ORDER BY use_count DESC LIMIT 100')
    .all(profile.id) as { text_native: string }[];
  for (const p of phrases) dictionary.add(p.text_native);
  return [...dictionary]
    .map((d) => d.trim())
    .filter(Boolean)
    .slice(0, 200);
}

/** The last 6 conversation turns, oldest first, in Wispr Flow's message format. */
function recentMessages(sessionId: string | undefined): ConversationMessage[] {
  if (!sessionId) return [];
  const rows = db.prepare('SELECT role, text FROM conversation_turns WHERE session_id = ? ORDER BY id DESC LIMIT 6').all(sessionId) as {
    role: 'speaker' | 'listener';
    text: string;
  }[];
  return rows.reverse().map((t) => ({ role: t.role === 'speaker' ? 'user' : 'human', content: t.text }));
}

/** Gathers languages, names and recent turns for the STT engines. Missing profile → sensible defaults. */
export function buildSttContext(profileId?: number, sessionId?: string, langOverride?: string[]): SttContext {
  const profile = profileId ? (db.prepare('SELECT * FROM profiles WHERE id = ?').get(profileId) as ProfileRow | undefined) : undefined;
  return {
    languages: langOverride?.length ? langOverride : json<string[]>(profile?.languages_json, DEFAULT_LANGUAGES),
    speakerName: profile?.name.split(/\s+/)[0],
    listenerName: profile?.caregiver_name ?? undefined,
    dictionary: profile ? dictionaryFor(profile) : [],
    sessionId,
    messages: recentMessages(sessionId),
  };
}
