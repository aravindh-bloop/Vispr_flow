# Security policy

## Reporting a vulnerability

Please report security issues **privately** using GitHub's
[private vulnerability reporting](https://github.com/aravindh-bloop/Vispr_flow/security/advisories/new)
(Security → Report a vulnerability). Do not open a public issue for a vulnerability.

Include what you found, how to reproduce it, and the impact you expect. We aim to acknowledge reports within
3 days and to fix confirmed issues as quickly as we can; we will credit you in the fix unless you prefer not.

## Supported versions

Only the latest commit on `main` is supported.

## How Vispr Flow handles data

- **Local by default.** With no keys, everything runs inside the container: speech recognition (Whisper),
  understanding (phonetic decoder) and voices (Piper). Audio and text never leave the machine.
- **Storage.** Speakers, phrases, learned speech forms, care logs and alerts are stored in one SQLite file in the
  `vispr-data` Docker volume (`/data`). Audio is never stored: it is transcribed in memory and discarded.
- **No telemetry.** The app sends no analytics, tracking or crash reports anywhere. Error tracking is off unless
  you set `SENTRY_DSN` yourself.
- **Cloud engines are opt-in.** Only if you add a key does the matching data go to that provider:
  audio to Wispr Flow (`WISPR_API_KEY`), transcribed text to Gemini/OpenAI (`LLM_PROVIDER` + key), text to be
  spoken to Sarvam (`SARVAM_API_KEY`), an emergency message to Twilio (`TWILIO_*`). OpenAI requests are sent with
  `store: false`.
- **Deleting a speaker** removes everything learned about them (phrases, speech forms, history, alerts).

## Hardening in place

- Every request body, query and path parameter is validated (zod); invalid input gets a 400 with a clear error.
- Size limits: audio uploads ≤ 5 MB and WAV only (MIME type and RIFF/WAVE header checked), JSON ≤ 100 KB
  (backup restore ≤ 5 MB).
- Rate limits per IP: speech endpoints 60/min, alerts 5/min, setup 20/min (configurable).
- Security headers via helmet, including a Content-Security-Policy that only allows the app's own origin
  (plus `blob:` for the recorder worklet and TTS audio); `X-Powered-By` is disabled.
- Errors never expose stack traces; every response carries an `X-Request-Id` that also appears in the logs.
- Destructive endpoints (delete a speaker, restore a backup): with `ADMIN_TOKEN` set they require the
  `X-Admin-Token` header; without it they accept browser requests only from the app's own origin and other
  requests only from localhost. The same-origin check stops other websites (CSRF); it is **not** authentication.
  If the app is reachable by people you don't trust, set `ADMIN_TOKEN` and put it behind HTTPS.
- Secrets come only from environment variables; `.env` is git-ignored and never baked into the image.
- The container runs as a non-root user.

## Known limitations

- There are no user accounts: anyone who can reach the app can use every speaker on it. Run it on a trusted
  network or behind your own authentication proxy.
- `npm audit --audit-level=high` runs in CI on every push.
