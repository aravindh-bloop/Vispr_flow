/**
 * Reads optional environment and decides which engine runs each step.
 * Nothing here may throw: every key is optional and the local engine is always the fallback.
 */
import fs from 'node:fs';
import path from 'node:path';

export const VERSION = '0.2.0';

export type LlmProvider = 'gemini' | 'openai' | 'none';
export type SttEngine = 'local' | 'wispr';
export type DecoderEngine = 'phonetic' | 'hybrid';
export type TtsEngine = 'browser' | 'piper' | 'sarvam';

/**
 * True for values that mean "not set": empty, or a placeholder copied from .env.example
 * ("your_wispr_flow_api_key", "your-key-here", "changeme", "<key>", "...", "xxx").
 */
export function isPlaceholder(v: string | undefined | null): boolean {
  const t = (v ?? '').trim();
  if (!t) return true;
  return /^your[-_ ]/i.test(t) || /^<.*>$/.test(t) || /^(changeme|change[-_]me|placeholder|todo|replace[-_]?me|x{3,}|\.{3,}|null|undefined)$/i.test(t);
}

function str(name: string): string | undefined {
  const v = process.env[name]?.trim();
  // Placeholders count as "not set", so copying .env.example never switches on a cloud engine.
  return isPlaceholder(v) ? undefined : v;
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
  whisperModel: str('WHISPER_MODEL') ?? 'Xenova/whisper-small',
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

  // Offline neural voices (Piper), installed in the Docker image. https://github.com/OHF-Voice/piper1-gpl
  piperPython: str('PIPER_PYTHON') ?? '/opt/piper/bin/python',
  piperWorker: str('PIPER_WORKER') ?? 'server/piper/worker.py',
  piperVoicesDir: str('PIPER_VOICES_DIR') ?? `${str('MODELS_DIR') ?? '/models'}/piper`,
  piperVoices: {
    ta: str('PIPER_VOICE_TA') ?? 'ta_IN-google-medium',
    hi: str('PIPER_VOICE_HI') ?? 'hi_IN-pratham-medium',
    en: str('PIPER_VOICE_EN') ?? 'en_GB-alba-medium',
  } as Record<string, string>,
  /** Speaker id for multi-speaker voices (the Tamil voice has 40). */
  piperSpeakerTa: num('PIPER_SPEAKER_TA', 0, 0, 1000),
  piperTimeoutMs: num('PIPER_TIMEOUT_MS', 15_000, 1000, 60_000),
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

  /**
   * At startup, check each cloud key with one cheap authenticated request (3 s each, 5 s in total) and use the
   * local engine for any stage whose key is rejected or unreachable. ENGINE_PING=0 skips the check.
   */
  enginePing: !/^(0|false|off|no)$/i.test(str('ENGINE_PING') ?? ''),

  // ---- Security ----
  /**
   * Optional. When set, destructive endpoints (delete a speaker, restore a backup) require the header
   * `X-Admin-Token: <value>`. When unset they accept only same-origin requests from the app, or localhost.
   */
  adminToken: str('ADMIN_TOKEN'),
  /** Express "trust proxy": set when behind a reverse proxy (e.g. 1, loopback) so rate limits see client IPs. */
  trustProxy: str('TRUST_PROXY'),
  /** Requests per minute per IP. Normal use is far below these. */
  rateLimits: {
    speech: num('RATE_LIMIT_SPEECH_PER_MIN', 60, 1, 10_000),
    alert: num('RATE_LIMIT_ALERT_PER_MIN', 5, 1, 1000),
    setup: num('RATE_LIMIT_SETUP_PER_MIN', 20, 1, 1000),
  },
  /** Largest accepted audio upload (16 kHz mono PCM16: 5 MB ≈ 2.7 minutes). */
  maxAudioBytes: num('MAX_AUDIO_MB', 5, 1, 25) * 1024 * 1024,
  /** Largest JSON body; backups (restore) get BACKUP_MAX_MB. */
  maxJsonBytes: num('MAX_JSON_KB', 100, 10, 10_000) * 1024,
  maxBackupBytes: num('BACKUP_MAX_MB', 5, 1, 100) * 1024 * 1024,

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

/** Piper is usable when its Python runtime and at least one voice are present (installed in the Docker image). */
export function piperAvailable(): boolean {
  try {
    return fs.existsSync(config.piperPython) && fs.existsSync(config.piperWorker) &&
      Object.values(config.piperVoices).some((v) => fs.existsSync(path.join(config.piperVoicesDir, `${v}.onnx`)));
  } catch {
    return false;
  }
}

export const engines: { stt: SttEngine; decoder: DecoderEngine; tts: TtsEngine } = {
  stt: config.wisprApiKey ? 'wispr' : 'local',
  decoder: llmReady() ? 'hybrid' : 'phonetic',
  tts: config.sarvamApiKey ? 'sarvam' : piperAvailable() ? 'piper' : 'browser',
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
  if (engines.tts === 'piper') w.push('SARVAM_API_KEY not set: using local Piper voices');
  if (engines.tts === 'browser') w.push('SARVAM_API_KEY not set and Piper not installed: using browser speechSynthesis');
  return w;
}
