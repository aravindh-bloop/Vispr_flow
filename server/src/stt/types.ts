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
  /** Detect the spoken language per utterance (ta/hi/en) instead of forcing languages[0]. */
  detect?: boolean;
};

export type SttEngineName = 'local-whisper' | 'wispr-flow';

export type SttResult = { text: string; engine: SttEngineName; ms: number; detected?: Detection };

export class SttError extends Error {
  constructor(
    message: string,
    readonly engine: SttEngineName,
    readonly code: 'timeout' | 'unavailable' | 'bad_audio' | 'upstream' | 'auth',
  ) {
    super(message);
  }
}
