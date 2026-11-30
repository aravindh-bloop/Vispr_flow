# Decisions

Short records of why things are the way they are.

**1. Two engines per stage (local + cloud).** *Why:* evaluators run `docker compose up` with no keys, and a person
who depends on the app can't have it stop when a key expires or the network drops. The cloud engine only adds quality;
every feature works on the local one. *Cost:* two code paths per stage, so contract and parity tests.

**2. Greedy card 1, Thompson sampling on cards 2–3.** *Why:* measured in `npm run simulate:bandit`. Sampling every card
cost accuracy early (severe, first 50: 69.6% vs 75.8% greedy-card-1). The speaker must never see an experiment as their
first answer. Fixed weights stay level or slightly ahead on first-guess accuracy; the bandit's value is per-context
learning, forgetting and calibrated posteriors for the auto-speak decision. See README → How it learns.

**3. Whisper small (not base or large-v3-turbo).** *Why:* measured on 16 sentences: Tamil character errors 21–26% (base)
→ 10–13% (small); large-v3-turbo was worse on Tamil (16–20%) and 2× slower. Small is ~240 MB and ~3 s per utterance on
CPU. Limit: test speech was synthetic, not dysarthric.

**4. Decode in the selected language; auto-detection is opt-in.** *Why:* on a real speaker Whisper's detector rated
Indian-accented Tamil as English (82–99%), and decoding Tamil sounds as English gave "Thani Venom". The app's language
selector is the reliable signal; detection still runs for Tamil + English mixing.

**5. Piper for voices.** *Why:* offline neural voices for Tamil, Hindi and English with no key, ~0.1–1.7 s per sentence,
so the app can speak anywhere. *Cost:* GPL-3.0 (run as a separate process, not linked) and the Hindi voice is
non-commercial; Sarvam is the commercial route (README → Third-party licenses).

**6. Rule-based triage, not a model.** *Why:* a pain check-in must be predictable and auditable. Fixed questions, the
speaker answers, red flags only pre-highlight "Yes", the summary is a template made from the answers. An LLM may smooth
wording only if a check finds nothing added.

**7. No voice cloning (yet).** *Why:* the product speaks *as* the person, but a cloned voice of someone with dysarthria
needs consent, clean training audio they can't provide, and brings abuse risks. A clear neutral voice is the safe
first version; cloning from earlier recordings is roadmap, with consent.

**8. No CPU limit in docker-compose.** *Why:* measured: ONNX Runtime starts a thread per host core and a CFS quota
throttles them (3.1 s per utterance unlimited vs 17 s at 4 CPUs, 26–32 s at 2). Memory is limited (3 GB).

**9. SQLite, one file.** *Why:* one container, no setup, a backup is a file. Versioned migrations in `server/migrations`.
