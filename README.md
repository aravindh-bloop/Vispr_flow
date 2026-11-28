# Vispr Flow

Voice-first web app for people with dysarthria: the speaker talks, Vispr Flow works out what they mean and says it clearly to the listener, in the listener's language — and learns each speaker's speech from caregiver confirmations.

## Run

```bash
docker compose up
```

Then open http://localhost:3000.

**Keys are optional.** With no `.env` the app runs entirely on its local engine (on-device Whisper + our phonetic decoder + browser speech). Copy `.env.example` to `.env` and add keys for higher accuracy.

## Credits

_To be filled in as third-party snippets are used._
