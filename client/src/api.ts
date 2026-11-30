/** Typed fetch wrapper for the Vispr Flow backend. */
export type Engines = {
  stt: 'local' | 'wispr';
  decoder: 'phonetic' | 'hybrid';
  tts: 'browser' | 'piper' | 'sarvam';
};

export type Health = {
  ok: boolean;
  version: string;
  engines: Engines;
  models?: { stt: string; decoder: string; tts: string };
  alerts?: 'sms' | 'whatsapp-link';
  defaultCountryCode?: string;
  localStt: 'ready' | 'loading' | 'unavailable';
  /** Per pipeline stage: engine in use, why, and any runtime fallback (cloud engine failing → local). */
  stages?: Record<Stage, StageStatus>;
};

export type Stage = 'stt' | 'decoder' | 'tts' | 'alerts';
export type StageStatus = { engine: string; cloud: boolean; reason: string; fallback?: { at: string; reason: string; message: string } };

const ADMIN_TOKEN_KEY = 'vf.adminToken';

/** With ADMIN_TOKEN set on the server, deleting a speaker or restoring a backup asks for it once per session. */
function withAdminToken(init: RequestInit | undefined, token: string): RequestInit {
  const headers = new Headers(init?.headers);
  headers.set('X-Admin-Token', token);
  return { ...init, headers };
}

