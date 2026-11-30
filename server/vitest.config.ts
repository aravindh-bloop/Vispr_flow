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
        // Measured 2026-11-30: decoder 93.7 %, bandit 96.5 %, learning 88.3 %, routes 76.8 %, overall 84.8 % (lines).
        'src/decoder/**': { lines: 90 },
        'src/bandit/**': { lines: 95 },
        'src/learning.ts': { lines: 85 },
        'src/routes/**': { lines: 75 },
        lines: 80,
      },
    },
  },
});
