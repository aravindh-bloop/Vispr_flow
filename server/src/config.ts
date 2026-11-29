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

function num(name: string, fallback: number, min: number, max: number): number {
  const v = Number(str(name));
  return Number.isFinite(v) && v >= min && v <= max ? v : fallback;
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
  wisprTimeoutMs: num('WISPR_TIMEOUT_MS', 12_000, 1000, 60_000),

  llmProvider: provider(),
  /** Per LLM call; on timeout the phonetic result is used unchanged. */
  llmTimeoutMs: num('LLM_TIMEOUT_MS', 8000, 1000, 60_000),
  geminiApiKey: str('GEMINI_API_KEY'),
  // generateContent REST, x-goog-api-key auth: https://ai.google.dev/gemini-api/docs/structured-output
  geminiApiUrl: str('GEMINI_API_URL') ?? 'https://generativelanguage.googleapis.com/v1beta',
  // Stable Flash model used in the official generateContent examples (gemini-2.0-flash is shut down).
  geminiModel: str('GEMINI_MODEL') ?? 'gemini-3.8-flash',
  openaiApiKey: str('OPENAI_API_KEY'),
  // Responses API with text.format json_schema (strict): https://platform.openai.com/docs/guides/structured-outputs
  openaiApiUrl: str('OPENAI_API_URL') ?? 'https://api.openai.com/v1',
  // Cheapest current general model on https://platform.openai.com/docs/models; lists structured_outputs support.
  openaiModel: str('OPENAI_MODEL') ?? 'gpt-6-luna',
  /** none | low | medium | high — "none" keeps decoding inside the timeout. */
  openaiReasoningEffort: str('OPENAI_REASONING_EFFORT') ?? 'none',

  sarvamApiKey: str('SARVAM_API_KEY'),
  // https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert (api-subscription-key auth)
  sarvamTtsUrl: str('SARVAM_TTS_URL') ?? 'https://api.sarvam.ai/text-to-speech',
  sarvamTtsModel: str('SARVAM_TTS_MODEL') ?? 'bulbul:v3',
  /** Optional; when unset the API's default voice for the model is used. */
  sarvamSpeaker: str('SARVAM_SPEAKER'),
  /** Slightly slow, like the browser voice (rate 0.9). API range 0.5–2.0. */
  sarvamPace: num('SARVAM_PACE', 0.9, 0.5, 2.0),
  sarvamTimeoutMs: num('SARVAM_TIMEOUT_MS', 8000, 1000, 60_000),
  // Emergency SMS via Twilio (optional): https://www.twilio.com/docs/messaging/api/message-resource
  // Basic auth with Account SID + Auth Token, or an API key + secret (then the SID is still the account in the path).
  twilioAccountSid: str('TWILIO_ACCOUNT_SID'),
  twilioAuthToken: str('TWILIO_AUTH_TOKEN'),
  twilioApiKey: str('TWILIO_API_KEY'),
  twilioApiSecret: str('TWILIO_API_SECRET'),
  /** Sender: a Twilio number in E.164, or a Messaging Service SID. */
  twilioFrom: str('TWILIO_FROM'),
  twilioMessagingServiceSid: str('TWILIO_MESSAGING_SERVICE_SID'),
  twilioApiUrl: str('TWILIO_API_URL') ?? 'https://api.twilio.com/2010-04-01',
  twilioTimeoutMs: num('TWILIO_TIMEOUT_MS', 10_000, 1000, 60_000),
  /** Used to turn local caregiver numbers (e.g. 98765 43210) into E.164 / WhatsApp format. */
  defaultCountryCode: (str('DEFAULT_COUNTRY_CODE') ?? '91').replace(/\D/g, '') || '91',

  /** Used for time-of-day context when the client doesn't send its local time. */
  timezone: validTimezone(str('APP_TIMEZONE')) ?? 'Asia/Kolkata',
} as const;

function llmReady(): boolean {
  if (config.llmProvider === 'gemini') return Boolean(config.geminiApiKey);
  if (config.llmProvider === 'openai') return Boolean(config.openaiApiKey);
  return false;
}

export function llmModel(): string | null {
  if (!llmReady()) return null;
  return config.llmProvider === 'gemini' ? config.geminiModel : config.openaiModel;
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
