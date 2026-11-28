import { MemoryArmStore } from '../src/bandit/store';
import { mulberry32 } from '../src/bandit/rng';
import { MemoryRepo, seedMemoryProfile } from '../src/decoder/memory-repo';
import { STARTER_PHRASES } from '../src/starter-phrases';

export const AFTERNOON = 15 * 60 + 30; // "day", away from meals/medicine
export const LUNCH = 13 * 60;

/** Fresh Tamil speaker with the 24 starter phrases and nothing learned yet. */
export function freshSpeaker(seed = 1) {
  const repo = new MemoryRepo();
  const arms = new MemoryArmStore();
  const { profileId, ids } = seedMemoryProfile(
    repo,
    {
      name: 'Test',
      languages: ['ta', 'en'],
      replyLang: 'ta',
      routine: [
        { type: 'meal', time: '13:00' },
        { type: 'medicine', time: '08:00' },
      ],
    },
    STARTER_PHRASES.map((p) => ({ ...p, text: p.ta })),
  );
  return { repo, arms, profileId, ids, rng: mulberry32(seed) };
}
