/**
 * Emergency alerts. With Twilio configured and a caregiver phone → SMS. Otherwise the alert is recorded as
 * "simulated" and the client offers a WhatsApp click-to-chat link (works with no keys; opens when online).
 */
import { engineStatus } from './engines/status.js';
import { config } from './config.js';
import { log } from './log.js';

export type Location = { lat: number; lng: number; accuracy?: number };

/** Caregiver numbers as typed ("98765 43210", "+91-98765-43210", "098765…") → E.164, or null. */
export function toE164(phone: string | null | undefined, countryCode = config.defaultCountryCode): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  let e164: string;
  if (trimmed.startsWith('+')) e164 = `+${digits}`;
  else if (digits.startsWith('00')) e164 = `+${digits.slice(2)}`;
  else if (digits.startsWith(countryCode) && digits.length > 10) e164 = `+${digits}`;
  else e164 = `+${countryCode}${digits.replace(/^0+/, '')}`;
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

/** https://developers.google.com/maps/documentation/urls/get-started — Search action with lat,lng. */
export function mapsLink(loc: Location): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${loc.lat.toFixed(6)},${loc.lng.toFixed(6)}`)}`;
}

/** https://faq.whatsapp.com/5913398998672934 — wa.me/<digits>?text=…, or wa.me/?text=… to choose a contact. */
export function whatsappLink(phoneE164: string | null, text: string): string {
  const number = phoneE164 ? phoneE164.replace(/\D/g, '') : '';
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

export function alertMessage(a: {
  speakerName: string;
  phraseText: string;
  meaningEn?: string | null;
  location?: Location | null;
  time: string;
  /** Triage paragraph(s) the speaker confirmed; replaces the one-line "They said …". */
  summary?: string | null;
}): string {
  const where = a.location ? ` Location: ${mapsLink(a.location)}` : ' Location not available.';
  if (a.summary?.trim()) return `🚨 Vispr Flow alert: ${a.summary.trim()}${where}`;
  const said = a.meaningEn && a.meaningEn !== a.phraseText ? `“${a.phraseText}” (${a.meaningEn})` : `“${a.phraseText}”`;
  return `🚨 Vispr Flow alert: ${a.speakerName} needs help. They said ${said} at ${a.time}.${where}`;
}

export function twilioConfigured(): boolean {
  const auth =
    (config.twilioAccountSid && config.twilioAuthToken) || (config.twilioAccountSid && config.twilioApiKey && config.twilioApiSecret);
  return Boolean(auth && (config.twilioFrom || config.twilioMessagingServiceSid));
}

export function twilioRequest(to: string, body: string): { url: string; init: RequestInit } {
  const sid = config.twilioAccountSid ?? '';
  const user = config.twilioApiKey ?? sid;
  const pass = config.twilioApiSecret ?? config.twilioAuthToken ?? '';
  const form = new URLSearchParams({ To: to, Body: body });
  if (config.twilioMessagingServiceSid) form.set('MessagingServiceSid', config.twilioMessagingServiceSid);
  else form.set('From', config.twilioFrom ?? '');
  return {
    url: `${config.twilioApiUrl.replace(/\/$/, '')}/Accounts/${encodeURIComponent(sid)}/Messages.json`,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString('base64')}`,
      },
      body: form.toString(),
    },
  };
}

/** True when the resolver enabled SMS (credentials present and not rejected at startup). */
export function smsEnabled(): boolean {
  return engineStatus().stages.alerts.engine === 'sms';
}

/** Sends the SMS. Never throws. */
export async function sendSms(to: string, body: string): Promise<{ ok: true; sid: string } | { ok: false; error: string }> {
  if (!twilioConfigured()) return { ok: false, error: 'twilio not configured' };
  const started = Date.now();
  try {
    const { url, init } = twilioRequest(to, body);
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(config.twilioTimeoutMs) });
    const json = (await res.json().catch(() => ({}))) as { sid?: string; status?: string; message?: string; error_message?: string };
    if (!res.ok || !json.sid) {
      const error = json.message ?? json.error_message ?? `HTTP ${res.status}`;
      log.warn('sms_failed', { ms: Date.now() - started, status: res.status, reason: error });
      return { ok: false, error };
    }
    log.info('sms_sent', { ms: Date.now() - started, sid: json.sid, status: json.status });
    return { ok: true, sid: json.sid };
  } catch (err) {
    log.warn('sms_failed', { ms: Date.now() - started, reason: String(err) });
    return { ok: false, error: String(err) };
  }
}
