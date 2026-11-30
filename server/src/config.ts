/**
 * The single configuration module. Every environment variable the server reads is declared here and validated
 * with zod at startup. Nothing here may throw: every variable is optional, placeholders from .env.example count
 * as unset, and an invalid value is reported (configWarnings, logged at startup) and replaced by its default.
 * Each variable is documented in .env.example and in README → Configuration (tests/config-docs.test.ts checks).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const VERSION = '0.3.0';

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
  return (
    /^your[-_ ]/i.test(t) ||
    /^<.*>$/.test(t) ||
    /^(changeme|change[-_]me|placeholder|todo|replace[-_]?me|x{3,}|\.{3,}|null|undefined)$/i.test(t)
  );
}

/** Problems found while reading the environment ("PORT: expected a number → using 3000"). Logged at startup. */
export const configWarnings: string[] = [];

/** Raw value of a variable, or undefined when unset / a placeholder. */
function raw(name: string): string | undefined {
  const v = process.env[name]?.trim();
  return isPlaceholder(v) ? undefined : v;
}

/** Reads and validates one variable; an invalid value is reported and treated as unset. */
function read<T>(name: string, schema: z.ZodType<T>): T | undefined {
  const v = raw(name);
  if (v === undefined) return undefined;
  const r = schema.safeParse(v);
  if (r.success) return r.data;
  configWarnings.push(
    `${name}=${JSON.stringify(v.length > 40 ? `${v.slice(0, 40)}…` : v)} is invalid (${r.error.issues[0]?.message ?? 'invalid'}) → using the default`,
  );
  return undefined;
}

// ---- value types ----
const Str = z.string().min(1);
const Url = z.url({ protocol: /^https?$/, error: 'expected an http(s) URL' });
const int = (min: number, max: number) => z.coerce.number({ error: 'expected a number' }).int().min(min).max(max);
const dec = (min: number, max: number) => z.coerce.number({ error: 'expected a number' }).min(min).max(max);
const Bool = z
  .string()
  .regex(/^(1|0|true|false|on|off|yes|no)$/i, 'expected true/false')
  .transform((v) => /^(1|true|on|yes)$/i.test(v));
const Provider = z
  .string()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(['gemini', 'openai', 'none'], { error: 'expected gemini, openai or none' }));
