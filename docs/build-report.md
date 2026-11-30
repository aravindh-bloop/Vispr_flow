# Vispr Flow — build report

*Status as of 29 Nov 2026. Repository: https://github.com/aravindh-bloop/Vispr_flow (65 commits).*

Vispr Flow is a voice-first web app for people with dysarthria (slurred or broken speech after a stroke, or with
Parkinson's, ALS or cerebral palsy). The speaker talks; the app works out what they mean, **says it aloud** in Tamil,
Hindi or English, and learns that person's speech from each confirmation. It runs with one command, `docker compose up`,
with **no API keys**. Cloud services are optional upgrades that fall back to the local engine on any error.

| | |
|---|---|
| Code | Server 4,700 lines (51 files) · client 4,805 lines (43 files) · tests 1,189 lines |
| Tests | 347 unit tests (304 server, 43 client) and 12 Playwright browser tests incl. accessibility, all passing in CI (173 at the end of the first build phase) |
| Image | One container, port 3000, ~1.8 GB (speech model and voices built in) |
| First build | ~8 min (downloads models once); later start-ups take seconds and work offline |

---

## 1. How to run

```bash
git clone https://github.com/aravindh-bloop/Vispr_flow && cd Vispr_flow
docker compose up --build
# open http://localhost:3000
```

| Task | Command |
|---|---|
| Run in background | `docker compose up -d` |
| Update after changes | `docker compose up --build -d` |
| Logs | `docker compose logs -f app` |
| Stop | `docker compose down` |
| Wipe all data | `docker compose down -v` |
| Health | `curl localhost:3000/api/health` |

Verified from a fresh GitHub clone with no cache and no `.env`. On a phone, the microphone needs `https://`
(use a tunnel such as `cloudflared` or `ngrok`).

---

## 2. Architecture

```
Browser (React 19 + Vite + Tailwind PWA)              Server (Node 20 + Express + TypeScript, one container)
 Recorder → 16 kHz WAV ──────────────────────────▶    STT: Wispr Flow (key) ─fail→ Whisper-small (local)
 Screens: Speak · Tiles · Pain · Train · SOS ·        Phonetic decoder → context → contextual bandit →
   Conversation · Progress · Settings · Phrases ◀──   confidence → route (+ LLM fusion when keyed)
 Voice: /api/tts, browser voice only as fallback      TTS: Sarvam (key) ─fail→ Piper (local, offline)
 Service worker + IndexedDB (offline tiles/SOS)       Learning + care log in SQLite; Twilio SMS or WhatsApp link
```

| Step | Local engine (default, no keys) | Cloud engine (optional key) |
|---|---|---|
| Speech → text | Whisper `Xenova/whisper-small` (8-bit), decoding in the app's selected language | Wispr Flow REST API |
| Meaning | Phonetic decoder + contextual bandit | Gemini or OpenAI (strict JSON), fused with phonetic scores |
| Voice | Piper neural voices: Tamil, Hindi, English (~0.1 s per sentence) | Sarvam `bulbul:v3` |
| Emergency alert | WhatsApp link with words, time and map location | Twilio SMS |
| Storage | SQLite (server), IndexedDB (browser) | same |

The core logic (decoder, bandit, learning, care log, backup) is written against a storage interface, with an
in-memory version for tests and the simulation and a SQLite version for the server.

---

## 3. What was built

### 3.1 Phases 0–7 (the original spec)

| Phase | Delivered |
|---|---|
| 0 Scaffold | Monorepo (client + server), multi-stage Dockerfile, compose, config from env, JSON logs, health endpoint |
| 1 Audio | Recorder with noise check, never cuts off (stops 4 s after speech, 60 s max), "still listening", tap-to-stop in noise, 16 kHz WAV |
| 2 Decoder | Transliteration (Tamil/Devanagari/Latin → one phonetic form), syllable distance + Jaro-Winkler, chance correction, context priors, calibrated confidence, routes |
| 2B Bandit | Contextual Thompson-sampling bandit, decay, soft negatives; card 1 greedy, cards 2–3 explore; emergency override; offline simulation |
| 3 Setup | Describe the speaker by voice or typing → editable cards → read back; re-say one field by voice; 10 starter recordings; demo speaker |
| 4 Cloud | Wispr Flow, Gemini, OpenAI, Sarvam, Twilio adapters from official docs; fallback to local on any error; medical answers capped at 79% |
| 5 Safety & offline | Emergency countdown with CANCEL; SMS or WhatsApp link with location; offline tiles/SOS; action queue; fatigue/rest rule; mic-help screens |
| 6 Conversation & progress | Doctor-visit mode, listener replies read slowly, call-mode captions, shared transcript; clarity score, 14-day trend, learning curve, CSV |
| 7 Submission | README, demo script, 6-slide deck (`docs/deck.pdf`), credits and licences |

### 3.2 Completeness pass

- **Settings:** edit, switch, add and delete speakers; toggles; voice check; About and privacy.
- **Phrases screen:** add, edit and delete phrases with Tamil, Hindi and English texts and icons; **Teach** a phrase by voice.
- **Auto-listen** (optional), **"How it decided"** panel, error boundary (never a blank screen), installable PWA,
  screen-reader language tags.

### 3.3 UI pass

- Bundled Noto fonts (Tamil and Devanagari render the same everywhere, offline).
- **Light theme** and **three text sizes**.
- Shared screen header.
- Mic button colour shows its state: yellow ready, blue waiting, red listening.
- Meal/medicine chip, **Recently said** row, first-run welcome.
- Every screen checked element by element at 360 px and 1280 px, at normal and largest text.

### 3.4 Care features

- **Pain scale:** body area, then 0–10 faces. Spoken in the listener's language and logged. Chest pain offers SOS.
- **Meal & medicine reminders:** Taken / Later / Skip, logged and queued offline. They only appear while the app is open.
- **Type to speak** and **all phrases by category** (Tiles).
- **Care today** (Progress): today's checklist, 7-day medicine record, pain reports, **shareable daily summary**.
- **Backup & restore:** JSON with phrases and learned speech forms. Restoring adds a new speaker and never overwrites.

### 3.5 Accuracy and voice overhaul (after user testing)

| Problem seen | Cause | Fix |
|---|---|---|
| English mostly not heard | Whisper always forced to the speaker's first language (Tamil) | Whisper decodes in the **language selected in the app** |
| Tamil/Hindi inaccurate | `whisper-base` too small; Hindi came out in Urdu script | **whisper-small**: Tamil errors 21–26% → 10–13%, Hindi 89–93% → 15–18% |
| App never spoke | Relied on browser voices; desktop Linux has none | **Piper voices built into the container** (Tamil, Hindi, English) |
| Language toggle only changed phrases | UI language fixed to the speaker's first language | One app language: screen, listening and voice all follow the toggle |
| New sentences → "I don't know that one yet" | Unmatched transcripts discarded | **Said aloud as heard**, with ✓ / ✗; ✓ saves it as the speaker's phrase |
| Too many cards | Full tile grid shown on each miss | Cards only for short, ambiguous sounds; a miss shows one Tiles button |
| — | — | **Train my voice** on the home screen; refuses recordings that are clearly another phrase |
| Fresh install listened in English | Loading a speaker set the app language from the listener field | Starts in the speaker's own language |

### 3.6 Background-speech fixes (after user testing)

| Problem seen | Cause | Fix |
|---|---|---|
| F1 commentary from a TV started the emergency countdown | Pain keyword matched inside words ("tart" for दर्द inside "start") | Keywords must **start a word** (or a run of up to 3 slurred words) |
| "[inaudible" said aloud | Whisper's noise tag, cut off mid-way | Noise tags removed; stock hallucinations ignored |
| Whisper loops said aloud | Phrase-level repetition not caught | Loop detector |
| Long background speech spoken | No length limit | More than 20 words = TV or other people: not spoken, no emergency, auto-listen pauses |
| Unclear why the mic started | Auto-listen state not visible | Blue "Auto-listen is on · Turn off" bar on the home screen |

### 3.7 Sentence repair (all three languages)

Telegraphic speech ("i sleep now", "water me") is turned into one complete, polite sentence with the same meaning,
shown as *Heard: … → Saying: …*:

1. **Phrase bank:** content-word overlap (with phonetic matching for inflections) → that phrase's full sentence,
   keeping "now"/"later" if said.
2. **With an AI key:** a strict rewrite, accepted only if `validateRepair()` finds nothing added (no new content
   words, names, numbers, times or symptoms; ≤ 12 words; medical content grammar-only).
3. **Keyless rules:** en / ta / hi patterns for "I *verb* now", "*noun* me", bare noun or verb. Answers and symptom
   words are never rewritten.

✓ saves the repaired sentence as the speaker's phrase, with the heard text as its speech form. 25 new tests cover each
rule, the phrase-bank match, the AI safety checks and the save-and-recognise loop.

### 3.8 Automatic language and Tamil + English mode

- Per-utterance language from Whisper's language-token probabilities (restricted to ta/hi/en; one shared encoder
  pass). transformers.js 3.x has no Whisper language detection, so this reads the decoder's language logits directly.
