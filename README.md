# Vispr Flow

Voice-first web app for people with dysarthria: the speaker talks, Vispr Flow works out what they mean and says it clearly to the listener, in the listener's language — and learns each speaker's speech from caregiver confirmations.

## Run

```bash
docker compose up
```

Then open http://localhost:3000.

**Keys are optional.** With no `.env` the app runs entirely on its local engine (on-device Whisper + our phonetic decoder + browser speech). Copy `.env.example` to `.env` and add keys for higher accuracy.

## Using it

1. **Setup (caregiver):** tap the mic and describe the speaker, e.g. *"His name is Murugan, wife Lakshmi, son Karthik,
   speaks Tamil and English, lunch at 1, BP tablet at 8."* Check the cards (everything is editable), then have the
   speaker say 10 starter phrases. Each one becomes a confirmed sample of their voice. Judges: **Load demo speaker
   (Murugan)** skips all of this and comes with pre-learned slurred forms.
2. **Speak:** tap once and speak. Pauses are fine: it waits until 4 s of silence after speech.
   - Confident (≥ 80%): it says the phrase aloud in the listener's language (தமிழ் / English / हिंदी toggle); tap ✓ within
     8 s to teach it.
   - Unsure (50–80%): three big cards; tap one, or say your "yes" while the right one lights up.
   - Lost (< 50%): "please say it again" plus a grid of tiles; after two misses the caregiver can say or type the meaning.
   - Emergency words jump straight to the emergency screen.
3. **Tiles:** a 2×6 grid of the speaker's most-used phrases (tap → spoken instantly) with a fixed red **SOS** tile.
   After 3 failed attempts within 2 minutes the app says *"Let's rest. Use the tiles."* and stops listening
   automatically for 2 minutes.
4. **Emergency:** an emergency word (வலி / dard / help / மூச்சு / saans / fell …), an emergency phrase, or the SOS
   tile starts a 5-second countdown with a giant CANCEL (cancels are logged as false alarms). Then the caregiver is
   alerted with what was said, the time, and a Google Maps link to the phone's location:
   - **SMS** when Twilio is configured (`TWILIO_*` in `.env`) and the caregiver's phone is set;
   - otherwise the screen says plainly that SMS isn't set up and offers a **WhatsApp** button with the message
     ready to send (no keys needed).
5. **Offline:** a service worker keeps the app shell, and the profile and phrase bank are cached in IndexedDB. With no
   internet the banner says *"Offline — tiles and SOS still work"*: tiles speak with the on-device voice, SOS
   builds the WhatsApp message on the phone, and tile taps and alerts are queued and synced when the connection
   returns.
6. **Conversation (doctor visit):** "Speaker talks" runs the full speak flow; "Reply" transcribes the listener and
   shows it large, reading it aloud slowly for the speaker (translated into the speaker's language when an AI decoder
   key is set; shown as heard otherwise). Every turn is saved and given to Wispr Flow / the AI decoder as context,
   and a listener's question boosts yes/no answers. Share the transcript with one tap.
   **Call mode:** put a phone call on speaker; Vispr Flow speaks for you and captions what the other person says.
7. **Progress:** *understood on the first try today* (auto-spoken and kept, ✓, or the first card picked ÷ all spoken
   attempts; tiles excluded), a 14-day trend, the learning curve (rolling 20 attempts), speech forms learned, the
   phrases misunderstood most (with what was heard) and a CSV export for a speech therapist.
8. It learns from every ✓, card and tile. Say the same thing again later and it shows
   *"Understood faster than last time: 28% → 82%"*.

## How Vispr Flow understands (keyless)

1. **Speech → text:** local Whisper (`Xenova/whisper-base`, on the server, offline) or Wispr Flow when a key is set.
2. **Text → phonetics:** Tamil script, Devanagari and romanised text all map to one lossy phonetic form
   (`தண்ணி` = `thanni` = `tani`). It deliberately merges what dysarthria blurs: voicing (k/g, t/d, p/b), aspiration,
   retroflex vs dental, vowel length, doubled letters.
3. **Phonetics → phrase:** weighted syllable edit distance tuned for dysarthria (dropped endings are cheap,
   repetitions and fillers are cheap) + Jaro-Winkler. Each phrase is matched against its native text, its English
   meaning, their single words and sub-phrases, and every slurred variant this speaker has had confirmed.
4. **Chance correction:** unrelated phrases score ~0.48 similarity by chance, so only similarity above 0.45 counts
   as evidence, and the confidence softmax runs over the top 8 candidates.
5. **Context:** routine (meal/medicine time), how often a phrase is used, and whether the listener just asked a question.
6. **Calibrated confidence → route:** ≥ 0.80 speak it · 0.50–0.80 show 3 cards · < 0.50 retry + tiles.
   Emergency keywords (வலி / dard / help / மூச்சு / saans / fell …) are flagged in any script, and the emergency
   phrase (keyword match, or any emergency phrase at ≥ 0.35 confidence) is always card 1.

## Cloud engines (optional keys)

