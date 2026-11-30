/**
 * Client copy of the alert text + links, used when the server can't be reached (offline SOS).
 * Kept identical to server/src/emergency.ts — a server test checks both produce the same output.
 */
export type Location = { lat: number; lng: number; accuracy?: number };

export function toE164(phone: string | null | undefined, countryCode: string): string | null {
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

export function mapsLink(loc: Location): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${loc.lat.toFixed(6)},${loc.lng.toFixed(6)}`)}`;
}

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

/** Best-effort location within `timeoutMs`; null if denied/unavailable. */
export function getLocation(timeoutMs = 5000): Promise<Location | null> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) return resolve(null);
    const timer = setTimeout(() => resolve(null), timeoutMs + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        clearTimeout(timer);
        resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}
