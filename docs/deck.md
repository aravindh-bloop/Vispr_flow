# Vispr Flow
### Everyday access for all — a voice for people whose speech is hard to understand

Scaler × Wispr Flow "India Runs on Voice", Round 2 · github.com/aravindh-bloop/Vispr_flow

---

## 1. Problem & solution

**Problem.** After a stroke — or with Parkinson's, ALS or cerebral palsy — many people develop **dysarthria**: slow,
slurred, broken speech. Family understands some of it; doctors, shopkeepers and phone callers often don't. Voice
assistants are trained on clear speech and fail exactly these users. People stop talking and point.

**Solution — Vispr Flow.** The speaker taps once and talks at their own pace (it never cuts them off). Vispr Flow
works out what they *mean* and **says it clearly to the listener, in the listener's language** (Tamil, Hindi, English).
When it isn't sure, it shows three big picture cards instead of guessing. Every confirmation teaches it that
person's own way of speaking — tomorrow it understands faster.

Around it: a 2×6 picture-tile board, an emergency SOS with a 5-second cancel that alerts the caregiver with location,
a doctor-visit conversation mode, phone-call captions, and a progress dashboard for speech therapists.

---

## 2. Who it's for — and how many

| | Figure | Source |
|---|---|---|
| New strokes in India per year | **≈ 1.29 million** (GBD 2019) | [ICMR-linked Lancet Regional Health SE Asia series, via ThePrint](https://theprint.in/health/india-recorded-13-lakh-stroke-cases-in-2019-highest-in-southeast-asia-finds-lancet-study/1798324) |
| People in India living after a stroke | **≈ 9.65 million** (GBD 2019) | same |
| Stroke survivors with dysarthria | **20–42 %** | [BMC Neurology 2022, systematic review (PMC9479301)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9479301/) |
| People with Parkinson's who develop dysarthria | **44–88 %** | [ASHA Practice Portal — Dysarthria in Adults](https://www.asha.org/Practice-Portal/Clinical-Topics/Dysarthria-in-Adults) |
| People with neuromuscular disease (incl. ALS) with dysarthria | **26–62 %** | same |

**Our estimate (not a published figure):** 1.29 M new strokes × 20–42 % ⇒ roughly **260,000–540,000 people in India
start living with post-stroke dysarthria every year** — before counting Parkinson's, ALS and cerebral palsy.

**Users:** the speaker; their caregiver (sets up by voice, confirms, gets alerts); doctors and therapists (conversation
mode, progress export).

---

## 3. What it depends on — and what happens if that changes

| Step | With keys (higher accuracy) | Without keys / if a service gets costly or stops |
|---|---|---|
| Speech → text | **Wispr Flow API**, given the speaker's languages, family names, learned slurred forms and the conversation | Whisper running on our own server, model baked into the Docker image |
| Meaning | LLM (Gemini or OpenAI) **fused** with our phonetic decoder; medical phrases capped so they always need confirmation | Our own phonetic decoder + per-speaker learning (contextual bandit) |
| Voice | Sarvam (natural Indian voices) | Browser / phone voice, on-device |
| Emergency | Twilio SMS | WhatsApp message with location, built on the phone — works offline and queues |

**Every feature works end to end with no keys**, on our own server with no internet needed; and on the phone,
**tiles and SOS keep working even with no connection at all**. Any cloud error falls back to the local engine for
that request. One `docker compose up`, one container, one port.

---

## 4. Launch plan

1. **Pilot (8 weeks):** 2 rehabilitation centres in Chennai, **50 patients** with post-stroke dysarthria. Speech
   therapists do setup with each family; we track first-try understanding, words learned, emergency use and
   caregiver time saved (the progress CSV is built for this).
2. **Hospital stroke units:** start Vispr Flow at discharge, so families leave with a working voice on day one.
3. **Channel — speech therapists:** they set up patients, read the progress dashboard and prescribe practice from
   *Needs practice*.
4. **Pricing:** **free for families** (local engine, no keys, runs offline); **paid for clinics** (multi-patient dashboards,
   cloud accuracy engines, support).

---

## 5. Why it works — built and measured, not mocked

- In-house phonetic decoder for Tamil, Hindi and English scripts; calibrated confidence decides *speak / ask / retry*.
- Learns each speaker online from every confirmation; simulation over 20 speakers × 300 utterances: first-try
  understanding **76 % → 88 %** for severe dysarthria (honestly reported: simple fixed weights do about as well; our
  bandit adds per-context learning, forgetting during recovery and safe auto-speak).
- Safety: nothing is auto-spoken before it's been confirmed; medical sentences always need confirmation; emergency
  words in any script start a cancellable alert.
- 96 automated tests; end-to-end tests in a real browser with a simulated microphone; one-command Docker start.
