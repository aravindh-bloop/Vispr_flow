import type { Detection } from './language.js';

export type ConversationMessage = { role: 'user' | 'human'; content: string };

/** Everything the STT engines may use to improve accuracy. All fields are best-effort. */
export type SttContext = {
  /** ISO 639-1 codes, primary first, e.g. ["ta", "en"]. */
  languages: string[];
  speakerName?: string;
  listenerName?: string;
  dictionary: string[];
  sessionId?: string;
  messages: ConversationMessage[];
  /** Report the detected language (ta/hi/en) of the utterance. */
  detect?: boolean;
  /**
   * Decode in this language even when detecting. Whisper's detector misreads Indian-accented Tamil as English
   * (measured on a real speaker: English 0.82–0.99 for Tamil speech), and decoding Tamil sounds as English gives
   * English-looking nonsense. The app's selected language is the reliable signal; detection only informs.
   */
  forceLang?: string;
};

export type SttEngineName = 'local-whisper' | 'wispr-flow';

export type SttResult = { text: string; engine: SttEngineName; ms: number; detected?: Detection };

export class SttError extends Error {
  constructor(
    message: string,
    readonly engine: SttEngineName,
    readonly code: 'timeout' | 'unavailable' | 'bad_audio' | 'upstream' | 'auth' | 'rate_limited' | 'malformed' | 'network',
  ) {
    super(message);
  }
}