const Timezone = Str.refine((tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'unknown IANA time zone');
const LogLevel = z.enum(['debug', 'info', 'warn', 'error'], { error: 'expected debug, info, warn or error' });

const here = path.dirname(fileURLToPath(import.meta.url));
const modelsDir = read('MODELS_DIR', Str) ?? '/models';

export const config = {
  // ---- Server ----
  port: read('PORT', int(1, 65_535)) ?? 3000,
  dataDir: read('DATA_DIR', Str) ?? '/data',
  /** Built client (Vite output) served by Express. */
  clientDist: read('CLIENT_DIST', Str) ?? path.resolve(here, '../../client/dist'),
  logLevel: read('LOG_LEVEL', LogLevel) ?? 'info',
  /** Used for time-of-day context when the client doesn't send its local time. */
  timezone: read('APP_TIMEZONE', Timezone) ?? 'Asia/Kolkata',

  // ---- Speech recognition ----
  modelsDir,
  whisperModel: read('WHISPER_MODEL', Str) ?? 'Xenova/whisper-small',
  wisprApiKey: read('WISPR_API_KEY', Str),
  // REST endpoint per https://api-docs.wisprflow.ai/rest_api_transcribe (Bearer auth).
  wisprApiUrl: read('WISPR_API_URL', Url) ?? 'https://platform-api.wisprflow.ai/api/v1/dash/api',
  wisprTimeoutMs: read('WISPR_TIMEOUT_MS', int(1000, 60_000)) ?? 12_000,

  // ---- AI decoder ----
  llmProvider: (read('LLM_PROVIDER', Provider) ?? 'none') as LlmProvider,
  /** Per LLM call; on timeout the phonetic result is used unchanged. */
  llmTimeoutMs: read('LLM_TIMEOUT_MS', int(1000, 60_000)) ?? 8000,
  geminiApiKey: read('GEMINI_API_KEY', Str),
  // generateContent REST, x-goog-api-key auth: https://ai.google.dev/gemini-api/docs/structured-output
  geminiApiUrl: read('GEMINI_API_URL', Url) ?? 'https://generativelanguage.googleapis.com/v1beta',
  geminiModel: read('GEMINI_MODEL', Str) ?? 'gemini-3.8-flash',
  openaiApiKey: read('OPENAI_API_KEY', Str),
  // Responses API with text.format json_schema (strict): https://platform.openai.com/docs/guides/structured-outputs
  openaiApiUrl: read('OPENAI_API_URL', Url) ?? 'https://api.openai.com/v1',
  openaiModel: read('OPENAI_MODEL', Str) ?? 'gpt-6-luna',
  /** none | low | medium | high — "none" keeps decoding inside the timeout. */
  openaiReasoningEffort: read('OPENAI_REASONING_EFFORT', z.enum(['none', 'low', 'medium', 'high'])) ?? 'none',

  // ---- Voice ----
  // Offline neural voices (Piper), installed in the Docker image. https://github.com/OHF-Voice/piper1-gpl
  piperPython: read('PIPER_PYTHON', Str) ?? '/opt/piper/bin/python',
  piperWorker: read('PIPER_WORKER', Str) ?? 'server/piper/worker.py',
  piperVoicesDir: read('PIPER_VOICES_DIR', Str) ?? `${modelsDir}/piper`,
  piperVoices: {
    ta: read('PIPER_VOICE_TA', Str) ?? 'ta_IN-google-medium',
    hi: read('PIPER_VOICE_HI', Str) ?? 'hi_IN-pratham-medium',
    en: read('PIPER_VOICE_EN', Str) ?? 'en_GB-alba-medium',
  } as Record<string, string>,
  /** Speaker id for multi-speaker voices (the Tamil voice has 40). */
  piperSpeakerTa: read('PIPER_SPEAKER_TA', int(0, 1000)) ?? 0,
  piperTimeoutMs: read('PIPER_TIMEOUT_MS', int(1000, 60_000)) ?? 15_000,
  sarvamApiKey: read('SARVAM_API_KEY', Str),
  // https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert (api-subscription-key auth)
  sarvamTtsUrl: read('SARVAM_TTS_URL', Url) ?? 'https://api.sarvam.ai/text-to-speech',
  sarvamTtsModel: read('SARVAM_TTS_MODEL', Str) ?? 'bulbul:v3',
  /** Optional; when unset the API's default voice for the model is used. */
  sarvamSpeaker: read('SARVAM_SPEAKER', Str),
  /** Slightly slow, like the browser voice (rate 0.9). API range 0.5–2.0. */
  sarvamPace: read('SARVAM_PACE', dec(0.5, 2)) ?? 0.9,
  sarvamTimeoutMs: read('SARVAM_TIMEOUT_MS', int(1000, 60_000)) ?? 8000,

  // ---- Emergency SMS (Twilio): https://www.twilio.com/docs/messaging/api/message-resource ----
  // Basic auth with Account SID + Auth Token, or an API key + secret (then the SID is still the account in the path).
  twilioAccountSid: read('TWILIO_ACCOUNT_SID', Str),
  twilioAuthToken: read('TWILIO_AUTH_TOKEN', Str),
  twilioApiKey: read('TWILIO_API_KEY', Str),
  twilioApiSecret: read('TWILIO_API_SECRET', Str),
  /** Sender: a Twilio number in E.164, or a Messaging Service SID. */
  twilioFrom: read('TWILIO_FROM', Str),
  twilioMessagingServiceSid: read('TWILIO_MESSAGING_SERVICE_SID', Str),
  twilioApiUrl: read('TWILIO_API_URL', Url) ?? 'https://api.twilio.com/2010-04-01',
  twilioTimeoutMs: read('TWILIO_TIMEOUT_MS', int(1000, 60_000)) ?? 10_000,
  /** Used to turn local caregiver numbers (e.g. 98765 43210) into E.164 / WhatsApp format. */
  defaultCountryCode:
    read(
      'DEFAULT_COUNTRY_CODE',
      z
        .string()
        .regex(/^\+?\d{1,4}$/, 'expected digits, e.g. 91')
        .transform((v) => v.replace(/\D/g, '')),
    ) ?? '91',

  /**
   * At startup, check each cloud key with one cheap authenticated request (3 s each, 5 s in total) and use the
   * local engine for any stage whose key is rejected or unreachable. ENGINE_PING=0 skips the check.
   */
  enginePing: read('ENGINE_PING', Bool) ?? true,

  // ---- Security ----
  /**
   * Optional. When set, destructive endpoints (delete a speaker, restore a backup) require the header
   * `X-Admin-Token: <value>`. When unset they accept only same-origin requests from the app, or localhost.
   */
  adminToken: read('ADMIN_TOKEN', z.string().min(12, 'use at least 12 characters')),
  /** Express "trust proxy": set when behind a reverse proxy (e.g. 1, loopback) so rate limits see client IPs. */
  trustProxy: read('TRUST_PROXY', Str),
  /** Requests per minute per IP. Normal use is far below these. */
  rateLimits: {
    speech: read('RATE_LIMIT_SPEECH_PER_MIN', int(1, 1_000_000)) ?? 60,
    alert: read('RATE_LIMIT_ALERT_PER_MIN', int(1, 1_000_000)) ?? 5,
    setup: read('RATE_LIMIT_SETUP_PER_MIN', int(1, 1_000_000)) ?? 20,
  },
  /** Largest accepted audio upload (16 kHz mono PCM16: 5 MB ≈ 2.7 minutes). */
  maxAudioBytes: (read('MAX_AUDIO_MB', int(1, 25)) ?? 5) * 1024 * 1024,
  /** Largest JSON body; backups (restore) get BACKUP_MAX_MB. */
  maxJsonBytes: (read('MAX_JSON_KB', int(10, 10_000)) ?? 100) * 1024,
  maxBackupBytes: (read('BACKUP_MAX_MB', int(1, 100)) ?? 5) * 1024 * 1024,

  // ---- Observability ----
  /** Optional Sentry DSN: errors are reported only when set. */
  sentryDsn: read('SENTRY_DSN', Url),
  sentryEnvironment: read('SENTRY_ENVIRONMENT', Str) ?? 'production',
  /** Entries in the in-memory TTS cache (repeated phrases are served without re-synthesis). 0 disables it. */
  ttsCacheEntries: read('TTS_CACHE_ENTRIES', int(0, 10_000)) ?? 200,
};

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
    return (
      fs.existsSync(config.piperPython) &&
      fs.existsSync(config.piperWorker) &&
      Object.values(config.piperVoices).some((v) => fs.existsSync(path.join(config.piperVoicesDir, `${v}.onnx`)))
    );
  } catch {
    return false;
  }
}

