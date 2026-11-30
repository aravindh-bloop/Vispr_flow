import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
  process.env.TWILIO_ACCOUNT_SID = 'AC123';
  process.env.TWILIO_AUTH_TOKEN = 'tok';
  process.env.TWILIO_FROM = '+15550001111';
});
afterEach(() => vi.unstubAllGlobals());
const load = () => import('../src/emergency');

describe('phone numbers', () => {
  it('normalises caregiver numbers to E.164 (default country 91)', async () => {
    const { toE164 } = await load();
    expect(toE164('98765 43210')).toBe('+919876543210');
    expect(toE164('098765-43210')).toBe('+919876543210');
    expect(toE164('+91 98765 43210')).toBe('+919876543210');
    expect(toE164('919876543210')).toBe('+919876543210');
    expect(toE164('0044 20 7946 0958')).toBe('+442079460958');
    expect(toE164('')).toBeNull();
    expect(toE164('12')).toBeNull();
  });
});

describe('links and message', () => {
  it('Google Maps search URL with encoded lat,lng', async () => {
    const { mapsLink } = await load();
    expect(mapsLink({ lat: 9.925201, lng: 78.119775 })).toBe('https://www.google.com/maps/search/?api=1&query=9.925201%2C78.119775');
  });
  it('WhatsApp click-to-chat, with and without a number', async () => {
    const { whatsappLink } = await load();
    expect(whatsappLink('+919876543210', 'Help me')).toBe('https://wa.me/919876543210?text=Help%20me');
    expect(whatsappLink(null, 'Help me')).toBe('https://wa.me/?text=Help%20me');
  });
  it('alert message names the speaker, what they said, time and location', async () => {
    const { alertMessage } = await load();
    const m = alertMessage({
      speakerName: 'Murugan',
      phraseText: 'மூச்சு விட முடியல',
      meaningEn: "I can't breathe",
      location: { lat: 9.9, lng: 78.1 },
      time: '13:05',
    });
    expect(m).toContain('Murugan');
    expect(m).toContain('மூச்சு விட முடியல');
    expect(m).toContain("I can't breathe");
    expect(m).toContain('13:05');
    expect(m).toContain('https://www.google.com/maps/search/?api=1&query=9.900000%2C78.100000');
    expect(alertMessage({ speakerName: 'M', phraseText: 'Help', time: '01:00' })).toContain('Location not available');
  });
});

describe('Twilio contract', () => {
  it('builds the documented form-encoded request with Basic auth', async () => {
    const { twilioRequest, twilioConfigured } = await load();
    expect(twilioConfigured()).toBe(true);
    const { url, init } = twilioRequest('+919876543210', 'Help');
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    const h = init.headers as Record<string, string>;
    expect(h['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(h.Authorization).toBe(`Basic ${Buffer.from('AC123:tok').toString('base64')}`);
    expect(Object.fromEntries(new URLSearchParams(init.body as string))).toEqual({
      To: '+919876543210',
      Body: 'Help',
      From: '+15550001111',
    });
  });
  it('sendSms returns the sid on success and an error (never throws) on failure', async () => {
    const { sendSms } = await load();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ sid: 'SM1', status: 'queued' }), { status: 201 })),
    );
    expect(await sendSms('+919876543210', 'Help')).toEqual({ ok: true, sid: 'SM1' });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(JSON.stringify({ code: 21211, message: "The 'To' number is not a valid phone number." }), { status: 400 }),
      ),
    );
    expect(await sendSms('+91', 'Help')).toEqual({ ok: false, error: "The 'To' number is not a valid phone number." });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    expect((await sendSms('+919876543210', 'Help')).ok).toBe(false);
  });
});
