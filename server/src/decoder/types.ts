/** Storage-agnostic records the decoder, bandit and learning code work on. */
export type VariantRecord = {
  id: number;
  phraseId: number;
  heardText: string;
  phonetic: string;
  source: string;
  confirmedCount: number;
  rejectedCount: number;
};

export type PhraseRecord = {
  id: number;
  profileId: number;
  meaningEn: string;
  textNative: string | null;
  lang: string;
  category: string | null;
  icon: string | null;
  isEmergency: boolean;
  useCount: number;
  /** Kept for the schema / Phase 2 baseline; ranking now uses the bandit instead. */
  weight: number;
  /** Texts in the other reply languages (custom phrases; starter phrases carry theirs in code). */
  translations?: { ta?: string; hi?: string };
  variants: VariantRecord[];
};

export type RoutineItem = { type: 'meal' | 'medicine' | string; time: string; label?: string; name?: string };

export type ProfileRecord = {
  id: number;
  name: string;
  family?: { name: string; relation: string }[];
  region?: string | null;
  languages: string[];
  replyLang: string;
  routine: RoutineItem[];
};

export type Outcome = 'spoken_auto' | 'confirmed' | 'picked' | 'rejected' | 'retry' | 'emergency';

export type UtteranceRecord = {
  id: number;
  profileId: number;
  heardText: string;
  engineStt: string | null;
  engineDecoder: string;
  topPhraseId: number | null;
  confidence: number;
  outcome: Outcome | null;
  pickedRank?: number | null;
};

export type BanditEvent = {
  profileId: number;
  utteranceId: number;
  phraseId: number;
  contextKey: string;
  sampledTheta: number;
  /** 1-based position on screen. */
  rankShown: number;
  reward: number | null;
};

export type NewPhrase = Omit<PhraseRecord, 'id' | 'variants' | 'useCount' | 'weight' | 'translations'> & {
  useCount?: number;
  translations?: { ta?: string; hi?: string };
};

/** Everything learning/understand needs from storage. SQLite in the server; in-memory for tests and simulation. */
export interface Repo {
  getProfile(id: number): ProfileRecord | undefined;
  defaultProfileId(): number | undefined;
  listPhrases(profileId: number): PhraseRecord[];
  createPhrase(p: NewPhrase): number;
  addVariant(phraseId: number, heardText: string, phonetic: string, source: string, confirmedCount: number): number;
  updateVariant(id: number, patch: { confirmedCount?: number; rejectedCount?: number }): void;
  deleteVariant(id: number): void;
  bumpUseCount(phraseId: number): void;
  setPhraseWeight(phraseId: number, weight: number): void;
  lastListenerTurn(sessionId: string): string | undefined;
  /** Chronological, newest last. */
  recentTurns(sessionId: string, limit: number): { role: 'speaker' | 'listener'; text: string }[];
  /** This speaker's own confirmed (heard → meant) pairs, newest first. */
  recentConfirmedPairs(profileId: number, limit: number): { heardText: string; phraseId: number; meaningEn: string }[];
  createUtterance(u: Omit<UtteranceRecord, 'id' | 'outcome'>): number;
  getUtterance(id: number): UtteranceRecord | undefined;
  /** Most recent first. */
  recentUtterances(profileId: number, limit: number): UtteranceRecord[];
  /** pickedRank: 1-based card the speaker chose (1 for a confirmed first guess), null otherwise. */
  setUtteranceOutcome(id: number, outcome: Outcome, pickedRank?: number | null): void;
  addBanditEvents(events: BanditEvent[]): void;
  getBanditEvents(utteranceId: number): BanditEvent[];
  setBanditReward(utteranceId: number, phraseId: number, reward: number): void;
}
