# Vispr Flow

**Voice-first communication for people with dysarthria** (slow, slurred or broken speech after a stroke, or with
cerebral palsy, Parkinson's or ALS). The speaker talks; Vispr Flow works out what they mean and says it clearly to
the listener, in the listener's language. It learns each speaker's own speech from caregiver confirmations.

*Scaler × Wispr Flow "India Runs on Voice", Round 2. Theme: **Everyday access for all**.*

## Run it

```bash
docker compose up
```

Open **http://localhost:3000**. **No keys needed.** With no `.env`, everything runs on the local engine: Whisper on
the server, our phonetic decoder, and the browser's voice. Keys are optional upgrades (see [Optional keys](#optional-keys)).

The first `docker compose up` builds the image and downloads the Whisper model once, which takes a few minutes. After
that, start-up takes seconds and works offline.

## Try it in 60 seconds

1. Tap **▶ Load demo speaker (Murugan)**. He comes with 15 slurred forms his wife Lakshmi has already confirmed,
   plus about 10 days of *synthetic* history (see [Demo data](#demo-data)).
2. Tap the big yellow button and say **"thanni venum"** (*I want water*) slowly, pausing if you like. It waits through
   pauses and stops 4 s after you finish. Murugan's slurred *"tha nni"* is already learned, so it is **spoken aloud
   in Tamil** with ✓ / ✗ buttons.
3. Say something it is less sure of, such as **"saapaadu"** (*food*), **"aama"** (*yes*) or **"illa"** (*no*). You
   get **three big cards**. Pick the right one: it is spoken and learned.
4. Say the same thing again. The confidence rises; once it crosses 80% it is spoken straight away, with a toast such
   as *"Understood faster than last time: 72% → 84%"*.
5. Try **"vali"** (*pain*): the emergency countdown starts, with a giant CANCEL. Then open **Tiles**,
   **Conversation** and **Progress** from the bottom bar.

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
 │ TTS: Sarvam (key) or browser speechSynthesis│ + route    │        │  (+ LLM readings fused, when keyed)         │
 │ IndexedDB cache + offline action queue      │            │ Learning: variants + bandit arms (SQLite /data)    │
 └────────────────────────────────────────────┘            │ Emergency: Twilio SMS (key) or WhatsApp link       │
                                                            └──────────────────────────────────────────────────────┘
```

| Step | Local engine (default, keyless) | Cloud engine (if key set) |
|---|---|---|
| Speech → text | Whisper `Xenova/whisper-base` (quantized) in Node via transformers.js; model baked into the image | Wispr Flow REST API with `language`, `context.dictionary_context`, `context.conversation` |
| Meaning | Phonetic decoder + contextual bandit | LLM (Gemini or OpenAI, strict JSON) **fused** with the phonetic scores |
| Voice | Browser `speechSynthesis` (ta-IN / hi-IN / en-IN) | Sarvam text-to-speech |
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
- **Tested:** 96 unit tests (`npm test`), covering the decoder, bandit, fusion and medical cap, the parsers, WAV
  round trip, the request contracts for every cloud API, progress metrics, and offline alert parity. End-to-end runs in
  headless Chromium with a fake microphone.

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

1. **Setup (caregiver):** describe the speaker by voice or by typing, e.g. *"His name is Murugan, wife Lakshmi, son
   Karthik, speaks Tamil and English, lunch at 1, BP tablet at 8."* Fix anything on the big cards by typing, or tap
   🎤 Say on one card to re-say just that part (only that field changes). Add an emergency contact. Then have the speaker say 10 starter phrases; each becomes a confirmed sample of their voice.
2. **Speak:** tap once and speak. Use the reply-language toggle (தமிழ் / English / हिंदी) to choose what the listener hears.
   - **Confident (≥ 80%):** spoken aloud. Tap ✓ within 8 s to teach it.
   - **Unsure (50–80%):** three cards. Tap one, or say your "yes" when the right one lights up.
   - **Lost (< 50%):** "say it again" plus tiles. After two misses the caregiver can say or type the meaning, and it is learned.
3. **Tiles:** a 2×6 grid of the most-used phrases, spoken instantly, with a fixed **SOS** tile.
4. **Emergency:** a 5 s countdown with a giant CANCEL (cancels are logged as false alarms). Then:
   - **SMS** when Twilio and a caregiver phone are set;
   - otherwise the app says plainly that SMS isn't set up, and gives a **WhatsApp** button with the speaker's words,
     the time and a Google Maps link to the phone's location.
5. **Conversation (doctor visit):** "Speaker talks" runs the full speak flow. "Reply" transcribes the listener and
   reads it out slowly, translated into the speaker's language when an AI key is set (shown as heard otherwise).
   Share the transcript with one tap. **Call mode** captions the other caller on speakerphone.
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

## Optional keys

Copy `.env.example` to `.env`. Every variable is optional; leave one out and that step uses the local engine.

| Variable | Upgrades | Default when unset |
|---|---|---|
| `WISPR_API_KEY` | Speech → text via Wispr Flow (with speaker context) | local Whisper |
| `LLM_PROVIDER` = `gemini` \| `openai`, plus `GEMINI_API_KEY` / `OPENAI_API_KEY` | Hybrid decoder (open-ended sentences, fused with phonetics), LLM setup parsing, listener translation | phonetic decoder, rule-based setup parser, no translation |
| `SARVAM_API_KEY` | Natural Indian-language voice (Sarvam) | browser voice |
| `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` (or `TWILIO_API_KEY` + `TWILIO_API_SECRET`) + `TWILIO_FROM` or `TWILIO_MESSAGING_SERVICE_SID` | Emergency SMS to the caregiver | WhatsApp link |
| `GEMINI_MODEL`, `OPENAI_MODEL`, `OPENAI_REASONING_EFFORT`, `SARVAM_TTS_MODEL`, `SARVAM_SPEAKER`, `SARVAM_PACE`, `*_TIMEOUT_MS`, `*_API_URL` | Tuning; defaults follow each provider's current docs (`gemini-3.8-flash`, `gpt-6-luna`, `bulbul:v3`) | see `.env.example` |
| `APP_TIMEZONE`, `DEFAULT_COUNTRY_CODE` | Time-of-day context when the browser doesn't send it; phone-number normalisation | `Asia/Kolkata`, `91` |

Requests to OpenAI set `store: false`.

## Demo data

**Load demo speaker** creates *Murugan* (Tamil + English, wife Lakshmi, son Karthik, lunch 13:00, BP tablet 08:00)
with 15 confirmed slurred forms. It also creates about 10 days of **synthetic history** (~100 spoken attempts, first-try
success rising from ~35% to ~75%) so the Progress screen has a trend to show. The synthetic rows are tagged
`engine_stt = 'demo-history'` and generated with a fixed seed (`server/src/seed.ts`). They are not real usage. Real
attempts you make are added on top.

## Development

```bash
npm install          # Node 20 (as in the Dockerfile)
npm run dev          # server :3000 + Vite :5173
npm test             # 96 unit tests
npm run simulate:bandit -- --severity severe
```

```
client/   React + Vite + Tailwind PWA (screens/, components/, audio/recorder.ts, audio/tts.ts, offline.ts, public/sw.js)
server/   Express + TypeScript
  src/decoder/   transliterate, syllables, distance, context, phonetic (scorer), llm, fuse
  src/bandit/    rng (Gamma/Beta samplers), context keys, thompson, update, stores
  src/stt/       local-whisper, wispr-flow, postprocess · src/tts/sarvam.ts · src/emergency.ts · src/progress.ts
  scripts/       fetch-model (Docker build), simulate-bandit
docs/     bandit simulation CSVs, demo video script, pitch deck
```

## Credits & licenses

Vispr Flow's own code is in this repository. No third-party code snippets were copied in. The algorithms below are
implemented from their published descriptions.

| Component | Use | License |
|---|---|---|
| [Transformers.js](https://github.com/huggingface/transformers.js) `@huggingface/transformers` 3.8 | Runs Whisper in Node | Apache-2.0 |
| [Xenova/whisper-base](https://huggingface.co/Xenova/whisper-base) (ONNX port of OpenAI Whisper base) | Local speech-to-text model | Apache-2.0 |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) `onnxruntime-node` 1.21 | Model inference | MIT |
| Express 4, better-sqlite3 11, multer 2, zod 3 | Server, storage, uploads, validation | MIT |
| React 19, Vite 6, Tailwind CSS 4 | Client | MIT |
| [Noto Sans, Noto Sans Tamil, Noto Sans Devanagari](https://fonts.google.com/noto) via `@fontsource-variable` 5.3 | Bundled fonts, so Tamil and Hindi render the same on every device, offline | OFL-1.1 |
| TypeScript 5, Vitest 3, tsx, concurrently | Tooling | Apache-2.0 / MIT |
| Marsaglia & Tsang (2000), *A simple method for generating gamma variables* | Beta sampling for Thompson sampling | algorithm |
| Jaro–Winkler similarity; Thompson (1933) sampling | Decoder / bandit | algorithms |
| mulberry32 PRNG (Tommy Ettinger) | Seeded, reproducible tests and simulation | public domain |
| Default chart colour `#338ced` from the dataviz reference palette | Progress charts | — |

Cloud services, used only when you add their keys: [Wispr Flow API](https://api-docs.wisprflow.ai/),
[Gemini API](https://ai.google.dev/gemini-api/docs), [OpenAI API](https://platform.openai.com/docs),
[Sarvam AI](https://docs.sarvam.ai/), [Twilio](https://www.twilio.com/docs/messaging). Emergency links use
[WhatsApp click-to-chat](https://faq.whatsapp.com/5913398998672934) and
[Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started).
