/** Audio / transcript clean-up around local Whisper. Pure functions, unit-tested. */

/**
 * Trim leading/trailing silence (keeps `padMs` around speech). The recorder deliberately keeps ~4 s of
 * silence after the speaker stops; Whisper tends to hallucinate repetition loops on long silent tails.
 */
export function trimSilence(samples: Float32Array, rate: number, padMs = 300, frameMs = 20): Float32Array {
  const frame = Math.max(1, Math.round((rate * frameMs) / 1000));
  const frames = Math.floor(samples.length / frame);
  if (frames === 0) return samples;
  const rms = new Float32Array(frames);
  let peak = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * frame; i < (f + 1) * frame; i++) sum += samples[i] * samples[i];
    rms[f] = Math.sqrt(sum / frame);
    peak = Math.max(peak, rms[f]);
  }
  // Speech = frames above 10% of the loudest frame (and above a tiny absolute floor).
  const thr = Math.max(0.005, peak * 0.1);
  let first = rms.findIndex((r) => r > thr);
  if (first < 0) return samples.subarray(0, 0);
  let last = frames - 1;
  while (last > first && rms[last] <= thr) last--;
  const pad = Math.round(padMs / frameMs);
  first = Math.max(0, first - pad);
  const end = Math.min(samples.length, (last + 1 + pad) * frame);
  return samples.subarray(first * frame, end);
}

/** Collapse a word or phrase repeated 3+ times in a row ("x x x x" → "x") — Whisper's loop hallucination. */
export function collapseRepeats(text: string, maxN = 4): string {
  let words = text.split(/\s+/).filter(Boolean);
  for (let n = 1; n <= maxN; n++) {
    const out: string[] = [];
    let i = 0;
    while (i < words.length) {
      const gram = words.slice(i, i + n).join(' ');
      let reps = 1;
      while (gram && words.slice(i + reps * n, i + (reps + 1) * n).join(' ') === gram) reps++;
      if (reps >= 3) {
        out.push(...words.slice(i, i + n));
        i += reps * n;
      } else {
        out.push(words[i]);
        i++;
      }
    }
    words = out;
  }
  return words.join(' ');
}

/** Whisper's stock outputs for noise / silence (from its training subtitles), when they are the whole transcript. */
const NOISE_TRANSCRIPTS = [
  /^(thanks|thank you) for watching[.!]*$/i,
  /subscribe/i,
  /subtitles? (by|from)/i,
  /amara\.org/i,
  /^\W*(inaudible|music|applause|silence|noise|laughter)\W*$/i,
];
/** Empty, or one of Whisper's known hallucinations on silence/noise ("Thanks for watching", "[Music]"). */
export function isNoiseTranscript(text: string): boolean {
  const t = text.trim();
  return !t || NOISE_TRANSCRIPTS.some((r) => r.test(t));
}

/** Whisper loop that collapseRepeats can't catch: a phrase of 2+ words repeated (often cut off at the token cap). */
export function looksLikeLoop(text: string): boolean {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  for (let n = 2; n <= 4; n++) {
    const seen = new Map<string, number>();
    for (let i = 0; i + n <= words.length; i++) {
      const g = words.slice(i, i + n).join(' ');
      const last = seen.get(g);
      if (last !== undefined && i - last >= n) return true; // same phrase again, not overlapping
      if (last === undefined) seen.set(g, i);
    }
  }
  return false;
}
