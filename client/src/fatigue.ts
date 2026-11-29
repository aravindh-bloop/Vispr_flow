/**
 * Fatigue rule: 3 failures (retry routes, second ✗) within 120 s → "Let's rest. Use the tiles."
 * and no automatic listening for 2 minutes. Pure state machine, unit-tested.
 */
export const FATIGUE = { FAILURES: 3, WINDOW_MS: 120_000, REST_MS: 120_000 } as const;

export class FatigueTracker {
  private failures: number[] = [];
  private restUntil = 0;

  /** Records a failure; returns true when this failure starts a rest period. */
  fail(now = Date.now()): boolean {
    this.failures = [...this.failures.filter((t) => now - t < FATIGUE.WINDOW_MS), now];
    if (this.failures.length >= FATIGUE.FAILURES && !this.resting(now)) {
      this.restUntil = now + FATIGUE.REST_MS;
      this.failures = [];
      return true;
    }
    return false;
  }

  resting(now = Date.now()): boolean {
    return now < this.restUntil;
  }

  restMsLeft(now = Date.now()): number {
    return Math.max(0, this.restUntil - now);
  }

  success(): void {
    this.failures = [];
  }
}

export const fatigue = new FatigueTracker();
