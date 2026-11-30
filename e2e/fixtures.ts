import { test as base, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { AUDIO_DIR, useMic } from './audio';

type Speaker = { id: number; name: string };

/** A throwaway speaker per test (never touches real speakers), plus page error and CSP collection. */
export const test = base.extend<{ speaker: Speaker; problems: string[]; spoken: { text: string; lang: string }[] }>({
  speaker: async ({ baseURL }, use) => {
    const res = await fetch(`${baseURL}/api/profile`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'E2E Tester', languages: ['ta', 'en'], family: [], routine: [] }),
    });
    const { profile } = (await res.json()) as { profile: Speaker };
    await use(profile);
    await fetch(`${baseURL}/api/profile/${profile.id}`, { method: 'DELETE', headers: { origin: String(baseURL) } });
  },
  problems: async ({ page }, use) => {
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (/Content Security Policy|Refused to/i.test(m.text())) problems.push(`csp: ${m.text()}`);
    });
    await use(problems);
  },
  spoken: async ({ page }, use) => {
    const spoken: { text: string; lang: string }[] = [];
    page.on('request', (r) => {
      if (r.url().endsWith('/api/tts')) spoken.push(r.postDataJSON() as { text: string; lang: string });
    });
    await use(spoken);
  },
});
export { expect };

/** Opens the app as this speaker in the given language (auto-switch paused so it stays put). */
export async function openAs(page: Page, speaker: Speaker, mode: 'en' | 'ta' | 'hi' | 'tg', path_ = '/'): Promise<void> {
  await page.goto('/');
  await page.evaluate(
    ([id, m]) => {
      localStorage.setItem('vf.profileId', String(id));
      localStorage.setItem('vf.uiMode', String(m));
      localStorage.setItem('vf.langPausedUntil', String(Date.now() + 600_000));
      localStorage.setItem('vf.welcomed', '1');
    },
    [speaker.id, mode] as const,
  );
  await page.goto(path_);
}

/** Taps the big mic with this clip playing into the fake microphone. */
export async function sayClip(page: Page, name: string): Promise<void> {
  useMic(path.join(AUDIO_DIR, `${name}.wav`));
  await page.locator('main button.aspect-square').click();
}
