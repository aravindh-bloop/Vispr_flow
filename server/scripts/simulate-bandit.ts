/**
 * Offline evaluation: does the bandit actually learn a speaker faster?
 *
 * Simulated speaker: the 24 starter phrases (Tamil), each with 2–4 habitual slurred forms (dropped endings,
 * swapped consonants). Intent depends on time of day (meals → food/water, 08:00 → medicine). Every
 * utterance adds fresh noise. An oracle caregiver gives feedback: ✓ if the first card is right, picks
 * the card if it's 2nd/3rd, otherwise taps the right tile.
 *
 * Policies, same utterances for each:
 *   (a) phonetic   — decoder + context priors, never learns
 *   (b) fixed      — Phase 2 learning: store variants, weight +0.05 / −0.03
 *   (c) bandit     — Phase 2B: store variants + contextual Thompson bandit (the production code path)
 *
 * Severity: mild   — each habitual form is 1 distortion of the phrase (dropped ending or swapped consonant)
 *           severe — each habitual form stacks 2–3 distortions; extra noise per utterance is more likely
 *
 * Usage: npm run simulate:bandit [-- --severity mild|severe --seeds 20 --n 300 --csv path.csv]
 */
import fs from 'node:fs';
import path from 'node:path';
import { mulberry32, type Rng } from '../src/bandit/rng.js';
import { MemoryArmStore } from '../src/bandit/store.js';
import { decode, type DecodePolicy } from '../src/decoder/phonetic.js';
import { MemoryRepo, seedMemoryProfile } from '../src/decoder/memory-repo.js';
import { syllabify } from '../src/decoder/syllables.js';
import { toPhonetic } from '../src/decoder/transliterate.js';
import { applyFeedback, learnVariant } from '../src/learning.js';
import { STARTER_PHRASES } from '../src/starter-phrases.js';
import { understandText } from '../src/understand.js';

const args = process.argv.slice(2);
const arg = (name: string, dflt: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const SEEDS = Number(arg('seeds', '20'));
const N = Number(arg('n', '300'));
const WINDOW = 50;
const SEVERITY = arg('severity', 'mild') === 'severe' ? 'severe' : 'mild';
const CSV = arg('csv', path.resolve(import.meta.dirname, `../../docs/bandit-simulation-${SEVERITY}.csv`));

const ROUTINE = [
  { type: 'medicine', time: '08:00' },
  { type: 'meal', time: '13:00' },
  { type: 'meal', time: '20:00' },
];

// ---------- the simulated speaker ----------
const CONFUSABLE: Record<string, string> = { t: 'k', k: 't', p: 't', n: 'm', m: 'n', l: 'r', r: 'l', s: 't', v: 'p', y: 'l' };
const pick = <T>(rng: Rng, xs: T[]): T => xs[Math.floor(rng() * xs.length)];

function syllablesOf(phon: string): string[] {
  return syllabify(phon).map((s) => s.text);
}
function dropEnding(phon: string, rng: Rng): string {
  const s = syllablesOf(phon);
  if (s.length <= 1) return phon;
  return s.slice(0, s.length - (s.length > 3 && rng() < 0.5 ? 2 : 1)).join('');
}
function swapConsonant(phon: string, rng: Rng): string {
  const s = syllabify(phon);
  const idx = s.map((x, i) => (CONFUSABLE[x.onset] ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return phon;
  const i = pick(rng, idx);
  return s.map((x, j) => (j === i ? CONFUSABLE[x.onset] + x.vowel + x.coda : x.text)).join('');
}
function slur(phon: string, rng: Rng): string {
  const ops = [dropEnding, swapConsonant];
  return pick(rng, ops)(phon, rng);
}

type Speaker = { forms: Record<string, string[]> };
function makeSpeaker(rng: Rng): Speaker {
  const forms: Record<string, string[]> = {};
  for (const p of STARTER_PHRASES) {
    const base = toPhonetic(p.ta);
    const stack = (n: number) => {
      let f = base;
      for (let i = 0; i < n; i++) f = slur(f, rng);
      return f;
    };
    const candidates =
      SEVERITY === 'mild'
        ? [dropEnding(base, rng), swapConsonant(base, rng), dropEnding(swapConsonant(base, rng), rng), stack(2)]
        : Array.from({ length: 4 }, () => stack(2 + Math.floor(rng() * 2)));
    const k = 2 + Math.floor(rng() * 3); // 2–4 habitual forms
    forms[p.key] = [...new Set(candidates)].slice(0, k);
  }
  return { forms };
}

const BASE_WEIGHT: Record<string, number> = { water: 3, toilet: 2, yes: 2.5, no: 2.5, pain: 1.5, food: 1.5, tired: 1.2, sleep: 1.2 };
function drawIntent(minutes: number, rng: Rng): string {
  const near = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    const d = Math.abs(minutes - (h * 60 + m));
    return Math.min(d, 1440 - d) <= 45;
  };
  const weights = STARTER_PHRASES.map((p) => {
    let w = BASE_WEIGHT[p.key] ?? 1;
    if (near('08:00') && p.category === 'medicine') w *= 8;
    if ((near('13:00') || near('20:00')) && p.category === 'food') w *= 4;
    if (p.isEmergency) w *= 0.3;
    return w;
  });
  let r = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) <= 0) return STARTER_PHRASES[i].key;
  return STARTER_PHRASES[0].key;
}

