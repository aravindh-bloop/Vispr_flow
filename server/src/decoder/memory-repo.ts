import type { BanditEvent, NewPhrase, Outcome, PhraseRecord, ProfileRecord, Repo, UtteranceRecord, VariantRecord } from './types.js';

/** In-memory Repo for unit tests and the offline bandit simulation. */
export class MemoryRepo implements Repo {
  profiles = new Map<number, ProfileRecord>();
  phrases = new Map<number, Omit<PhraseRecord, 'variants'>>();
  variants = new Map<number, VariantRecord>();
  utterances = new Map<number, UtteranceRecord>();
  events: BanditEvent[] = [];
  turns: { sessionId: string; role: 'speaker' | 'listener'; text: string }[] = [];
  private seq = 0;
  private next() {
    return ++this.seq;
  }

  addProfile(p: Omit<ProfileRecord, 'id'>): number {
    const id = this.next();
    this.profiles.set(id, { ...p, id });
    return id;
  }
  getProfile(id: number) {
    return this.profiles.get(id);
  }
  defaultProfileId() {
    return [...this.profiles.keys()][0];
  }
  listPhrases(profileId: number): PhraseRecord[] {
    return [...this.phrases.values()]
      .filter((p) => p.profileId === profileId)
      .map((p) => ({ ...p, variants: [...this.variants.values()].filter((v) => v.phraseId === p.id).map((v) => ({ ...v })) }));
  }
  createPhrase(p: NewPhrase): number {
    const id = this.next();
    this.phrases.set(id, { ...p, id, useCount: p.useCount ?? 0, weight: 1 });
    return id;
  }
  addVariant(phraseId: number, heardText: string, phonetic: string, source: string, confirmedCount: number): number {
    const id = this.next();
    this.variants.set(id, { id, phraseId, heardText, phonetic, source, confirmedCount, rejectedCount: 0 });
    return id;
  }
  updateVariant(id: number, patch: { confirmedCount?: number; rejectedCount?: number }) {
    const v = this.variants.get(id);
    if (v) this.variants.set(id, { ...v, ...patch });
  }
  deleteVariant(id: number) {
    this.variants.delete(id);
  }
  bumpUseCount(phraseId: number) {
    const p = this.phrases.get(phraseId);
    if (p) p.useCount++;
  }
  setPhraseWeight(phraseId: number, weight: number) {
    const p = this.phrases.get(phraseId);
    if (p) p.weight = weight;
  }
  lastListenerTurn(sessionId: string) {
    return [...this.turns].reverse().find((t) => t.sessionId === sessionId && t.role === 'listener')?.text;
  }
  recentTurns(sessionId: string, limit: number) {
    return this.turns
      .filter((t) => t.sessionId === sessionId)
      .slice(-limit)
      .map(({ role, text }) => ({ role, text }));
  }
  recentConfirmedPairs(profileId: number, limit: number) {
    return [...this.variants.values()]
      .filter((v) => v.confirmedCount > 0 && this.phrases.get(v.phraseId)?.profileId === profileId)
      .reverse()
      .slice(0, limit)
      .map((v) => ({ heardText: v.heardText, phraseId: v.phraseId, meaningEn: this.phrases.get(v.phraseId)?.meaningEn ?? '' }));
  }
  createUtterance(u: Omit<UtteranceRecord, 'id' | 'outcome'>): number {
    const id = this.next();
    this.utterances.set(id, { ...u, id, outcome: null });
    return id;
  }
  getUtterance(id: number) {
    return this.utterances.get(id);
  }
  recentUtterances(profileId: number, limit: number) {
    return [...this.utterances.values()]
      .filter((u) => u.profileId === profileId)
      .reverse()
      .slice(0, limit);
  }
  setUtteranceOutcome(id: number, outcome: Outcome, pickedRank: number | null = null) {
    const u = this.utterances.get(id);
    if (u) {
      u.outcome = outcome;
      u.pickedRank = pickedRank;
    }
  }
  addBanditEvents(events: BanditEvent[]) {
    this.events.push(...events.map((e) => ({ ...e })));
  }
  getBanditEvents(utteranceId: number) {
    return this.events.filter((e) => e.utteranceId === utteranceId).map((e) => ({ ...e }));
  }
  setBanditReward(utteranceId: number, phraseId: number, reward: number) {
    for (const e of this.events) if (e.utteranceId === utteranceId && e.phraseId === phraseId) e.reward = reward;
  }
}

/** Creates a profile with the given phrases in its primary language. Returns ids by key. */
export function seedMemoryProfile(
  repo: MemoryRepo,
  profile: Omit<ProfileRecord, 'id'>,
  phrases: { key: string; meaningEn: string; text: string; icon: string; category: string; isEmergency?: boolean }[],
): { profileId: number; ids: Record<string, number> } {
  const profileId = repo.addProfile(profile);
  const ids: Record<string, number> = {};
  for (const p of phrases) {
    ids[p.key] = repo.createPhrase({
      profileId,
      meaningEn: p.meaningEn,
      textNative: p.text,
      lang: profile.languages[0] ?? 'en',
      category: p.category,
      icon: p.icon,
      isEmergency: Boolean(p.isEmergency),
    });
  }
  return { profileId, ids };
}