- Speech is always **decoded in the selected language**. Automatic switching (2 confident detections in a row;
  Tamil + English after 2 mixed utterances; manual choice pauses it 10 min) is an **opt-in experimental setting**:
  on a real speaker, Whisper's detector rated Indian-accented Tamil as English (0.82–0.99), so it is off by default.
- Mixed = English words in the transcript (Latin, or a curated list of loanwords in Tamil script) or Tamil and
  English scores both ≥ 0.2. Measured on code-switched clips (Tamil voice + English voice): scores 25/71, 52/38.
- With Wispr Flow: the speaker's languages are sent and Flow handles code-mixing.

### 3.9 Pain / emergency check-in (rule-based)

Where → how bad → (≥ 7) getting worse? / breathing, chest pain or one-sided weakness? → the speaker taps **Yes,
it's an emergency** or **No, I'm okay**. Red flags pre-highlight Yes only. A template paragraph (en/ta/hi) built only
from the answers is spoken, sent with the alert (speaker's language + English) and shown as what the caregiver
receives; AI polish only if nothing is added. "Not a medical assessment. Call 108 if serious." always shown.

---

## 4. How a request flows

1. **Record:** tap (or auto-listen). It stops 4 s after speech ends.
2. **Transcribe:** Whisper-small in the selected language. Noise tags and loops are removed.
3. **Decode:** compare against each phrase's text (speaker's language, the spoken language, English meaning) and
   the speaker's learned forms. Apply time and routine context and the bandit's learned reliability.
