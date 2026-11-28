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
};

export type SttEngineName = 'local-whisper' | 'wispr-flow';

export type SttResult = { text: string; engine: SttEngineName; ms: number };

export class SttError extends Error {
  constructor(
    message: string,
    readonly engine: SttEngineName,
    readonly code: 'timeout' | 'unavailable' | 'bad_audio' | 'upstream' | 'auth',
  ) {
    super(message);
  }
}
