# Vispr Flow

[![CI](https://github.com/aravindh-bloop/Vispr_flow/actions/workflows/ci.yml/badge.svg)](https://github.com/aravindh-bloop/Vispr_flow/actions/workflows/ci.yml)
![tests](https://img.shields.io/badge/tests-347%20unit%20%2B%2012%20e2e-brightgreen)
![coverage](https://img.shields.io/badge/coverage%20(server%20lines)-84.8%25-green)
![a11y](https://img.shields.io/badge/axe%20WCAG%202.1%20AA-0%20serious-brightgreen)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Voice-first communication for people with dysarthria** (slow, slurred or broken speech after a stroke, or with
cerebral palsy, Parkinson's or ALS). The speaker talks; Vispr Flow works out what they mean and says it clearly to
the listener, in the listener's language. It learns each speaker's own speech from caregiver confirmations.

*Scaler × Wispr Flow "India Runs on Voice", Round 2. Theme: **Everyday access for all**.*

## Quickstart (60 seconds)

```bash
git clone https://github.com/aravindh-bloop/Vispr_flow.git && cd Vispr_flow
docker compose up          # no keys, no .env needed
```

Open **http://localhost:3000**. The first build takes about 8 minutes (it downloads Whisper-small ~240 MB and three
Piper voices ~195 MB once); after that it starts in seconds and works offline. The image is 1.2 GB unpacked (0.70 GB
compressed). Everything runs on the local engine: Whisper speech recognition, our phonetic decoder, offline neural
voices. Keys are optional upgrades (see [Configuration](#configuration)).

Microphones need `localhost` or HTTPS. For a phone, see [Using a phone](#using-a-phone).

## Try saying

Tap **▶ Load demo speaker (Murugan)**, tap the big yellow button and try (also listed in the app under 💡 *Try saying…*):

| Say | You get |
|---|---|
| **"sleep me"** | *"I want to sleep."* (broken English made a full sentence) |
| **"thanni venum please"** | *"தண்ணி வேணும்."* (Tamil + English mixed) |
| **"coffee me"** | *"I would like some coffee, please."* |
| **"நான் தூங்கு இப்போ"** | *"நான் இப்போ தூங்கணும்."* |
| **"मैं सो अभी"** | *"मुझे अभी सोना है।"* |
| **"thanni venum"** (Murugan's slurred *"tha nni"*) | a learned phrase, spoken at once with ✓ / ✗ |
| **"எனக்கு தலை வலிக்குது"** | a short pain check-in (the speaker decides if it is an emergency) |

Errors ("say it again") are shown, never spoken. The app's voice is the speaker's voice.

## Two pipelines

Every stage runs on a **local engine with no keys**, and uses a **cloud engine** when you add one. A startup check
confirms each key (one cheap request, 3 s) and falls back to local if it is rejected; a failure mid-session falls back for
that request and the banner says so. Placeholders like `your_key_here` count as not set.

| Stage | Local engine (default) | Cloud engine | Enable | If it fails |
|---|---|---|---|---|
| Speech → text | Whisper small | Wispr Flow | `WISPR_API_KEY` | local Whisper |
| Understanding | phonetic decoder + bandit | Gemini / OpenAI fused with phonetic | `LLM_PROVIDER` + key | phonetic result |
| Voice | Piper (ta, hi, en) | Sarvam | `SARVAM_API_KEY` | Piper |
| Alerts | WhatsApp link | Twilio SMS | `TWILIO_*` | WhatsApp link |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the diagram and fallback rules.

## Architecture

```
  Browser (React PWA, works offline for tiles + SOS)          Server (Node + Express, one container, port 3000)
 ┌────────────────────────────────────────────┐            ┌──────────────────────────────────────────────────────┐
 │ Recorder: noise check, never cuts off,      │  16 kHz    │ STT ─┬─ Wispr Flow (key)   ─┐ any failure → local     │
 │ 4 s end-of-speech, 16 kHz WAV               ├──WAV──────▶│      └─ Whisper (local) ◀─┘                          │
 │                                             │            │        │ transcript                                 │
 │ Speak · Cards · Tiles · SOS · Conversation  │            │ Phonetic decoder: transliterate → syllables →      │
 │ Progress · Setup                            │◀─JSON──────┤   weighted distance → chance correction → context  │
 │                                             │ candidates │   → contextual bandit → calibrated confidence      │
 │ Voice: /api/tts (Sarvam key, else Piper)    │ + route    │        │  (+ LLM readings fused, when keyed)         │
 │ IndexedDB cache + offline action queue      │            │ Learning: variants + bandit arms (SQLite /data)    │
 └────────────────────────────────────────────┘            │ Emergency: Twilio SMS (key) or WhatsApp link       │
                                                            └──────────────────────────────────────────────────────┘
```

| Step | Local engine (default, keyless) | Cloud engine (if key set) |
|---|---|---|
| Speech → text | Whisper `Xenova/whisper-small` (8-bit) in Node via transformers.js, decoding in the language selected in the app; model baked into the image | Wispr Flow REST API with `language`, `context.dictionary_context`, `context.conversation` |
| Meaning | Phonetic decoder + contextual bandit | LLM (Gemini or OpenAI, strict JSON) **fused** with the phonetic scores |
| Voice | Piper neural voices on the server (`ta_IN-google-medium`, `hi_IN-pratham-medium`, `en_GB-alba-medium`), ~0.1 s per sentence; the browser voice only if the server can't be reached | Sarvam text-to-speech (Piper on any error) |
| Emergency alert | WhatsApp click-to-chat link with location | Twilio SMS |
| Storage, learning, tiles, progress | SQLite on the server, IndexedDB in the browser | same |

**Rule:** the cloud engine only *adds* quality. Every feature works end to end on the local engine, and any cloud
error (timeout, bad key, refusal, invalid output) falls back to it for that request. The banner always shows what is active.

## What makes it technical

- **Phonetic meaning decoder, in-house and keyless.** Tamil script, Devanagari and romanised text all map to one
  deliberately lossy phonetic form (`தண்ணி` = `thanni` = `tani`). The form merges what dysarthria blurs: voicing,
  aspiration, retroflex vs dental, vowel length, doubled letters. A syllable edit distance tuned for dysarthria
  (dropped endings and fillers are cheap) is combined 0.7 / 0.3 with Jaro-Winkler. Each phrase is matched against
  its native text, its English meaning, their words and sub-phrases, and every slurred form this speaker has
  confirmed.
- **Chance-corrected, calibrated confidence.** Unrelated phrases score ~0.48 similarity by chance (measured on the
  phrase bank), so only similarity above 0.45 counts as evidence. The confidence softmax runs over the top 8
  candidates. The routes are ≥ 0.80 speak, 0.50–0.80 three cards, and < 0.50 retry + tiles.
- **Learning from every confirmation.** Confirmed heard forms become the speaker's own variants. A **contextual
  bandit with safe exploration** (Beta posteriors per phrase × time-of-day × listener-question × similarity) learns
  how reliable each match is. Card 1 is always the best-known answer; Thompson sampling only orders cards 2–3.
  Evidence decays ×0.98 per update, so it tracks a speaker whose speech changes during recovery.
- **Context:** meal and medicine times from the routine, phrase frequency, and the listener's last question (which
  boosts yes/no and related phrases).
- **Wispr Flow used properly:** the speaker's languages (never auto-detect), family names, places, learned slurred
  variants and native phrase texts go in `dictionary_context`. The last 6 conversation turns go in
  `context.conversation`.
- **Safety by design.**
  - Nothing auto-speaks before it has been confirmed at least once. Exploration never changes what gets spoken.
  - With an LLM, anything about **pain, medicine, doses, breathing or a body part is capped at 0.79**, so the speaker always confirms it.
  - Emergency words in any script force the emergency phrase to card 1 and start a 5 s cancellable countdown.
  - After 3 failures in 2 minutes the app suggests resting with tiles.
- **A recorder that never cuts the speaker off.** It checks noise in the first 500 ms and switches to tap-to-stop in
  loud rooms. It shows "Still listening…" during pauses and stops only after 4 s of silence, a tap, or 60 s. Silence
  is trimmed before Whisper and runaway repeats are collapsed (Whisper otherwise loops on long silent tails).
- **Offline:** a service worker caches the app shell and IndexedDB caches the phrase bank. Tile taps and alerts are
  queued and synced on reconnect.
- **Tested:** 304 server and 43 client tests (`npm test`) plus 12 Playwright browser tests (`npm run test:e2e`), covering the decoder, bandit, fusion and medical cap, the parsers, WAV
  round trip, the request contracts for every cloud API, progress metrics, and offline alert parity. End-to-end runs in
  headless Chromium with a fake microphone.

### Choosing the speech model (measured)

We compared Whisper sizes on 16 sentences (6 Tamil, 6 English, 4 Hindi), each spoken **clean** and **degraded**
(slowed 30%, muffled, background noise) as a rough stand-in for slurred speech. Test speech was generated with the
Piper voices, so this is **not** dysarthric speech; it shows relative model quality, not real-world accuracy.

| Model | Tamil character errors | Hindi | English | Time per sentence (CPU) | Size |
|---|---|---|---|---|---|
| whisper-base (before) | 21–26% | 89–93% (wrote Urdu script) | 2% | ~0.9 s | ~80 MB |
| **whisper-small (now)** | **10–13%** | **15–18%** | 2% | ~2.3 s | ~240 MB |
| whisper-large-v3-turbo | 16–20% | 1% | 2% | ~4.4 s | 1.1 GB |

Whisper now also decodes in the **language selected in the app**. Before, it was always told the speaker's first
language, so English speech for a Tamil speaker came out as Tamil-script nonsense. Through the whole pipeline on the
same clips: saved phrases are spoken in all three languages, new sentences are said as heard, and pain words
(வலி, दर्द, pain) start the emergency countdown.

### How it learns (contextual bandit)

| RL term | In Vispr Flow |
|---|---|
| Agent | The candidate ranker |
| Context (state) | time-of-day bucket (med / meal / morning / day / evening / night) × listener-asked-a-question × phonetic-similarity bucket |
| Arms (actions) | Each phrase that can be offered |
| Reward | `1` confirmed ✓ or picked as first card · `0.5` picked as 2nd/3rd card · `0` rejected ✗ or retry |
| Policy | Card 1: highest posterior-mean score `evidence × contextPrior × (0.5 + mean)`. Cards 2–3: Thompson sampling over Beta posteriors (Marsaglia–Tsang Gamma sampler) |
| Update | Online, right after each feedback event, on the context arm and the phrase's global arm, with 0.98 forgetting |

It is a contextual bandit, not deep RL. **It does not beat simple fixed weights on first-guess accuracy** in our
simulation. What it gives us is per-context learning, forgetting, and posterior means for the auto-speak decision.
`npm run simulate:bandit -- --severity mild|severe` runs 20 simulated speakers × 300 utterances (24 phrases with 2–4
habitual slurred forms each). First-guess accuracy:

| Policy | mild, first 50 | mild, last 50 | severe, first 50 | severe, last 50 |
|---|---|---|---|---|
| (a) phonetic only, no learning | 93.5% | 92.4% | 76.0% | 77.3% |
| (b) fixed weights (+0.05 / −0.03) | 91.9% | 96.7% | 78.1% | 89.9% |
| (c) Thompson sampling on every card | 83.5% | 95.3% | 69.6% | 85.0% |
| **(d) greedy card 1 + Thompson cards 2–3 (shipped)** | **90.6%** | **96.3%** | **75.8%** | **87.7%** |

- **Learning helps:** severe goes from 76% to 88%.
- **A greedy card 1 removes most of exploration's early cost:** severe first 50 goes from 69.6% to 75.8%.
- **Fixed weights stay level or slightly ahead**, partly because the simulated caregiver always reveals the right phrase.
- **Auto-speak precision** is ≥ 99.4% for every learning policy.
- **Raw data:** `docs/bandit-simulation-*.csv`.

## Using it

**Simple by design:** one big **Tap and speak** button. Under it are **Quick phrases** (one-tap picture cards),
**Call** and **SOS**, then small links to *Train my voice*, *Progress* and *Settings*, and a short **💡 Try
saying…** list. The app's voice is the speaker's voice: it says only what the speaker means. Errors and prompts
("say it again", card lists, reminders) are shown on screen, never read aloud. The only exception is the health
check-in questions.

**Broken speech → full sentences** (built in, no key): about 20 everyday needs (water, food, sleep, toilet,
medicine, cold, blanket, hot, fan, TV, light, family, doctor, sit, lie down, outside, home, bath, tea/coffee, thanks)
are recognised from one keyword in English, Tamil (script or romanised), Hindi or **mixed Tamil + English**. Examples:
*"sleep me"* → "I want to sleep.", *"thanni venum please"* → "தண்ணி வேணும்.", *"coffee me"* → "I would like some
coffee, please.", *"TV on"* → "Please turn on the TV." A phrase the speaker taught always wins over the built-in
sentence. Mixed transcripts are shown with **English words in English** ("தண்ணி வேணும் please", "doctor-ஐ").

**Call** (phone on speaker, or face to face): turn on the small **🔊 Speaker (listening)** switch to see what the
other person says, captioned and never read aloud. Tap **🎤 Reply**, say it however it comes out, and Vispr Flow says
one clear sentence out loud in their language, then Speaker listens again.

1. **Setup (caregiver):** describe the speaker by voice or by typing, e.g. *"His name is Murugan, wife Lakshmi, son
   Karthik, speaks Tamil and English, lunch at 1, BP tablet at 8."* Fix anything on the big cards by typing, or tap
   🎤 Say on one card to re-say just that part (only that field changes). Add an emergency contact. Then have the speaker say 10 starter phrases; each becomes a confirmed sample of their voice.
2. **Speak:** tap once and speak. The language toggle (தமிழ் / English / हिंदी) sets the app's language: the screen,
   the language Whisper listens for, and the voice. Every result is **said aloud**.
   - **A saved phrase, confidently (≥ 80%, or said word for word):** spoken. Tap ✓ within 8 s to teach it.
   - **Telegraphic speech is repaired** into one complete, polite sentence with the same meaning, shown as
     *Heard: "i sleep now" → Saying: "I want to sleep now"*:
     1. **Phrase bank first:** if the content words are exactly a saved phrase (in the spoken language or its
        English meaning), that phrase's full sentence is said, keeping a "now"/"later" the speaker said.
     2. **With an AI key:** one short, polite sentence in the listener's language. It is used **only if** a safety
        check finds nothing added (no new content words, names, numbers, times or symptoms; ≤ 12 words; for
        medical content, grammar words only). Otherwise step 3 applies.
     3. **Keyless rules (en / ta / hi):** "I *verb* now" → "I want to *verb* now" (நான் இப்போ தூங்கணும் / मुझे अभी
        सोना है); "*noun* me" → "Please give me *noun*" (தயவுசெய்து எனக்கு … கொடுங்க / कृपया मुझे … दीजिए); a bare
        known verb → "I want to *verb*". A single unknown word is **not** turned into a request (a misheard word
        would become a confident nonsense sentence): it shows "didn't catch that". Answers like "yes" and symptom
        words are never rewritten.
     ✓ saves the repaired sentence as the speaker's phrase, with what was heard as its speech form.
   - **A clear sentence that isn't a saved phrase and fits no rule:** **said as heard**, with ✓ / ✗ and up to two
     likely phrases underneath. ✓ saves it as a new phrase.
   - **Unsure between phrases (50–80%, short sounds):** three cards. Tap one, or say your "yes" when it lights up.
   - **Nothing clear:** "say it again", with one button to Tiles. After two misses the caregiver can say or type
     the meaning, and it is learned.
   - **🎓 Train my voice** (home screen): the speaker says each phrase once and it becomes a confirmed form of their
     voice. A recording that is clearly a *different* phrase is refused ("that sounded like *I want water*").
   - In **Conversation**, a separate toggle sets the listener's language (e.g. an English-speaking doctor).
   - **Language:** speech is always decoded in the **language selected** in the top-right corner (Tamil, Hindi,
     English, or **Tamil + English**). Tamil + English decodes as Tamil, with English loanwords shown in English.
     Whisper's own language detection still runs; it spots Tamil + English mixing and powers an **optional, off by
     default** setting, *Switch language automatically (experimental)*. It is off because, tested on a real
     speaker, Whisper's detector rated Indian-accented Tamil as English (82–99%), and decoding Tamil sounds as English
     gives English-looking nonsense ("Thani Venom" for தண்ணி வேணும்). transformers.js has no Whisper language
     detection, so we read the language-token probabilities after one shared encoder pass. With a Wispr Flow key,
     the speaker's languages (e.g. `["ta","en"]`) are sent and Flow handles code-mixing itself.
   - **Pain and emergency words start a short check-in, not an instant SOS.** Spoken questions, one at a time, with
     big buttons or a voice answer: *Where?* (body map) → *How bad, 0–10?* → if 7 or more, *Is it getting worse?* and
     *Any trouble breathing, chest pain, or weakness on one side?* Then the speaker chooses **"Yes, it's an
     emergency"** or **"No, I'm okay"**. **The app never decides alone.** Red flags (chest, breathing, one-sided
     weakness, 8 or more) only pre-highlight "Yes". On Yes, one short paragraph is built from the answers only, for
     example *"Murugan reported head pain, 8 out of 10, getting worse, no trouble breathing, chest pain or weakness on
     one side, at 8:42 pm. Murugan says it is an emergency."* It is spoken aloud, sent through the alert in the
     speaker's language plus English, and shown as **what the caregiver receives**. With an AI key the wording may
     be smoothed, only if a check finds nothing added. The screen always shows *"Not a medical assessment. Call 108
     if serious."* with a 108 call button. The SOS tile still goes straight to the countdown.
3. **Tiles:** a 2×6 grid of the most-used phrases, spoken instantly, with a fixed **SOS** tile.
4. **Emergency:** a 5 s countdown with a giant CANCEL (cancels are logged as false alarms). Then:
   - **SMS** when Twilio and a caregiver phone are set;
   - otherwise the app says plainly that SMS isn't set up, and gives a **WhatsApp** button with the speaker's words,
     the time and a Google Maps link to the phone's location.
5. **Call (phone on speaker, or a doctor visit):** the small **🔊 Speaker** switch captions what the other person
   says (translated into the speaker's language when an AI key is set, shown as heard otherwise); one big **🎤 Reply**
   button turns what the speaker says into one clear sentence, said aloud in the listener's language, and Speaker
   resumes. Share the transcript with one tap.
6. **Progress:**
   - *Understood on the first try today*: auto-spoken and kept, ✓, or the first card picked, ÷ all spoken attempts (tiles excluded).
   - A 14-day trend and the learning curve (rolling 20 attempts).
   - Speech forms learned, and the phrases most often misunderstood (with what was heard).
   - CSV export for a speech therapist.
7. **Offline:** the banner says *"Offline — tiles and SOS still work"*, and it does.
8. **Settings (⚙️):** edit the speaker (languages, family, routine, emergency contact), switch between speakers on
   the device, set up a new one, or **delete a speaker and everything learned about them**. You can also:
   - turn on **auto-listen**, which starts listening when the speaker talks (no tap) and pauses during rests;
   - open the **"How it decided"** panel by default;
   - check which languages this device can voice, with a test button for each.
9. **Phrases:** add the speaker's own phrases (e.g. *Hello / வணக்கம் / नमस्ते* 👋, a grandchild's name), edit or delete
   them, and **🎤 Teach**: record how the speaker says a phrase so it is understood next time. Each phrase can be given
   in Tamil, Hindi and English, so it is spoken in whichever language the listener chose. With an AI key, blank
   languages are translated automatically and flagged for checking. Without one, they fall back to the English meaning.
10. **How it decided:** under every result, an expandable panel shows what was heard, its phonetic form, each
    card's sound match, context boost, learned reliability and (with an AI key) the AI/phonetic split and medical cap.
11. **Look:** a high-contrast dark theme (default) and a light theme for outdoors or low vision, plus three text
    sizes (Settings → Look). Fonts are bundled. On the Speak screen, the mic colour shows its state (yellow = ready,
    blue = waiting for voice, red = listening). A chip shows when a meal or medicine is due, and **Recently said**
    repeats a phrase with one tap. New users see a three-step welcome.
12. **Pain:** *Where does it hurt?* (Tiles, or after saying "I am in pain"). Tap the body area, then 0–10 on a
    face scale. The app says, for example, *"நெஞ்சு வலிக்குது. வலி பத்துக்கு 7"* in the listener's language and logs
    it. Chest pain also offers SOS.
13. **Meal & medicine reminders:** at each routine time, a card says *"மாத்திரை நேரம்: BP tablet"* once and asks
    ✓ Taken / ⏰ Later (10 min) / ✗ Skip. Answers go to a care log, queued if offline. This only works while the app
    is open; there are no background push notifications.
14. **Type to speak and all phrases:** on Tiles, type anything to have it read out (and save it as a phrase), or
    browse every phrase grouped by category.
15. **Care today (Progress):** today's meals and medicines, a 7-day medicine record, recent pain reports, and
    **📤 Share today's summary**, a factual text for the family WhatsApp group.
16. **Backup & restore (Settings):** download a speaker's phrases and every learned speech form as JSON. Restoring
    on another device adds them as a new speaker and never overwrites. Learned card rankings rebuild with use.
17. **Installable:** add it to the home screen (web app manifest + icons). Screen readers get the right language for
    Tamil and Hindi text. If a screen ever fails to render, a fallback keeps Tiles and SOS one tap away.

`/dev/stt` is a diagnostic page that shows the raw transcription, the engine used and the latency.

### Using a phone

Browsers only allow the microphone on `https://` or `localhost`. To use a phone on your network:

- **Android Chrome, local network only:** open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, add
  `http://<your-computer's-IP>:3000`, and relaunch.
- **Any phone:** put the container behind HTTPS, either by deploying the same Docker image to an HTTPS host or by
  using an HTTPS tunnel of your choice. A tunnel sends the audio through a third party, so use it only if that is
  acceptable for the speaker.

## Configuration

Nothing is required: with no `.env`, `docker compose up` runs everything on the local engine. To add a key, copy
`.env.example` to `.env` and fill in only what you have. Placeholders (`your_…`, `changeme`, empty) count as unset;
an invalid value is logged at startup (`config_invalid`) and its default is used. The server validates every
variable with zod in one module (`server/src/config.ts`) and logs a startup summary without secrets.

| Variable | Default | What it upgrades / controls |
|---|---|---|
| `WISPR_API_KEY` | unset → local Whisper | Speech recognition via Wispr Flow (speaker context, code-mixing) |
| `WISPR_API_URL`, `WISPR_TIMEOUT_MS` | Flow REST endpoint, `12000` | Wispr endpoint and per-request timeout |
| `LLM_PROVIDER` | `none` → phonetic decoder | `gemini` or `openai`: AI decoder + sentence repair + setup parsing + listener translation |
| `GEMINI_API_KEY`, `GEMINI_API_URL`, `GEMINI_MODEL` | unset, v1beta, `gemini-3.8-flash` | Gemini credentials and model |
| `OPENAI_API_KEY`, `OPENAI_API_URL`, `OPENAI_MODEL`, `OPENAI_REASONING_EFFORT` | unset, v1, `gpt-6-luna`, `none` | OpenAI credentials and model (requests use `store: false`) |
| `LLM_TIMEOUT_MS` | `8000` | Per LLM call; on timeout the phonetic result stands |
| `SARVAM_API_KEY` | unset → Piper voices | Sarvam bulbul voices |
| `SARVAM_TTS_URL`, `SARVAM_TTS_MODEL`, `SARVAM_SPEAKER`, `SARVAM_PACE`, `SARVAM_TIMEOUT_MS` | API URL, `bulbul:v3`, model default, `0.9`, `8000` | Sarvam tuning |
| `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` (or `TWILIO_API_KEY` + `TWILIO_API_SECRET`) + `TWILIO_FROM` or `TWILIO_MESSAGING_SERVICE_SID` | unset → WhatsApp link | Emergency SMS to the caregiver |
| `TWILIO_API_URL`, `TWILIO_TIMEOUT_MS` | 2010-04-01 API, `10000` | Twilio endpoint and timeout |
| `DEFAULT_COUNTRY_CODE` | `91` | Caregiver numbers typed without a country code |
| `ENGINE_PING` | `1` | Check each cloud key at startup (3 s each, 5 s total); a rejected key → local engine |
| `ADMIN_TOKEN` | unset → same-origin / localhost only | Required `X-Admin-Token` for deleting a speaker or restoring a backup (≥ 12 chars) |
| `TRUST_PROXY` | unset | Express trust-proxy setting when behind a reverse proxy, so rate limits see client IPs |
| `RATE_LIMIT_SPEECH_PER_MIN`, `RATE_LIMIT_ALERT_PER_MIN`, `RATE_LIMIT_SETUP_PER_MIN` | `60`, `5`, `20` | Requests per minute per IP |
| `MAX_AUDIO_MB`, `MAX_JSON_KB`, `BACKUP_MAX_MB` | `5`, `100`, `5` | Upload and body size limits |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` (JSON lines on stdout) |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT` | unset, `production` | Error tracking, only when a DSN is set |
| `TTS_CACHE_ENTRIES` | `200` | In-memory cache of synthesised phrases (`0` = off) |
| `PORT`, `DATA_DIR`, `CLIENT_DIST` | `3000`, `/data`, `client/dist` | Server port, SQLite folder, built client |
| `APP_TIMEZONE` | `Asia/Kolkata` | Time-of-day context when the browser doesn't send its local time |
| `MODELS_DIR`, `WHISPER_MODEL` | `/models`, `Xenova/whisper-small` | Baked-in local model; change only when rebuilding |
| `PIPER_VOICE_TA`, `PIPER_VOICE_HI`, `PIPER_VOICE_EN`, `PIPER_SPEAKER_TA`, `PIPER_TIMEOUT_MS` | Tamil google, Hindi pratham, English alba, `0`, `15000` | Piper voices (rebuild to change) |
| `PIPER_PYTHON`, `PIPER_WORKER`, `PIPER_VOICES_DIR`, `PIPER_VOICES_URL` | image paths, Hugging Face piper-voices | Piper runtime paths; `PIPER_VOICES_URL` is build-time only |

## Demo data

**Load demo speaker** creates *Murugan* (Tamil + English, wife Lakshmi, son Karthik, lunch 13:00, BP tablet 08:00)
with 15 confirmed slurred forms. It also creates about 10 days of **synthetic history** (~100 spoken attempts, first-try
success rising from ~35% to ~75%) so the Progress screen has a trend to show. The synthetic rows are tagged
`engine_stt = 'demo-history'` and generated with a fixed seed (`server/src/seed.ts`). They are not real usage. Real
attempts you make are added on top.

## Development

```bash
npm ci               # Node 20 (as in the Dockerfile and CI)
npm run dev          # server :3000 + Vite :5173
npm test             # server + client tests (see CONTRIBUTING.md)
npm run simulate:bandit -- --severity severe
```

```
client/   React + Vite + Tailwind PWA (screens/, components/, audio/recorder.ts, audio/tts.ts, offline.ts, public/sw.js)
server/   Express + TypeScript
  src/decoder/   transliterate, syllables, distance, context, phonetic (scorer), llm, fuse
  src/bandit/    rng (Gamma/Beta samplers), context keys, thompson, update, stores
  src/engines/   resolver (startup check), fallback, status · src/http/ security, validation, uploads, admin guard
  src/stt/ · src/tts/ (Piper, Sarvam, LRU cache) · src/intents.ts, repair.ts, understand.ts (decision pipeline)
  src/learning.ts, migrate.ts, metrics.ts, log.ts, config.ts · migrations/ (numbered SQL)
  scripts/       fetch-model, fetch-voices (Docker build), simulate-bandit, load-test
docs/     ARCHITECTURE, DECISIONS, EVALUATION, build-report, bandit CSVs, demo script, pitch deck
```

## Evaluation summary

| What | Result |
|---|---|
| Whisper small vs base, Tamil character errors | 10–13% vs 21–26% (synthetic speech) |
| Bandit, severe speech, first-guess accuracy | 76% → 88% with learning; auto-speak precision ≥ 99.4% (simulated) |
| Tests | 304 server + 43 client unit tests, 12 browser tests (journeys + axe accessibility) in CI; server lines 84.8% (decoder 93.7%, bandit 96.5%, routes 76.8%), client 45.4% |
| Latency (local, no keys) | ~3 s speech → text, decode ~2 ms, voice 1.1–1.7 s new / 2 ms cached |
| Load (2 CPUs) | understand 167 req/s, p95 69 ms; cached voice 1026 req/s |
| `npm audit` | 0 vulnerabilities |

Details, methods and caveats: [docs/EVALUATION.md](docs/EVALUATION.md). Cloud engines need a key and are not measured in CI.

## Limitations

- **No real dysarthric speech was tested.** Speech accuracy numbers use synthetic, degraded speech; the bandit results use simulated speakers.
- Whisper's language detection misreads accented Tamil as English, so the app decodes in the selected language; auto-switching is opt-in and experimental.
- Local speech recognition takes ~3 s per utterance on CPU; new voice text takes 1–2 s (Tamil up to 3 s). Piper handles one request at a time.
- Reminders work only while the app is open (no push notifications). No user accounts: anyone who can reach the app can use every speaker (set `ADMIN_TOKEN` and a proxy for shared use).
- The Hindi voice is non-commercial (see licenses). Browser tests use synthetic speech from the app's own voice, so they prove the pipeline, not accuracy on real dysarthric speech.
- The triage is a check-in aid, **not a medical assessment**.

## Roadmap

- Consent-based voice cloning from earlier recordings; real-speech evaluation with speech therapists.
- Faster local STT (quantised smaller encoder, or GPU when available); parallel Piper workers.
- More languages (Telugu, Kannada, Malayalam are accepted in profiles; no voices or phrase banks yet).
- Push notifications for reminders; accounts and roles for caregivers.

## Credits

Built for the Scaler × Wispr Flow "India Runs on Voice" hackathon. Thanks to OpenAI (Whisper), Hugging Face
(Transformers.js, Xenova ONNX ports), the Piper project and voice authors, Sarvam, and the OpenSLR / AI4Bharat / Edinburgh
datasets. See [Third-party licenses](#third-party-licenses).

## Third-party licenses

Vispr Flow's own code is MIT ([LICENSE](LICENSE)). No third-party code snippets were copied in; the algorithms
below are implemented from their published descriptions. Bundled components keep their own licenses:

| Component | Use | License |
|---|---|---|
| [Whisper](https://github.com/openai/whisper) (OpenAI), model [Xenova/whisper-small](https://huggingface.co/Xenova/whisper-small) (ONNX port) | Local speech-to-text | Code MIT; model weights Apache-2.0 |
| [Transformers.js](https://github.com/huggingface/transformers.js) `@huggingface/transformers` 3.8 | Runs Whisper in Node | Apache-2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) `onnxruntime-node` 1.21 | Model inference | MIT |
| sharp 0.35 (transitive, via Transformers.js; pinned by an npm override to the patched release) | Not used at runtime (image processing) | Apache-2.0 |
| [Piper](https://github.com/OHF-Voice/piper1-gpl) `piper-tts` 1.8 | Offline text-to-speech, **run as a separate process** (`server/piper/worker.py`) over stdin/stdout, not linked into the MIT code | GPL-3.0 |
| Piper voice [`ta_IN-google-medium`](https://huggingface.co/rhasspy/piper-voices/tree/main/ta/ta_IN/google/medium) (dataset OpenSLR 65) | Tamil voice | CC BY-SA 4.0 |
| Piper voice [`hi_IN-pratham-medium`](https://huggingface.co/rhasspy/piper-voices/tree/main/hi/hi_IN/pratham/medium) (AI4Bharat corpus) | Hindi voice | **CC BY-NC-SA 4.0: non-commercial only** |
| Piper voice [`en_GB-alba-medium`](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_GB/alba/medium) (Edinburgh datashare 10283/3270) | English voice | CC BY 4.0 |
| Express 4, better-sqlite3 11, multer 2, zod 4, helmet, express-rate-limit | Server, storage, uploads, validation, security | MIT |
| React 19, Vite 6, Tailwind CSS 4 | Client | MIT |
| [Noto Sans, Noto Sans Tamil, Noto Sans Devanagari](https://fonts.google.com/noto) via `@fontsource-variable` 5.3 | Bundled fonts, so Tamil and Hindi render the same on every device, offline | OFL-1.1 |
| TypeScript 5, Vitest 4, ESLint, Prettier, tsx, concurrently | Tooling (not shipped) | Apache-2.0 / MIT |
| Marsaglia & Tsang (2000), *A simple method for generating gamma variables* | Beta sampling for Thompson sampling | algorithm |
| Jaro–Winkler similarity; Thompson (1933) sampling | Decoder / bandit | algorithms |
| mulberry32 PRNG (Tommy Ettinger) | Seeded, reproducible tests and simulation | public domain |

**Commercial use.** The Hindi voice is non-commercial. For a commercial deployment either
1. add a `SARVAM_API_KEY`: speech is then synthesised by [Sarvam](https://docs.sarvam.ai/) (bulbul) under your
   Sarvam terms, with Piper only as the fallback; or
2. set `PIPER_VOICE_HI` to a Piper Hindi voice whose `MODEL_CARD` allows commercial use and rebuild the image
   (`server/scripts/fetch-voices.ts` downloads whatever the variables name).

Check the Tamil (CC BY-SA, share-alike) and English (CC BY, attribution) voice terms the same way.

Cloud services, used only when you add their keys: [Wispr Flow API](https://api-docs.wisprflow.ai/),
[Gemini API](https://ai.google.dev/gemini-api/docs), [OpenAI API](https://platform.openai.com/docs),
[Sarvam AI](https://docs.sarvam.ai/), [Twilio](https://www.twilio.com/docs/messaging). Emergency links use
[WhatsApp click-to-chat](https://faq.whatsapp.com/5913398998672934) and
[Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started).