4. **Decide:**
   - **Pain / emergency word**: spoken check-in, then the speaker decides (Yes → countdown + caregiver summary).
   - **Phrase ≥ 80%, or said word for word**: speak it.
   - **Clear sentence that isn't a phrase**: repair it (phrase bank → AI if keyed → rules), else say it as heard.
   - **Short sound, 50–80%**: three cards, plus listening for "yes".
   - **Nothing clear**: say again. **Long or background speech**: note only, nothing spoken.
5. **Speak:** server voice (Piper, or Sarvam if keyed); browser voice only if the server is unreachable.
6. **Learn:** only from ✓, ✗, card picks, caregiver corrections and Train my voice. Silence teaches nothing.

---

## 5. How it learns

| Feedback | Effect |
|---|---|
| ✓ Correct / first card | Heard form saved for that phrase; reliability up (reward 1) |
| Card 2–3 | Same, reward 0.5; skipped cards get a small knock |
| ✓ on a sentence said as heard | New phrase created with that sound |
| ✗ / None of these | Reliability down (reward 0); a form rejected twice and never confirmed is forgotten |
| Caregiver says or types the meaning | Sound linked to that phrase (created if needed) |
| No tap, emergency, background speech | Nothing learned |

This is a **contextual bandit**, the simplest kind of reinforcement learning: one-step decisions with rewards from
feedback, kept per time of day, question context and sound similarity, and fading by ×0.98 per update. The Whisper
model itself is **not** retrained. What adapts is the speaker's sound-to-phrase map, phrase reliabilities and their
own sentences.

**Simulation** (20 simulated speakers × 300 attempts, `npm run simulate:bandit`). The shipped policy improves
first-try accuracy from ~76% to ~88% on severe speech, but it **does not beat simple fixed weights** on accuracy;
the README states this.