Every step works keyless; a key only *adds* quality, and any cloud failure (timeout, bad key, refusal, invalid
output) falls back to the local engine for that request. The engine banner always shows what is active.

| Step | Keyless | With a key | Key / settings |
|---|---|---|---|
| Speech → text | Whisper (on server) | Wispr Flow REST, with the speaker's languages, names, learned variants and conversation as context | `WISPR_API_KEY` |
| Meaning | Phonetic decoder + bandit | **Hybrid:** an LLM proposes 3 readings (incl. open-ended sentences like *"tell Karthik to bring my glasses"*), fused with the phonetic scores | `LLM_PROVIDER=gemini\|openai` + `GEMINI_API_KEY` / `OPENAI_API_KEY` |
| Setup parsing | Rule-based parser | LLM extraction to JSON | same as above |
| Voice | Browser `speechSynthesis` | Sarvam text-to-speech | `SARVAM_API_KEY` |

**Hybrid fusion:** an LLM reading that matches a phrase scores `0.6·LLM + 0.4·phonetic`; a new free-text sentence
scores `0.85·LLM` (ungrounded, so penalised). Confirming a free-text sentence saves it as a custom phrase, so next
time the keyless decoder knows it too. **Medical safety:** anything about pain, medicine, doses, breathing or a body
part is capped at 0.79, so it is never auto-spoken: the speaker always confirms. Emergency words still trigger
the emergency flow. The LLM gets the phrase bank, this speaker's 30 most recent confirmed (heard → meant) pairs,
routine, local time, the last 6 conversation turns and the phonetic top 3, and returns schema-validated JSON
(Gemini `responseJsonSchema` / OpenAI Responses `json_schema` strict, then zod). Requests to OpenAI use `store: false`.

Models, endpoints and timeouts are configurable (see `.env.example`); defaults follow the providers' current docs:
`gemini-3.8-flash`, `gpt-6-luna`, Sarvam `bulbul:v3`.

## How Vispr Flow learns

Vispr Flow uses **a contextual bandit with safe exploration: the first guess is always the best-known answer;
exploration happens only among the alternative cards.** It learns online from every confirmation, with no model
retraining, all server-local. (It is not deep RL.)

| RL term | In Vispr Flow |
|---|---|
| Agent | The candidate ranker |
| Context (state) | time-of-day bucket (med / meal / morning / day / evening / night) × listener-asked-a-question × phonetic-similarity bucket |
| Arms (actions) | Each phrase that can be offered |
| Reward | `1` confirmed ✓ or picked as first card · `0.5` picked as 2nd/3rd card · `0` rejected ✗ or retry |
| Policy | Card 1: highest posterior-mean score `evidence × contextPrior × (0.5 + mean)`. Cards 2–3: Thompson sampling over Beta posteriors (Marsaglia–Tsang Gamma sampler) |
| Update | Online, right after each feedback event, on the context arm and the phrase's global arm, with 0.98 forgetting |

Confirmed heard forms are also stored as the speaker's own slurred variants (shared with the fixed-weight baseline).

**What it actually gives us** (measured below, not assumed):
- **Per-context learning:** separate evidence for meal time vs medicine time vs "the listener just asked a question",
  instead of one global weight per phrase.
- **Decay:** old evidence fades (×0.98 per update), so the model tracks a speaker whose speech changes during recovery.
- **Calibrated confidence for speak / pick / retry:** posterior means feed the confidence that decides auto-speak, so
  nothing auto-speaks before it has been confirmed, and exploration never changes what gets spoken.

It does **not** beat simple fixed weights on first-guess accuracy in our simulation.

### Offline simulation

`npm run simulate:bandit -- --severity mild|severe`: 20 simulated speakers × 300 utterances. Each of the 24 phrases
has 2–4 habitual slurred forms (dropped endings, swapped consonants; *severe* stacks 2–3 per form), intent follows
the time of day, and an oracle caregiver gives feedback (✓ / pick a card / tap a tile). First-guess accuracy:

| Policy | mild, first 50 | mild, last 50 | severe, first 50 | severe, last 50 |
|---|---|---|---|---|
| (a) phonetic only, no learning | 93.5% | 92.4% | 76.0% | 77.3% |
| (b) fixed weights (+0.05 / −0.03) | 91.9% | 96.7% | 78.1% | 89.9% |
| (c) Thompson sampling on every card | 83.5% | 95.3% | 69.6% | 85.0% |
| **(d) greedy card 1 + Thompson cards 2–3 (shipped)** | **90.6%** | **96.3%** | **75.8%** | **87.7%** |

How to read it: learning clearly helps (severe: 76% → 88%). Making card 1 greedy removes most of the early cost of
exploring (severe first 50: 69.6% → 75.8%). Fixed weights are still level or slightly ahead on first-guess accuracy
(severe last 50: 89.9% vs 87.7%), partly because here the caregiver always reveals the right phrase, so exploration
has little to discover. Auto-speak precision in the last window is ≥ 99.4% for every learning policy. Raw data,
including top-3 accuracy and auto-speak rate: `docs/bandit-simulation-*.csv`.

## Credits

_To be filled in as third-party snippets are used._
