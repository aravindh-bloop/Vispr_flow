import { expect, openAs, sayClip, test } from './fixtures';

test('fresh install: welcome → demo speaker → home', async ({ page, problems }) => {
  await page.goto('/');
  await page
    .getByText(/demo speaker/i)
    .filter({ visible: true })
    .first()
    .click();
  await expect(page.getByText('Tap and speak').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Murugan').filter({ visible: true }).first()).toBeVisible();
  expect(problems).toEqual([]);
});

test('English: "I want some water please" is understood and spoken back in English', async ({ page, speaker, spoken, problems }) => {
  await openAs(page, speaker, 'en');
  await sayClip(page, 'water');
  await expect(page.getByText(/water/i).filter({ visible: true }).first()).toBeVisible();
  await expect.poll(() => spoken.some((s) => s.lang === 'en' && /water/i.test(s.text))).toBe(true);
  expect(problems).toEqual([]);
});

test('Tamil: the app stays in Tamil and answers in Tamil', async ({ page, speaker, spoken, problems }) => {
  await openAs(page, speaker, 'ta');
  await sayClip(page, 'thanni');
  await expect(
    page
      .getByText(/தண்ணி வேணும்/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  const card = page.getByRole('button', { name: /தண்ணி வேணும்/ }).first();
  if (await card.isVisible()) await card.click();
  await expect.poll(() => spoken.some((s) => s.lang === 'ta' && /தண்ணி/.test(s.text))).toBe(true);
  expect(spoken.every((s) => s.lang === 'ta')).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem('vf.uiMode'))).toBe('ta');
  expect(problems).toEqual([]);
});

test('broken speech: "sleep me" becomes a full sentence', async ({ page, speaker, spoken }) => {
  await openAs(page, speaker, 'en');
  await sayClip(page, 'sleepme');
  await expect(
    page
      .getByText(/I want to sleep/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect.poll(() => spoken.some((s) => /I want to sleep/.test(s.text))).toBe(true);
});

test('call: the caller is captioned (not spoken); Reply speaks a clean sentence; Speaker resumes', async ({ page, speaker, spoken }) => {
  await openAs(page, speaker, 'en', '/conversation');
  await import('./audio').then((a) => a.useMic(`${a.AUDIO_DIR}/caller.wav`));
  await page.getByRole('switch', { name: /Speaker/ }).click();
  await expect(
    page
      .getByText(/how are you feeling/i)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  expect(spoken).toEqual([]);
  await import('./audio').then((a) => a.useMic(`${a.AUDIO_DIR}/sleepme.wav`));
  await page.getByRole('button', { name: /Reply/ }).click();
  await expect(page.getByText('I want to sleep').filter({ visible: true }).first()).toBeVisible();
  await expect.poll(() => spoken.some((s) => /I want to sleep/.test(s.text))).toBe(true);
  await expect(page.getByRole('switch', { name: /Speaker/ })).toHaveAttribute('aria-checked', 'true');
});

test('quick phrases, triage disclaimer, SOS cancel', async ({ page, speaker, problems }) => {
  await openAs(page, speaker, 'en', '/tiles');
  await expect(
    page
      .getByText(/I want water/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await page.goto('/triage');
  await expect(page.getByText(/108/).filter({ visible: true }).first()).toBeVisible();
  await page.goto('/');
  await page.getByText('SOS').filter({ visible: true }).first().click();
  await page.getByRole('button', { name: /CANCEL/ }).click();
  await expect(
    page
      .getByText(/cancelled/i)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  expect(problems).toEqual([]);
});