---

## 6. Verification

| Method | Covered |
|---|---|
| 122 unit tests | Transliteration, decoder routes, learning, bandit, LLM fusion and medical cap, setup parser, provider request formats, progress, care log, backup validation, say-as-heard, background filters, keyword matching |
| Headless Chromium end to end (fake mic) | Setup by voice, speak/learn loop, emergency, offline and queue, rest rule, conversation, call captions, progress, settings, phrases, Teach, auto-listen, pain, reminders, backup, language switch, Piper voice playback, Train my voice, TV-commentary rejection |
| Layout | All screens at 360 px and 1280 px, normal and largest text, dark and light |
| Speech model comparison | 16 sentences × clean/degraded; base vs small vs large-v3-turbo |
| Fresh clone | From GitHub, no cache, no `.env`: full checklist and voice suite pass |

---

## 7. Measured speech-model comparison

Test speech was generated with the Piper voices; the "degraded" copies were slowed 30%, muffled and noisy. **This
is not dysarthric speech**: it shows relative model quality, not real-world accuracy.

| Model | Tamil errors | Hindi | English | Time / sentence | Size |
|---|---|---|---|---|---|
| whisper-base (before) | 21–26% | 89–93% | 2% | ~0.9 s | ~80 MB |
| **whisper-small (now)** | **10–13%** | **15–18%** | 2% | ~2.3 s | ~240 MB |
| whisper-large-v3-turbo | 16–20% | 1% | 2% | ~4.4 s | 1.1 GB |

---

## 8. Known limits

- **Not tested on real dysarthric speakers.** All voice tests used synthetic speech.
- **About 2.5 s** from end of speech to answer on CPU (the cost of the more accurate model).
- A **short sentence from another person** in the room can't be told apart from the speaker; it is said as heard, with ✓ / ✗.
- Reminders work only while the app is open (no push notifications).
- Caregiver screens (Setup, Settings, Phrases, Progress) are English only; speaker screens follow the language toggle.
- The Hindi Piper voice is **CC BY-NC-SA (non-commercial)**: fine for the hackathon, replace it for commercial use.
- No login; the app assumes one trusted device or home network. No HTTPS inside the container.
- Cloud keys (Wispr Flow, Gemini, OpenAI, Sarvam, Twilio): only request formats and fallbacks were verified, not a successful call.
- A pain word pronounced with English sounds (e.g. "vali" read by an English voice) can be detected as English and missed; real Tamil speech was detected as Tamil in our tests.
- Tamil + English detection is heuristic: heavily slurred Tamil can also split Whisper's scores; switching needs 2 in a row and only changes the display.

---

## 9. Open items

1. Test with a real speaker's voice and phone (over HTTPS).
2. Decide on the pain-word → SOS behaviour.
3. Confirm the deck's launch plan, and whether to add a "Built by voice" line.
4. Record the demo video (`docs/demo-script.md`), upload it, and submit the repo URL, video and `docs/deck.pdf`
   (deadline 30 Nov, 11:59 pm IST).

## Hardening pass (2026-11-30)

What changed, and how each piece was built (details in [ARCHITECTURE.md](ARCHITECTURE.md), measurements in
[EVALUATION.md](EVALUATION.md), changes in [../CHANGELOG.md](../CHANGELOG.md)):

- **Dual pipeline:** `engines/resolver.ts` checks each key once at startup; `engines/fallback.ts` answers with the local engine when a cloud call fails; `engines/status.ts` feeds `/api/health` and the banner.
- **Security:** helmet CSP, express-rate-limit, multer caps, zod schemas, an admin guard, request IDs (AsyncLocalStorage).
- **Config:** one zod-validated module; a test keeps code, `.env.example` and the README in sync.
- **Observability:** JSON logger, Prometheus metrics, per-stage latency, optional Sentry.
- **Quality:** ESLint + Prettier, decision pipeline split into pure steps, versioned SQL migrations (verified on a copy of a live database).
- **Infra:** non-root image, healthchecks, TTS LRU cache, dependency-free load test, GitHub Actions CI.
