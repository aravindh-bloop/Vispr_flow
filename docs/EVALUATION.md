# Evaluation

Real numbers only. **Limitation:** speech test data was generated with the Piper voices and degraded (slowed, muffled,
noisy). It is *not* dysarthric speech: the results show relative quality, not real-world accuracy. The bandit
simulation uses simulated speakers.

## Speech model (16 sentences, clean and degraded)

| Model | Tamil character errors | Hindi | English | Time per sentence (CPU) | Size |
|---|---|---|---|---|---|
| whisper-base | 21–26% | 89–93% (wrote Urdu script) | 2% | ~0.9 s | ~80 MB |
| **whisper-small (shipped)** | **10–13%** | **15–18%** | 2% | ~2.3 s | ~240 MB |
| whisper-large-v3-turbo | 16–20% | 1% | 2% | ~4.4 s | 1.1 GB |

## Bandit simulation (20 simulated speakers × 300 utterances, first-guess accuracy)

| Policy | mild, first 50 | mild, last 50 | severe, first 50 | severe, last 50 |
|---|---|---|---|---|
| phonetic only | 93.5% | 92.4% | 76.0% | 77.3% |
| fixed weights | 91.9% | 96.7% | 78.1% | 89.9% |
| Thompson on every card | 83.5% | 95.3% | 69.6% | 85.0% |
| **greedy card 1 + Thompson 2–3 (shipped)** | **90.6%** | **96.3%** | **75.8%** | **87.7%** |

Auto-speak precision ≥ 99.4% for every learning policy. Raw data: `bandit-simulation-*.csv`.

## Language detection (observed, not a benchmark)

On one real speaker, Whisper's detector rated Tamil speech as English at 82–99% in 10 consecutive attempts. Decoding
in the selected language instead turned "Thani Venom" into "தானி வென்னம்" with தண்ணி வேணும் offered first. Single
speaker, accented Tamil: an observation that drove a design decision, not a measured accuracy.

## Sentence repair and everyday intents

Covered by unit tests: `repair.test.ts` (phrase bank, keyless rules en/ta/hi, LLM safety validator accepts grammar and
politeness and rejects added names, numbers, times, symptoms, long sentences; summary polish) and `intents.test.ts`
(~20 intents in en/ta/hi/mixed, ambiguity, long sentences, misheard single words not spoken). No accuracy percentage
is claimed: these are rule tests.

## Tests and coverage (2026-11-30)

304 server + 43 client unit tests (Vitest), and 12 Playwright browser tests against the Docker image, all in CI on
Node 20. The browser tests drive the real app with a fake microphone playing speech made by the app's own voice:
demo speaker, English and Tamil spoken back, broken speech repaired, call mode, quick phrases, triage, SOS cancel, and
an axe-core WCAG 2.1 A/AA scan of six screens (0 serious or critical violations).

| Area | Lines covered | Threshold in CI |
|---|---|---|
| decoder | 93.7% | 90% |
| bandit | 96.5% | 95% |
| learning | 88.3% | 85% |
| routes (HTTP, in-process) | 76.8% | 75% |
| engines (resolver, fallback) | 96.1% | — |
| http (security layer) | 86.7% | — |
| stt | 55.0% (Whisper itself is mocked; real STT runs in the browser tests) | — |
| tts | 51.3% (Piper process is mocked; real voices run in the browser tests) | — |
| **server overall** | **84.8%** (branches 72.7%) | 80% |
| **client overall** | **45.4%** (every screen renders; triage → emergency flow; API client) | 40% |

## Latency (this laptop, 16 cores, container with 3 GB memory)

Per stage, from `/api/metrics` during browser runs (n is small, so treat as indicative):

| Stage | Engine | Mean |
|---|---|---|
| decode | phonetic | 2–99 ms (first call includes warm-up) |
| speech → text | local Whisper, no CPU limit | ~3.1 s for a 6 s clip |
| language detect | shared encoder pass | ~1.6 s (part of the STT time) |
| voice, new text | Piper | 1.1–1.7 s (en), 1.1–3.3 s (ta) |
| voice, repeated phrase | cache | 2.4 ms |

STT under a CPU limit (same clip): 3.1 s unlimited, 17 s at `cpus: 4`, 26–32 s at `cpus: 2`: see DECISIONS #8.

## Load test (`npm run load-test -w server`, 8 clients, 15 s, 2 CPUs, 3 GB)

| Scenario | Requests | req/s | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|---|
| POST /api/understand (text) | 2514 | 167.2 | 30.2 ms | 69.1 ms | 185.4 ms | 0 |
| POST /api/tts (repeated phrase, cached) | 15385 | 1025.6 | 2.4 ms | 6.9 ms | 102.5 ms | 0 |
| POST /api/tts (new text, Piper) | 23 | 1.1 | 7146 ms | 8606 ms | 8702 ms | 0 |

Piper synthesises one request at a time, so new text under 8-way contention queues (7 s p50); one request alone takes
1.1–1.7 s. Run with `RATE_LIMIT_SPEECH_PER_MIN` raised, or most requests get 429 by design.

## Cloud engines

| Engine | Status |
|---|---|
| Wispr Flow, Gemini, OpenAI, Sarvam, Twilio | **requires a key: not measured in CI.** Contract tests with mocked HTTP cover success, 401, 429, 5xx, timeout and malformed responses, and local-vs-cloud parity. |

## Image

1.2 GB unpacked (0.70 GB compressed): node_modules 288 MB, models 435 MB, Piper 224 MB, client 1.2 MB.