/**
 * The engine switch the routes read. Set from keys here; the startup resolver (engines/resolver.ts) then
 * confirms each key and may switch a stage back to its local engine.
 */
export const engines: { stt: SttEngine; decoder: DecoderEngine; tts: TtsEngine } = {
  stt: config.wisprApiKey ? 'wispr' : 'local',
  decoder: llmReady() ? 'hybrid' : 'phonetic',
  tts: config.sarvamApiKey ? 'sarvam' : piperAvailable() ? 'piper' : 'browser',
};

/** Non-secret summary for the startup log: values that matter, and only "set"/"unset" for secrets. */
export function configSummary(): Record<string, unknown> {
  const set = (v: unknown) => (v ? 'set' : 'unset');
  return {
    port: config.port,
    dataDir: config.dataDir,
    modelsDir: config.modelsDir,
    whisperModel: config.whisperModel,
    llmProvider: config.llmProvider,
    timezone: config.timezone,
    logLevel: config.logLevel,
    rateLimitsPerMin: config.rateLimits,
    maxAudioMb: config.maxAudioBytes / 1048576,
    keys: {
      WISPR_API_KEY: set(config.wisprApiKey),
      GEMINI_API_KEY: set(config.geminiApiKey),
      OPENAI_API_KEY: set(config.openaiApiKey),
      SARVAM_API_KEY: set(config.sarvamApiKey),
      TWILIO: set(config.twilioAccountSid),
      ADMIN_TOKEN: set(config.adminToken),
      SENTRY_DSN: set(config.sentryDsn),
    },
  };
}
