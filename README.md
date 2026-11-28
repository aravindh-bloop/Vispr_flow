# Vispr Flow

Voice-first web app for people with dysarthria: the speaker talks, Vispr Flow works out what they mean and says it clearly to the listener, in the listener's language — and learns each speaker's speech from caregiver confirmations.

## Run

```bash
docker compose up
```

Then open http://localhost:3000.

**Keys are optional.** With no `.env` the app runs entirely on its local engine (on-device Whisper + our phonetic decoder + browser speech). Copy `.env.example` to `.env` and add keys for higher accuracy.

## How Vispr Flow understands (keyless)

1. **Speech → text:** local Whisper (`Xenova/whisper-base`, on the server, offline) or Wispr Flow when a key is set.
2. **Text → phonetics:** Tamil script, Devanagari and romanised text all map to one lossy phonetic form
   (`தண்ணி` = `thanni` = `tani`). It deliberately merges what dysarthria blurs: voicing (k/g, t/d, p/b), aspiration,
   retroflex vs dental, vowel length, doubled letters.
3. **Phonetics → phrase:** weighted syllable edit distance tuned for dysarthria (dropped endings are cheap,
   repetitions and fillers are cheap) + Jaro-Winkler. Each phrase is matched against its native text, its English
   meaning, their single words and sub-phrases, and every slurred variant this speaker has had confirmed.
4. **Chance correction:** unrelated texts score ≈0.48 similarity by chance (measured on the phrase bank), so only
   similarity above 0.45 counts as evidence.
5. **Context:** routine (meal/medicine time), how often a phrase is used, and whether the listener just asked a question.
6. **Calibrated confidence → route:** ≥ 0.80 speak it · 0.50–0.80 show 3 cards · < 0.50 retry + tiles.
   Emergency keywords (வலி / dard / help / மூச்சு / saans / fell …) are flagged in any script.

## How Vispr Flow learns

Vispr Flow adapts to each speaker with a **contextual bandit (Thompson sampling)** that learns online from every
confirmation — no model retraining, all server-local. (It is not deep RL.)

| RL term | In Vispr Flow |
|---|---|
| Agent | The candidate ranker |
| Context (state) | time-of-day bucket (med / meal / morning / day / evening / night) × listener-asked-a-question × phonetic-similarity bucket |
| Arms (actions) | Each phrase that can be offered |
| Reward | `1` confirmed ✓ or picked as first card · `0.5` picked as 2nd/3rd card · `0` rejected ✗ or retry |
| Policy | Thompson sampling over Beta posteriors (Marsaglia–Tsang Gamma sampler) |
| Update | Online, right after each feedback event, on the context arm and the phrase's global arm, with 0.98 forgetting so it tracks recovery |

Safety: sampling only reorders cards in the "pick" range. Whether to **auto-speak** is decided on posterior
*means*, so exploration can never speak an unconfirmed guess, and nothing auto-speaks before it has been confirmed
at least once. Confirmed heard forms are also stored as the speaker's own slurred variants.

### Does it learn? Offline simulation

`npm run simulate:bandit -- --severity mild|severe` — 20 simulated speakers × 300 utterances; each of the 24 phrases
has 2–4 habitual slurred forms (dropped endings, swapped consonants), intent follows the time of day, and an oracle
caregiver gives feedback. First-guess accuracy per 50-utterance window:

| Utterances | mild: phonetic only | mild: fixed weights | mild: **Thompson bandit** | severe: phonetic only | severe: fixed weights | severe: **Thompson bandit** |
|---|---|---|---|---|---|---|
| 1–50    | 92.9% | 92.7% | 82.5% | 73.8% | 79.0% | 69.4% |
| 51–100  | 91.6% | 91.8% | 87.1% | 72.8% | 79.1% | 72.4% |
| 101–150 | 91.2% | 94.9% | 91.1% | 76.2% | 84.5% | 79.4% |
| 151–200 | 91.8% | 94.5% | 91.4% | 75.5% | 85.5% | 81.8% |
| 201–250 | 92.0% | 96.4% | 92.6% | 74.6% | 89.2% | 83.5% |
| 251–300 | 91.6% | 96.5% | 93.9% | 75.1% | 89.6% | 85.0% |

Honest reading: learning clearly helps (severe: 69% → 85%), but in this simulation the Thompson bandit does **not**
beat simple fixed weights on first-guess accuracy. A diagnostic run (`--ablation`, ranking by the bandit's posterior
mean instead of a sample) matches fixed weights (96.1% mild / 87.6% severe), so the gap is the cost of exploration:
here the caregiver always reveals the right phrase (card or tile), so exploring buys little. Raw data:
`docs/bandit-simulation-*.csv`.

## Credits

_To be filled in as third-party snippets are used._
