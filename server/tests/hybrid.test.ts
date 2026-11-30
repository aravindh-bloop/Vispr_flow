import { describe, expect, it } from 'vitest';
import type { LlmDecoder } from '../src/decoder/llm';
import { applyFeedback } from '../src/learning';
import { understand, understandText } from '../src/understand';
import { AFTERNOON, freshSpeaker } from './helpers';
import { mulberry32 } from '../src/bandit/rng';

/** Test double standing in for the remote model; the real adapters are contract-tested in llm-client.test.ts. */
const scripted =
  (out: Awaited<ReturnType<LlmDecoder>>): LlmDecoder =>
  async () =>
    out;

describe('hybrid understand', () => {
  it('slurred "tell Karthik bring glasses" → free-text candidate → confirm → saved as a custom phrase the keyless decoder then finds', async () => {
    const s = freshSpeaker();
    const llm = scripted([
      { textEn: 'Tell Karthik to bring my glasses', textReply: 'கார்த்திக்கை கண்ணாடி கொண்டு வரச் சொல்லுங்க', phraseId: null, confidence: 0.9 },
      { textEn: 'Call my family', textReply: 'வீட்டுல எல்லாரையும் கூப்பிடுங்க', phraseId: s.ids.family, confidence: 0.2 },
      { textEn: 'I want water', textReply: 'தண்ணி வேணும்', phraseId: s.ids.water, confidence: 0.1 },
    ]);
    const r = await understand(
      { ...s, llm },
      { profileId: s.profileId, heardText: 'kathi kannadi kondu va', localMinutes: AFTERNOON, replyLang: 'ta' },
    );
    expect(r.decoderEngine).toBe('hybrid');
    const free = r.candidates[0];
    expect(free.freeText).toBe(true);
    expect(free.phraseId).toBeNull();
    expect(free.confidence).toBeCloseTo(0.765, 3);
    expect(r.route).toBe('pick');
    expect(free.texts.ta).toContain('கண்ணாடி');

    const fb = applyFeedback(s, {
      utteranceId: r.utteranceId,
      phraseId: null,
      outcome: 'confirmed',
      freeText: { en: free.meaningEn, native: free.texts.ta },
    });
    const created = s.repo.listPhrases(s.profileId).find((p) => p.id === fb.phraseId)!;
    expect(created.meaningEn).toBe('Tell Karthik to bring my glasses');
    expect(created.category).toBe('custom');
    expect(created.textNative).toContain('கண்ணாடி');
    expect(created.variants[0].heardText).toBe('kathi kannadi kondu va');

    const again = understandText(s, { profileId: s.profileId, heardText: 'kathi kannadi kondu va', localMinutes: AFTERNOON });
    expect(again.candidates[0].phraseId).toBe(created.id);
  });

  it('a medicine candidate never auto-speaks, even at full LLM + phonetic confidence', async () => {
    const s = freshSpeaker();
    for (let i = 0; i < 3; i++) {
      const u = understandText(s, { profileId: s.profileId, heardText: 'maathirai venum', localMinutes: AFTERNOON });
      applyFeedback(s, { utteranceId: u.utteranceId, phraseId: s.ids.medicine, outcome: 'confirmed' });
    }
    expect(understandText(s, { profileId: s.profileId, heardText: 'maathirai venum', localMinutes: AFTERNOON }).route).toBe('speak'); // keyless is unchanged
    const llm = scripted([{ textEn: 'I need my medicine', textReply: 'மாத்திரை வேணும்', phraseId: s.ids.medicine, confidence: 1 }]);
    const r = await understand({ ...s, llm }, { profileId: s.profileId, heardText: 'maathirai venum', localMinutes: AFTERNOON });
    expect(r.candidates[0].phraseId).toBe(s.ids.medicine);
    expect(r.candidates[0].confidence).toBe(0.79);
    expect(r.candidates[0].medicalCapped).toBe(true);
    expect(r.route).toBe('pick');
  });

  it('emergency keywords still trigger emergency under the cap', async () => {
    const s = freshSpeaker();
    const llm = scripted([{ textEn: "I can't breathe", textReply: 'மூச்சு விட முடியல', phraseId: s.ids.breathe, confidence: 1 }]);
    const r = await understand({ ...s, llm }, { profileId: s.profileId, heardText: 'மூச்சு விட முடியல', localMinutes: AFTERNOON });
    expect(r.emergency).toBe(true);
    expect(r.candidates[0].phraseId).toBe(s.ids.breathe);
  });

  it('LLM failure (null) → exactly the keyless result', async () => {
    const a = freshSpeaker(5);
    const b = freshSpeaker(5);
    const viaHybrid = await understand(
      { ...a, llm: scripted(null) },
      { profileId: a.profileId, heardText: 'tha nni venu', localMinutes: AFTERNOON },
    );
    const keyless = understandText(b, { profileId: b.profileId, heardText: 'tha nni venu', localMinutes: AFTERNOON });
    const strip = (r: typeof keyless) => ({ c: r.candidates, route: r.route, emergency: r.emergency, engine: r.decoderEngine });
    expect(strip(viaHybrid)).toEqual(strip(keyless));
  });

  it('no LLM configured → understand() equals understandText()', async () => {
    const a = { ...freshSpeaker(), rng: mulberry32(9) };
    const b = { ...freshSpeaker(), rng: mulberry32(9) };
    const r1 = await understand({ ...a, llm: null }, { profileId: a.profileId, heardText: 'vali', localMinutes: AFTERNOON });
    const r2 = understandText(b, { profileId: b.profileId, heardText: 'vali', localMinutes: AFTERNOON });
    expect(r1.candidates).toEqual(r2.candidates);
    expect(r1.route).toBe(r2.route);
  });

  it('the LLM receives the speaker context the spec asks for', async () => {
    const s = freshSpeaker();
    const u = understandText(s, { profileId: s.profileId, heardText: 'saapaa', localMinutes: AFTERNOON });
    applyFeedback(s, { utteranceId: u.utteranceId, phraseId: s.ids.food, outcome: 'picked' });
    s.repo.turns.push({ sessionId: 'sess', role: 'listener', text: 'Are you hungry?' });
    let seen: Parameters<LlmDecoder>[0] | undefined;
    await understand(
      { ...s, llm: async (i) => ((seen = i), null) },
      { profileId: s.profileId, heardText: 'saapaa', sessionId: 'sess', localMinutes: 13 * 60 + 5 },
    );
    expect(seen!.localTime).toBe('13:05');
    expect(seen!.phrases).toHaveLength(24);
    expect(seen!.pairs[0]).toMatchObject({ heardText: 'saapaa', phraseId: s.ids.food });
    expect(seen!.turns).toEqual([{ role: 'listener', text: 'Are you hungry?' }]);
    expect(seen!.phonetic.length).toBeGreaterThan(0);
  });
});