async function request<T>(url: string, init?: RequestInit, timeoutMs = 10_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const saved = sessionStorage.getItem(ADMIN_TOKEN_KEY);
    let res = await fetch(url, { ...(saved ? withAdminToken(init, saved) : init), signal: ctrl.signal });
    if (res.status === 401) {
      const body = (await res
        .clone()
        .json()
        .catch(() => ({}))) as { error?: string };
      const token =
        body.error === 'admin_token_required' ? window.prompt('This action needs the admin token (ADMIN_TOKEN on the server):') : null;
      if (token) {
        sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
        res = await fetch(url, { ...withAdminToken(init, token), signal: ctrl.signal });
      }
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
      throw new Error(body.detail ?? body.error ?? `${init?.method ?? 'GET'} ${url} failed: ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export type Lang = 'ta' | 'hi' | 'en';
export type RoutineItem = { type: 'meal' | 'medicine'; time: string; label?: string; name?: string };
export type FamilyMember = { name: string; relation: string };

export type Profile = {
  id: number;
  name: string;
  family: FamilyMember[];
  languages: string[];
  replyLang: Lang;
  region: string | null;
  routine: RoutineItem[];
  caregiverName: string | null;
  caregiverPhone: string | null;
  createdAt?: string;
};
export type ProfileInput = Omit<Profile, 'id' | 'replyLang' | 'region' | 'caregiverName' | 'caregiverPhone'> &
  Partial<Pick<Profile, 'id' | 'replyLang' | 'region' | 'caregiverName' | 'caregiverPhone'>>;

export type ProfileDraft = { name: string | null; family: FamilyMember[]; languages: string[]; routine: RoutineItem[] };

export type PhraseTexts = { en: string; ta?: string; hi?: string };
export type Phrase = {
  id: number;
  meaningEn: string;
  texts: PhraseTexts;
  icon: string | null;
  category: string | null;
  isEmergency: boolean;
  useCount: number;
  learnedVariants: number;
};

export type Candidate = {
  /** null for an open-ended AI sentence that isn't in the phrase bank yet. */
  phraseId: number | null;
  text: string;
  meaningEn: string;
  confidence: number;
  icon: string | null;
  isEmergency: boolean;
  texts: PhraseTexts;
  freeText: boolean;
  medicalCapped: boolean;
  /** The transcript itself, spoken exactly as heard (route 'say'). */
  asHeard?: boolean;
  /** Sentence repair: what was actually heard, and how the full sentence was made. */
  repairedFrom?: string;
  repairBy?: 'phrase' | 'rule' | 'ai';
};
export type Route = 'speak' | 'pick' | 'say' | 'retry';
export type ExplainCandidate = {
  phraseId: number;
  meaningEn: string;
  icon: string | null;
  confidence: number;
  similarity: number;
  evidence: number;
  match: { kind: string; text: string; rawSimilarity: number };
  prior: { multiplier: number; reasons: string[] };
  contextKey: string;
  posterior: { alpha: number; beta: number; mean: number; pulls: number } | null;
  theta: number | null;
};
export type FusedExplain = {
  phraseId: number | null;
  textEn: string;
  confidence: number;
  llmConfidence: number | null;
  phoneticConfidence: number | null;
  freeText: boolean;
  medicalCapped: boolean;
};

export type UnderstandResponse = {
  ok: boolean;
  utteranceId: number;
  heardText: string;
  sttEngine: string;
  decoderEngine: 'phonetic' | 'hybrid';
  candidates: Candidate[];
  route: Route;
  emergency: boolean;
  emergencyReason?: string;
  bandit: { contextKey: string; posteriorMean: number; pulls: number; explored: boolean } | null;
  previous: { utteranceId: number; confidence: number; route: Route } | null;
  heardPhonetic: string;
  /** Long speech or Whisper noise: probably a TV or other people; nothing was said aloud. */
  background?: boolean;
  explain?: { phonetic: ExplainCandidate[]; fused: FusedExplain[] | null };
};
export type Outcome = 'spoken_auto' | 'confirmed' | 'picked' | 'rejected' | 'retry' | 'emergency';

export type TranscribeResponse = {
  ok: boolean;
  text: string;
  engine: 'local-whisper' | 'wispr-flow';
  ms: number;
  fellBack: boolean;
  /** Original transcript (decode this); `text` shows English loanwords in English for Tamil speech. */
  rawText?: string;
  /** With lang=auto: the detected language of this utterance (ta/hi/en), its probability, and Tamil+English mixing. */
  detected?: { lang: Lang; prob: number; mixed: boolean } | null;
};

/** lang: decode in this language. detect: also report the detected language (it never changes decoding). */
export type TranscribeArgs = { audio: Blob; profileId?: number; sessionId?: string; lang?: string[]; detect?: boolean; recordMs?: number };

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

function localTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export type Turn = { id: number; role: 'speaker' | 'listener'; text: string; createdAt?: string };
export type DayStat = { date: string; attempts: number; firstGuess: number; clarity: number | null };
export type Progress = {
  ok: boolean;
  today: DayStat;
  days: DayStat[];
  learningCurve: { n: number; at: string; accuracy: number }[];
  totalAttempts: number;
  phrasesLearned: number;
  needsPractice: { phraseId: number; meaningEn: string; texts: PhraseTexts; icon: string | null; misses: number; heardSamples: string[] }[];
};

export type CareRoutine = {
  key: string;
  type: 'meal' | 'medicine';
  name: string;
  time: string;
  status: 'taken' | 'skipped' | 'snoozed' | null;
  at: string | null;
};
export type CareState = {
  ok: boolean;
  date: string;
  routine: CareRoutine[];
  adherence: { date: string; taken: number; due: number }[];
  pain: { area: string; level: number | null; date: string; at: string }[];
};

export const api = {
  care: (profileId: number, date: string) => request<CareState>(`/api/care?profileId=${profileId}&date=${date}`),
  careSummary: (profileId: number, date: string, clarity: number | null, attempts: number) =>
    request<{ ok: boolean; text: string }>(
      `/api/care/summary?profileId=${profileId}&date=${date}&clarity=${clarity ?? ''}&attempts=${attempts}`,
    ),
  /** Caregiver summary wording (AI only when keyed and only if nothing is added); null on failure. */
  polishSummary: (text: string, lang: Lang) =>
    request<{ ok: boolean; text: string; polished: boolean }>('/api/triage/polish', json({ text, lang }), 8000).then((r) => r.text),
  backupUrl: (profileId: number) => `/api/profile/${profileId}/backup`,
  importProfile: (backup: unknown) =>
    request<{ ok: boolean; profile: Profile; detail?: string }>('/api/profile/import', json(backup), 30_000),
  health: () => request<Health>('/api/health'),
  transcribe: ({ audio, profileId, sessionId, lang, detect, recordMs }: TranscribeArgs) => {
    const form = new FormData();
    form.append('audio', audio, 'speech.wav');
    if (profileId) form.append('profileId', String(profileId));
    if (sessionId) form.append('sessionId', sessionId);
    if (lang?.length) form.append('lang', lang.join(','));
    if (detect) form.append('detect', '1');
    if (recordMs !== undefined) form.append('recordMs', String(Math.round(recordMs)));
    // Local Whisper on CPU can take a while on long utterances; the server caps it at 45 s.
    return request<TranscribeResponse>('/api/transcribe', { method: 'POST', body: form }, 60_000);
  },
  understandText: (args: {
    text: string;
    profileId: number;
    sessionId?: string;
    sttEngine?: string;
    replyLang?: Lang;
    spokenLang?: Lang;
  }) => {
    const form = new FormData();
    form.append('text', args.text);
    form.append('profileId', String(args.profileId));
    form.append('localTime', localTime());
    if (args.sessionId) form.append('sessionId', args.sessionId);
    if (args.sttEngine) form.append('sttEngine', args.sttEngine);
    if (args.replyLang) form.append('replyLang', args.replyLang);
    if (args.spokenLang) form.append('spokenLang', args.spokenLang);
    // Hybrid decoding may wait on the LLM (server caps it with LLM_TIMEOUT_MS, then falls back).
    return request<UnderstandResponse>('/api/understand', { method: 'POST', body: form }, 30_000);
  },
  feedback: (body: {
    utteranceId: number;
    phraseId: number | null;
    outcome: Outcome;
    correctedText?: string;
    freeText?: { en: string; native?: string };
    rank?: number;
  }) => request<{ ok: boolean; learned: boolean; phraseId: number | null; reward: number | null }>('/api/feedback', json(body)),
  profile: (id?: number) => request<{ ok: boolean; profile: Profile }>(`/api/profile${id ? `?id=${id}` : ''}`),
  saveProfile: (p: ProfileInput) => request<{ ok: boolean; profile: Profile }>('/api/profile', json(p)),
  demoProfile: () => request<{ ok: boolean; profile: Profile }>('/api/profile/demo', { method: 'POST' }),
  parseProfile: (text: string) => request<{ ok: boolean; draft: ProfileDraft; readBack: string }>('/api/profile/parse', json({ text })),
  phrases: (profileId: number) => request<{ ok: boolean; phrases: Phrase[] }>(`/api/phrases?profileId=${profileId}`),
  recordStarter: (phraseId: number, audio: Blob, lang?: Lang) => {
    const form = new FormData();
    form.append('audio', audio, 'speech.wav');
    if (lang) form.append('lang', lang);
    return request<{ ok: boolean; heardText: string; engine: string; learned: boolean; soundsLike?: string | null }>(
      `/api/phrases/${phraseId}/record`,
      { method: 'POST', body: form },
      60_000,
    );
  },
  profiles: () => request<{ ok: boolean; profiles: Profile[] }>('/api/profiles'),
  deleteProfile: (id: number) => request<{ ok: boolean }>(`/api/profile/${id}`, { method: 'DELETE' }),
  // texts: what the listener hears in each language; blank → AI translation when keyed, else English.
  addPhrase: (body: { profileId: number; meaningEn: string; texts?: { ta?: string; hi?: string }; icon?: string }) =>
    request<{ ok: boolean; id: number; translated: string[] }>('/api/phrases', json(body), 30_000),
  updatePhrase: (id: number, body: { meaningEn?: string; texts?: { ta?: string; hi?: string }; icon?: string }) =>
    request<{ ok: boolean; translated: string[] }>(`/api/phrases/${id}`, { ...json(body), method: 'PATCH' }, 30_000),
  deletePhrase: (id: number) => request<{ ok: boolean }>(`/api/phrases/${id}`, { method: 'DELETE' }),
  turn: (body: { sessionId: string; profileId: number; role: 'speaker' | 'listener'; text: string; lang?: Lang; translateTo?: Lang }) =>
    request<{ ok: boolean; id: number; translation: string | null; translationAvailable: boolean }>(
      '/api/conversation/turn',
      json(body),
      20_000,
    ),
  transcript: (sessionId: string) => request<{ ok: boolean; turns: Turn[] }>(`/api/conversation/${encodeURIComponent(sessionId)}`),
  progress: (profileId: number) => request<Progress>(`/api/progress?profileId=${profileId}`),
  yesNo: (audio: Blob, profileId: number) => {
    const form = new FormData();
    form.append('audio', audio, 'speech.wav');
    form.append('profileId', String(profileId));
    return request<{ ok: boolean; answer: 'yes' | 'no' | null; heardText: string }>('/api/yesno', { method: 'POST', body: form }, 30_000);
  },
};
