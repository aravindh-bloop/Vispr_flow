# Changelog

Hackathon build, summarised by phase. Dates 2026-11-28 to 2026-11-30.

## 0.3.1 — Evaluation pass
- Zero lint warnings: every function under complexity 15 (screens split into hooks + view components).
- The one-off "water cold me" rule became a general temperature + drink/food rule (en/ta/hi).
- Playwright browser journeys and an axe-core accessibility scan run in CI against the Docker image.
- Client tests 6 → 43; server route tests in-process; coverage thresholds raised; Dependabot and CodeQL.

## 0.3.0 — Hardening pass
- **Engines:** startup resolver, per-stage local/cloud interfaces, runtime fallback with banner, Wispr retry rules, contract and parity tests.
- **Security:** helmet CSP, rate limits, upload caps, zod on every route, admin guard, request IDs, `SECURITY.md`.
- **Config:** one validated module; every variable in `.env.example` and the README.
- **Observability:** JSON logs, `/api/metrics`, `/api/ready`, per-stage latency, optional Sentry.
- **Quality:** ESLint + Prettier, no non-null assertions, split complex functions, TSDoc, versioned migrations.
- **Infra:** non-root container, healthchecks, TTS cache, load test; CI on GitHub Actions; MIT license; audit 6 → 0.

## 0.2.x — Language and voice
- Decode in the selected language (auto-detection opt-in); Tamil + English mode; English loanwords shown in English.
- Everyday intents from broken speech (en/ta/hi/mixed); sentence repair (phrase bank → LLM validated → keyless rules).
- Simpler home and call screens; the app speaks only the speaker's words.
- Pain/emergency check-in with caregiver summary; Piper offline voices; Whisper small; background-speech filter.

## 0.1.x — Core
- Phonetic decoder, contextual bandit, learning from confirmations, emergency flow, tiles, conversation, progress.
- Care features: reminders, pain log, daily summary, backup/restore, train-my-voice, demo speaker.
- Docker one-command run; offline PWA.