type Utterance = { minutes: number; intent: string; heard: string };
function makeUtterances(rng: Rng, speaker: Speaker): Utterance[] {
  return Array.from({ length: N }, () => {
    const minutes = 6 * 60 + Math.floor(rng() * 16 * 60); // 06:00–22:00
    const intent = drawIntent(minutes, rng);
    const forms = speaker.forms[intent];
    // Habit: the first form is the most common one.
    let heard = rng() < 0.5 ? forms[0] : pick(rng, forms);
    if (rng() < (SEVERITY === 'severe' ? 0.6 : 0.4)) heard = slur(heard, rng); // today's extra noise
    return { minutes, intent, heard };
  });
}

// ---------- running a policy ----------
type Step = { first: boolean; top3: boolean; spoke: boolean; spokeRight: boolean };

function run(policy: DecodePolicy | 'bandit' | 'bandit_greedy', utts: Utterance[], seed: number): Step[] {
  const repo = new MemoryRepo();
  const arms = new MemoryArmStore();
  const rng = mulberry32(seed * 7919 + 1);
  const { profileId, ids } = seedMemoryProfile(
    repo,
    { name: 'Sim', languages: ['ta', 'en'], replyLang: 'ta', routine: ROUTINE },
    STARTER_PHRASES.map((p) => ({ ...p, text: p.ta })),
  );

  return utts.map((u) => {
    const truth = ids[u.intent];
    if (policy === 'bandit_greedy') {
      // Same arms and updates as (c), but ranks by posterior mean: isolates the cost of exploration.
      const r = decode({ heardText: u.heard, phrases: repo.listPhrases(profileId), ctx: { localMinutes: u.minutes, routine: ROUTINE }, profileId, arms, rng, policy: 'bandit', explore: false });
      const uttId = repo.createUtterance({ profileId, heardText: u.heard, engineStt: null, engineDecoder: 'phonetic', topPhraseId: r.candidates[0]?.phraseId ?? null, confidence: r.topConfidence });
      repo.addBanditEvents(r.candidates.map((c) => ({ profileId, utteranceId: uttId, phraseId: c.phraseId, contextKey: c.contextKey, sampledTheta: c.theta ?? 0, rankShown: c.rank, reward: null })));
      const rank = r.candidates.findIndex((c) => c.phraseId === truth) + 1;
      applyFeedback({ repo, arms }, { utteranceId: uttId, phraseId: truth, outcome: rank === 1 ? 'confirmed' : 'picked' });
      const spoke = r.route === 'speak';
      return { first: rank === 1, top3: rank >= 1, spoke, spokeRight: spoke && rank === 1 };
    }
    if (policy === 'bandit') {
      const r = understandText({ repo, arms, rng }, { profileId, heardText: u.heard, localMinutes: u.minutes });
      const rank = r.candidates.findIndex((c) => c.phraseId === truth) + 1;
      const outcome = rank === 1 ? 'confirmed' : 'picked'; // rank 2–3 → card, 0 → tile (off-screen)
      applyFeedback({ repo, arms }, { utteranceId: r.utteranceId, phraseId: truth, outcome });
      const spoke = r.route === 'speak';
      return { first: rank === 1, top3: rank >= 1, spoke, spokeRight: spoke && rank === 1 };
    }

    const r = decode({ heardText: u.heard, phrases: repo.listPhrases(profileId), ctx: { localMinutes: u.minutes, routine: ROUTINE }, profileId, policy, rng });
    const rank = r.candidates.findIndex((c) => c.phraseId === truth) + 1;
    if (policy === 'fixed') {
      const phrases = repo.listPhrases(profileId);
      const chosen = phrases.find((p) => p.id === truth)!;
      learnVariant(repo, chosen, u.heard);
      repo.setPhraseWeight(truth, Math.min(1.5, chosen.weight + 0.05));
      const top = r.candidates[0];
      if (top && top.phraseId !== truth) {
        const wrong = phrases.find((p) => p.id === top.phraseId)!;
        repo.setPhraseWeight(wrong.id, Math.max(0.6, wrong.weight - 0.03));
      }
    }
    const spoke = r.route === 'speak';
    return { first: rank === 1, top3: rank >= 1, spoke, spokeRight: spoke && rank === 1 };
  });
}

