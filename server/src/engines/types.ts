/**
 * One interface per pipeline stage. Each stage has a local engine (always available, no keys) and an optional
 * cloud engine (enabled by a key). The resolver picks one per stage at startup; every request still falls back
 * to the local engine if the cloud engine fails (see fallback.ts).
 */
import type { ParsedWav } from '../audio/wav.js';
import type { LlmDecoder } from '../decoder/llm.js';
import type { LlmRepairer } from '../repair.js';
import type { SttContext, SttResult } from '../stt/types.js';

export type Stage = 'stt' | 'decoder' | 'tts' | 'alerts';
export const STAGES: Stage[] = ['stt', 'decoder', 'tts', 'alerts'];

/** Speech → text. */
export interface SttEngine {
  readonly name: 'wispr-flow' | 'local-whisper';
  readonly cloud: boolean;
  transcribe(bytes: Uint8Array, wav: ParsedWav, ctx: SttContext): Promise<SttResult>;
}

/** Heard text → meaning. The phonetic decoder always runs; a cloud decoder adds an LLM reading and repair. */
export interface Decoder {
  readonly name: 'hybrid' | 'phonetic';
  readonly cloud: boolean;
  readonly llm: LlmDecoder | null;
  readonly repairer: LlmRepairer | null;
}

/** Text → WAV audio. */
export interface TtsEngine {
  readonly name: 'sarvam' | 'piper';
  readonly cloud: boolean;
  synthesize(text: string, lang: string, rate: number): Promise<Buffer>;
}

export type AlertResult = { ok: true; sid: string } | { ok: false; error: string };

/** Emergency alert delivery. The local "alerter" is a WhatsApp link the caregiver's phone opens. */
export interface Alerter {
  readonly name: 'sms' | 'whatsapp-link';
  readonly cloud: boolean;
  send(to: string, body: string): Promise<AlertResult>;
}
