import { Router } from 'express';
import { z } from 'zod';
import { limits } from '../http/security.js';
import { body, Id, IdParam, OptHHMM, OptId, params, text } from '../http/validate.js';
import { db } from '../db.js';
import { alertMessage, sendSms, smsEnabled, toE164, whatsappLink, type Location } from '../emergency.js';
import { withFallback } from '../engines/fallback.js';
import type { AlertResult } from '../engines/types.js';
import { log } from '../log.js';
import { repo, localMinutes } from '../services.js';

type ProfileRow = { id: number; name: string; caregiver_name: string | null; caregiver_phone: string | null; family_json: string };

const LocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative().optional(),
});

const AlertBody = z.object({
  profileId: OptId,
  phraseText: text(300).optional(),
  meaningEn: text(300).nullish(),
  /** Triage paragraph for the caregiver. */
  summary: text(1200).nullish(),
  location: LocationSchema.nullish(),
  cancelled: z.boolean().optional(),
  /** ISO time from an offline-queued alert. */
  at: z.string().max(40).optional(),
  localTime: OptHHMM,
});

const TileBody = z.object({ profileId: Id, phraseId: Id, at: z.string().max(40).optional() });

function caregiverOf(p: ProfileRow): string {
  if (p.caregiver_name) return p.caregiver_name;
  try {
    const fam = JSON.parse(p.family_json) as { name?: string }[];
    if (fam[0]?.name) return fam[0].name;
  } catch {
    // fall through
  }
  return 'your caregiver';
}

/** ISO timestamp from an offline-queued client, accepted if it is in the last 7 days. */
function clientTimestamp(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t > Date.now() + 60_000 || t < Date.now() - 7 * 864e5) return null;
  return new Date(t).toISOString().replace('T', ' ').slice(0, 19);
}

export const alertRouter = Router();

/**
 * POST /api/alert { profileId, phraseText, meaningEn?, summary? (triage paragraph), location?, cancelled?, at? }
 * cancelled=true logs a false alarm (cancelled during the countdown). Otherwise delivers:
 * SMS via Twilio when configured with a caregiver phone, else "simulated" + WhatsApp link.
 */
type Delivery = { status: 'sent' | 'cancelled' | 'simulated'; channel: 'sms' | 'whatsapp-link' | null; error: string | null };

/** Sends the alert: SMS when enabled (WhatsApp link if sending fails), otherwise the WhatsApp link. */
async function deliver(cancelled: boolean, phone: string | null, message: string): Promise<Delivery> {
  if (cancelled) return { status: 'cancelled', channel: null, error: null };
  if (!phone || !smsEnabled())
    return { status: 'simulated', channel: 'whatsapp-link', error: phone ? 'sms not configured' : 'no caregiver phone' };
  // Logged, counted and shown in the banner when SMS fails.
  const r = await withFallback<AlertResult>(
    'alerts',
    {
      name: 'sms',
      run: async () => {
        const sent = await sendSms(phone, message);
        if (!sent.ok) throw Object.assign(new Error(`SMS failed: ${sent.error}`), { code: 'upstream' });
        return sent;
      },
    },
    { name: 'whatsapp-link', run: async () => ({ ok: false, error: 'sms failed' }) },
  );
  if (r.value.ok) return { status: 'sent', channel: 'sms', error: null };
  return { status: 'simulated', channel: 'whatsapp-link', error: r.reason ?? r.value.error };
}

function saveAlert(
  p: ProfileRow,
  phraseText: string,
  location: Location | null,
  message: string,
  d: Delivery,
  at: string | undefined,
): number {
  return Number(
    db
      .prepare(
        `INSERT INTO alerts (profile_id, phrase_text, status, lat, lng, accuracy_m, message, channel, error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`,
      )
      .run(
        p.id,
        phraseText,
        d.status,
        location?.lat ?? null,
        location?.lng ?? null,
        location?.accuracy ?? null,
        message,
        d.channel,
        d.error,
        clientTimestamp(at),
      ).lastInsertRowid,
  );
}

function clock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

alertRouter.post('/alert', limits.alert, async (req, res) => {
  const b = body(AlertBody, req, res);
  if (!b) return;
  const profileId = b.profileId ?? repo.defaultProfileId();
  const p = profileId
    ? (db.prepare('SELECT id, name, caregiver_name, caregiver_phone, family_json FROM profiles WHERE id = ?').get(profileId) as
        ProfileRow | undefined)
    : undefined;
  if (!p) return res.status(404).json({ ok: false, error: 'no_profile' });
  const phraseText = b.phraseText || 'Emergency';
  const location: Location | null = b.location ?? null;
  const message = alertMessage({
    speakerName: p.name,
    phraseText,
    meaningEn: b.meaningEn ?? null,
    location,
    time: clock(localMinutes(b.localTime)),
    summary: b.summary || null,
  });
  const phone = toE164(p.caregiver_phone);
  const d = await deliver(b.cancelled === true, phone, message);
  const id = saveAlert(p, phraseText, location, message, d, b.at);
  log.info('alert', { id, profileId: p.id, status: d.status, channel: d.channel, hasLocation: Boolean(location), reason: d.error });
  res.json({
    ok: true,
    id,
    status: d.status,
    channel: d.channel,
    caregiverName: caregiverOf(p),
    caregiverPhone: phone,
    message,
    whatsappUrl: whatsappLink(phone, message),
    smsError: d.status === 'simulated' ? d.error : null,
  });
});

/** POST /api/alert/:id/cancel — false alarm. */
alertRouter.post('/alert/:id/cancel', (req, res) => {
  const pr = params(IdParam, req, res);
  if (!pr) return;
  const { id } = pr;
  const r = db.prepare("UPDATE alerts SET status = 'cancelled', resolved_at = datetime('now') WHERE id = ?").run(id);
  if (!r.changes) return res.status(404).json({ ok: false, error: 'no_alert' });
  log.info('alert_cancelled', { id });
  res.json({ ok: true, id, status: 'cancelled' });
});

/** POST /api/tile { profileId, phraseId, at? } — a tile tap: logged as a picked utterance, use_count++. */
alertRouter.post('/tile', (req, res) => {
  const b = body(TileBody, req, res);
  if (!b) return;
  const { profileId, phraseId } = b;
  const phrase = repo.listPhrases(profileId).find((x) => x.id === phraseId);
  if (!phrase) return res.status(400).json({ ok: false, error: 'unknown_phrase' });
  const createdAt = clientTimestamp(b.at);
  const id = Number(
    db
      .prepare(
        `INSERT INTO utterances (profile_id, heard_text, engine_stt, engine_decoder, top_phrase_id, confidence, outcome, created_at)
         VALUES (?, '', 'tile', 'tile', ?, 1, 'picked', COALESCE(?, datetime('now')))`,
      )
      .run(profileId, phraseId, createdAt).lastInsertRowid,
  );
  repo.bumpUseCount(phraseId);
  res.json({ ok: true, utteranceId: id });
});