// ---------- experiment ----------
const POLICIES: [string, DecodePolicy | 'bandit' | 'bandit_greedy'][] = [
  ['a_phonetic', 'none'],
  ['b_fixed_weights', 'fixed'],
  ['c_thompson_bandit', 'bandit'],
];
if (args.includes('--ablation')) POLICIES.push(['d_bandit_greedy', 'bandit_greedy']);
const windows = Math.ceil(N / WINDOW);
type Acc = { first: number[]; top3: number[]; spoke: number[]; spokeRight: number[] };
const results: Record<string, Acc> = {};
for (const [name] of POLICIES) results[name] = { first: Array(windows).fill(0), top3: Array(windows).fill(0), spoke: Array(windows).fill(0), spokeRight: Array(windows).fill(0) };

const started = Date.now();
for (let seed = 1; seed <= SEEDS; seed++) {
  const rng = mulberry32(seed);
  const utts = makeUtterances(rng, makeSpeaker(rng));
  for (const [name, policy] of POLICIES) {
    run(policy, utts, seed).forEach((s, i) => {
      const w = Math.floor(i / WINDOW);
      const acc = results[name];
      acc.first[w] += Number(s.first);
      acc.top3[w] += Number(s.top3);
      acc.spoke[w] += Number(s.spoke);
      acc.spokeRight[w] += Number(s.spokeRight);
    });
  }
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`.padStart(7);
const perWindow = (w: number) => SEEDS * Math.min(WINDOW, N - w * WINDOW);
console.log(`\nVispr Flow bandit simulation [${SEVERITY}] — ${SEEDS} simulated speakers × ${N} utterances (${((Date.now() - started) / 1000).toFixed(1)} s)\n`);
console.log('First-guess accuracy per 50-utterance window');
console.log('window      ' + POLICIES.map(([n]) => n.padStart(20)).join(''));
const csv = ['window,policy,first_guess_acc,top3_acc,auto_speak_rate,auto_speak_precision'];
for (let w = 0; w < windows; w++) {
  const label = `${w * WINDOW + 1}–${Math.min(N, (w + 1) * WINDOW)}`.padEnd(12);
  console.log(label + POLICIES.map(([n]) => pct(results[n].first[w] / perWindow(w)).padStart(20)).join(''));
  for (const [n] of POLICIES) {
    const a = results[n];
    csv.push([`${w * WINDOW + 1}-${Math.min(N, (w + 1) * WINDOW)}`, n, a.first[w] / perWindow(w), a.top3[w] / perWindow(w), a.spoke[w] / perWindow(w), a.spoke[w] ? a.spokeRight[w] / a.spoke[w] : ''].join(','));
  }
}
const last = windows - 1;
console.log('\nLast window detail');
console.log('policy               top-3 acc   auto-spoken   auto-speak precision');
for (const [n] of POLICIES) {
  const a = results[n];
  console.log(`${n.padEnd(20)} ${pct(a.top3[last] / perWindow(last))}     ${pct(a.spoke[last] / perWindow(last))}       ${a.spoke[last] ? pct(a.spokeRight[last] / a.spoke[last]) : '    n/a'}`);
}
fs.mkdirSync(path.dirname(CSV), { recursive: true });
fs.writeFileSync(CSV, csv.join('\n') + '\n');
console.log(`\nCSV → ${path.relative(process.cwd(), CSV)}`);
