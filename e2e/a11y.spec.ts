import AxeBuilder from '@axe-core/playwright';
import { expect, openAs, test } from './fixtures';

/** WCAG 2.1 A/AA checks with axe-core on every main screen: no serious or critical violations. */
for (const [name, path] of [
  ['home', '/'],
  ['quick phrases', '/tiles'],
  ['call', '/conversation'],
  ['settings', '/settings'],
  ['pain check-in', '/triage'],
  ['progress', '/progress'],
] as const) {
  test(`accessibility: ${name}`, async ({ page, speaker }) => {
    await openAs(page, speaker, 'en', path);
    await page.waitForLoadState('networkidle');
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} × ${v.help}`)).toEqual([]);
  });
}
