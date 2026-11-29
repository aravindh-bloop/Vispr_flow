# Demo video script (≤ 3 min)

Recorded on a laptop at `http://localhost:3000` (or a phone over HTTPS — see README → Using a phone).
Two people: **the speaker** (role-playing Murugan, a stroke survivor with slurred Tamil speech) and **the caregiver / doctor**.
Turn the laptop volume up — the app speaks.

| Time | What to show | What to do / say |
|---|---|---|
| 0:00–0:20 | **Problem** | Speaker says *"thanni venum"* slowly and slurred, with a pause. Family member looks puzzled; a phone assistant gets it wrong. Caption: *"20–42% of stroke survivors have slurred speech (dysarthria)."* |
| 0:20–0:40 | **Setup by voice** | Open the app → **Set up a speaker** → tap **🎤 Tap and describe the speaker**. Caregiver says: *"His name is Murugan, wife Lakshmi, son Karthik, speaks Tamil and English, lunch at 1, BP tablet at 8."* Show the filled cards + the read-back. Tap **✓ Yes, save**, record one starter phrase, then **Skip** the rest. |
| 0:40–1:30 | **Core (money shot)** | Speak screen. Speaker says a slurred phrase → **3 big cards** (*"இதுவா… / Did you mean…"*) → tap the right card → it's **spoken in Tamil**. Say the same thing again (cards again, pick) → third time it's **spoken straight away** with the toast ***"Understood faster than last time: …% → …%"***. Tap ✓. |
| 1:30–2:00 | **Doctor visit** | Bottom bar → **💬 Conversation**. Toggle reply language to **English**. *Speaker talks* → "I am in pain" card → spoken in English. Doctor taps **Reply**: *"Where does it hurt?"* → shown large and read out slowly. Speaker answers. Tap **📤 Share transcript**. |
| 2:00–2:20 | **Emergency** | Speaker says *"vali… kai"* → red screen **"Sending help to Lakshmi in 5…"** with a giant CANCEL. Let it reach 0 → WhatsApp button with the message and a Google Maps link. (Show CANCEL once too.) |
| 2:20–2:40 | **Progress** | Bottom bar → **📈 Progress**: today's clarity, 14-day trend, learning curve, *Needs practice*. Mention the CSV export for speech therapists. |
| 2:40–3:00 | **Runs anywhere, no keys** | Terminal: `docker compose up` with **no `.env`** → banner *"Running local engine (private, offline)"*. Then add `WISPR_API_KEY` to `.env`, `docker compose up -d` → banner *"Wispr Flow active"*. Close on the GitHub URL. |

**Tips**
- Use **Load demo speaker (Murugan)** if you want to skip setup: the Progress screen then already has a trend (synthetic history — say so on screen).
- With the demo speaker, these are auto-spoken: *thanni (venum)*, *maathirai*, *vali* (→ emergency). These give three cards first: *saapaadu*, *aama*, *illa* — use them for the "cards → learns → auto-spoken" moment (or a fresh profile from Setup). Recognition depends on the voice; rehearse once.
- Speak slowly with pauses — the recorder waits for 4 s of silence, never cuts off.
