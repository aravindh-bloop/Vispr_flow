/** Beta posterior for one (profile, phrase, context) arm. */
export type Arm = {
  profileId: number;
  phraseId: number;
  contextKey: string;
  alpha: number; // successes + 1
  beta: number; // failures + 1
  pulls: number;
};

export interface ArmStore {
  get(profileId: number, phraseId: number, contextKey: string): Arm | undefined;
  put(arm: Arm): void;
}

/** A new arm with the uniform Beta(1,1) prior. */
export function freshArm(profileId: number, phraseId: number, contextKey: string): Arm {
  return { profileId, phraseId, contextKey, alpha: 1, beta: 1, pulls: 0 };
}

export class MemoryArmStore implements ArmStore {
  private arms = new Map<string, Arm>();
  private k(p: number, ph: number, c: string) {
    return `${p}:${ph}:${c}`;
  }
  get(profileId: number, phraseId: number, contextKey: string): Arm | undefined {
    const a = this.arms.get(this.k(profileId, phraseId, contextKey));
    return a && { ...a };
  }
  put(arm: Arm): void {
    this.arms.set(this.k(arm.profileId, arm.phraseId, arm.contextKey), { ...arm });
  }
  all(): Arm[] {
    return [...this.arms.values()];
  }
}
