import { makeClip, silence, useMic } from './audio';

/** Waits for the app to be ready (model loaded), then makes the speech clips once. */
export default async function globalSetup(): Promise<void> {
  const base = process.env.BASE_URL ?? 'http://localhost:3000';
  for (let i = 0; i < 120; i++) {
    const ok = await fetch(`${base}/api/ready`)
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  useMic(silence());
  // "water please" (English), and an English-accented "thanni venum" (Tamil words, as a non-native speaker says them).
  await makeClip(base, 'water', 'I want some water please', 'en');
  await makeClip(base, 'thanni', 'thanni venum', 'en');
  await makeClip(base, 'sleepme', 'sleep me', 'en');
  await makeClip(base, 'caller', 'Hello uncle, how are you feeling today?', 'en');
}
