# Architecture

Vispr Flow is one Node/Express server plus a React PWA, shipped as a single Docker image on port 3000.

## Pipeline

```
 recorder ─▶ STT engine ─▶ language detection ─▶ phonetic decoder ─▶ bandit ranking ─▶ sentence repair ─▶ confidence routing ─▶ TTS
 (browser)   Whisper|Wispr   (Whisper tokens)     (keyless, always)   (card 1 greedy,    phrase bank →       speak | say | pick   Piper|Sarvam
                                                                       cards 2–3 TS)     intents → rules →    | retry
                                                                                         LLM (validated)
```

1. **Recorder** (`client/src/audio/recorder.ts`): noise check, never cuts the speaker off (4 s of silence), 16 kHz WAV.
2. **STT** (`server/src/stt`): Wispr Flow if keyed, else local Whisper small. Decodes in the **language selected in the
   app**. The encoder's language-token probabilities are read for detection (Tamil + English mixing, optional auto-switch).
3. **Phonetic decoder** (`server/src/decoder`): transliterate to one lossy phonetic form, syllable edit distance ×
   Jaro-Winkler, chance correction, context priors (time, routine, listener's question), emergency keywords.
4. **Bandit** (`server/src/bandit`): Beta posteriors per phrase × context. Card 1 is the best-known answer; Thompson
   sampling orders cards 2–3. Updated after every confirmation (`server/src/learning.ts`).
5. **Sentence repair** (`server/src/understand.ts` → `decide()`): pure steps, in order of precedence: silence background
   speech → exact saved phrase → phrase-bank repair → everyday intents (`intents.ts`) → say as heard (keyless rules,
   else the words as heard). With an LLM, its repair is accepted only if `validateRepair` finds nothing added.
6. **Routing:** `speak` (≥ 0.80, spoken at once), `say` (a sentence, ✓/✗), `pick` (3 cards), `retry` (shown, never spoken).
7. **TTS** (`server/src/tts`): Sarvam if keyed (Piper on any error), else Piper; repeated phrases come from an LRU cache.

## Two pipelines and the resolver

Every stage has a **local** engine (always available, no keys) and an optional **cloud** engine. At startup
`server/src/engines/resolver.ts` picks one per stage and logs one summary line.

| Stage | Local (default) | Cloud (key) | Interface | Fallback |
|---|---|---|---|---|
| Speech → text | Whisper small (transformers.js) | Wispr Flow (`WISPR_API_KEY`) | `SttEngine` | per request → local Whisper |
| Understanding | phonetic decoder + bandit | LLM fused with phonetic (`LLM_PROVIDER` + key) | `Decoder` | phonetic result stands |
| Voice | Piper (`ta`, `hi`, `en`) | Sarvam (`SARVAM_API_KEY`) | `TtsEngine` | per request → Piper |
| Alerts | WhatsApp link | Twilio SMS (`TWILIO_*`) | `Alerter` | WhatsApp link |

```
 .env keys ─▶ isPlaceholder? ─▶ one cheap authenticated ping (3 s each, 5 s total) ─▶ engine per stage ─▶ /api/health stages
                 yes = unset        401/403/unreachable = local engine                    │
                                                                                          ▼
 request ─▶ cloud engine ─fails─▶ withFallback(): local engine answers, reason logged + counted (metrics) + banner updated
```

Fallback rules: client mistakes (e.g. text too long for Sarvam, 400) are reported, never hidden. A fallback result is
never cached. Wispr: 12 s timeout, one retry on 5xx/network, never on 4xx.

## Data model (SQLite, `server/migrations`)

`profiles` → `phrases` → `variants` (learned speech forms); `utterances` + `bandit_events` (what was shown, reward);
`bandit_arms` (alpha/beta per phrase × context); `conversation_turns`; `alerts`; `health_log` (pain, meals, medicine);
`schema_version`. Deleting a speaker cascades to everything learned about them.

## Safety rules

- **Silent errors:** "didn't catch that", card lists, reminders and the rest message are shown, never spoken. The voice is
  the speaker's, not a narrator. The only exception is the health check-in questions.
- **Medical cap:** with an LLM, anything about pain, medicine, doses, breathing or a body part is capped at 0.79 so the
  speaker confirms it; a medically capped card never becomes an everyday-intent sentence.
- **Emergency override:** emergency keywords (matched at the start of a word) force the emergency phrase to card 1;
  background speech can never trigger one.
- **Triage never decides alone:** red flags only pre-highlight "Yes"; the speaker taps the answer. "Not a medical
  assessment. Call 108 if serious." is always shown.
- **Repair adds nothing:** no new names, numbers, times or symptoms; ≤ 12 words.
- **A taught form wins:** the speaker's own phrase beats a built-in sentence.

## Observability and security

JSON logs with request IDs; `/api/health` (liveness), `/api/ready`, `/api/metrics` (Prometheus). Helmet CSP, per-route
rate limits, upload caps, zod on every route, optional `ADMIN_TOKEN`. See [SECURITY.md](../SECURITY.md).
