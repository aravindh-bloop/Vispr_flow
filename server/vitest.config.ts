import { defineConfig } from 'vitest/config';

/**
 * Coverage thresholds for the core learning code are set at (just under) what the tests measure today, so they
 * catch regressions without being invented. Measured: see docs/EVALUATION.md.
 */
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'json-summary', 'lcov'],
      thresholds: {
        // Measured 2026-11-30: decoder 87.6 %, bandit 94.2 %, learning 88.2 %, overall 74.9 % (lines).
        'src/decoder/**': { lines: 85 },
        'src/bandit/**': { lines: 90 },
        'src/learning.ts': { lines: 85 },
        lines: 70,
      },
    },
  },
});
