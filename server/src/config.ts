/**
 * Reads optional environment and decides which engine runs each step.
 * Nothing here may throw: every key is optional and the local engine is always the fallback.
 */
export const VERSION = '0.1.0';

export type LlmProvider = 'gemini' | 'openai' | 'none';
export type SttEngine = 'local' | 'wispr';
export type DecoderEngine = 'phonetic' | 'hybrid';
export type TtsEngine = 'browser' | 'sarvam';

function str(name: string): string | undefined {
  const v = process.env[name]?.trim();
  // Treat the .env.example placeholders as "not set" so copying the example never breaks boot.
  if (!v || /^your-.*-here$/i.test(v)) return undefined;
  return v;
}

function validTimezone(tz: string | undefined): string | undefined {
  if (!tz) return undefined;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

function provider(): LlmProvider {
  const v = (str('LLM_PROVIDER') ?? 'none').toLowerCase();
  return v === 'gemini' || v === 'openai' ? v : 'none';
}

export const config = {
  port: Number(str('PORT') ?? 3000) || 3000,
  dataDir: str('DATA_DIR') ?? '/data',
  modelsDir: str('MODELS_DIR') ?? '/models',
  whisperModel: str('WHISPER_MODEL') ?? 'Xenova/whisper-base',
  wisprApiKey: str('WISPR_API_KEY'),
  // REST endpoint per https://api-docs.wisprflow.ai/rest_api_transcribe (Bearer auth).
  wisprApiUrl: str('WISPR_API_URL') ?? 'https://platform-api.wisprflow.ai/api/v1/dash/api',
  llmProvider: provider(),
  geminiApiKey: str('GEMINI_API_KEY'),
  openaiApiKey: str('OPENAI_API_KEY'),
  sarvamApiKey: str('SARVAM_API_KEY'),
  /** Used for time-of-day context when the client doesn't send its local time. */
  timezone: validTimezone(str('APP_TIMEZONE')) ?? 'Asia/Kolkata',
} as const;

function llmReady(): boolean {
  if (config.llmProvider === 'gemini') return Boolean(config.geminiApiKey);
  if (config.llmProvider === 'openai') return Boolean(config.openaiApiKey);
  return false;
}

export const engines: { stt: SttEngine; decoder: DecoderEngine; tts: TtsEngine } = {
  stt: config.wisprApiKey ? 'wispr' : 'local',
  decoder: llmReady() ? 'hybrid' : 'phonetic',
  tts: config.sarvamApiKey ? 'sarvam' : 'browser',
};

/** Human-readable reasons a cloud engine is off, logged once at startup as warnings. */
export function missingKeyWarnings(): string[] {
  const w: string[] = [];
  if (engines.stt === 'local') w.push('WISPR_API_KEY not set: using local Whisper STT');
  if (engines.decoder === 'phonetic') {
    w.push(
      config.llmProvider === 'none'
        ? 'LLM_PROVIDER=none: using phonetic decoder only'
        : `LLM_PROVIDER=${config.llmProvider} but its API key is missing: using phonetic decoder only`,
    );
  }
  if (engines.tts === 'browser') w.push('SARVAM_API_KEY not set: using browser speechSynthesis');
  return w;
}
