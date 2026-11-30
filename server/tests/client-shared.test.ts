import { describe, expect, it } from 'vitest';
// Client modules that must stay in lock-step with the server (offline SOS) or be correct on their own.
import * as client from '../../client/src/alert';
import { FATIGUE, FatigueTracker } from '../../client/src/fatigue';
import * as server from '../src/emergency';

describe('offline alert text matches the server', () => {
  const loc = { lat: 9.925201, lng: 78.119775 };
  it.each(['98765 43210', '+44 20 7946 0958', '0091-98765-43210', '', 'abc'])('toE164(%s)', (n) => {
    expect(client.toE164(n, '91')).toBe(server.toE164(n, '91'));
  });
  it('a triage summary replaces the one-line message, identically', () => {
    const a = {
      speakerName: 'Murugan',
      phraseText: 'x',
      time: '20:42',
      location: loc,
      summary: 'Murugan reported head pain, 8 out of 10, at 8:42 pm. Murugan says it is an emergency.',
    };
    expect(client.alertMessage(a)).toBe(server.alertMessage(a));
    expect(server.alertMessage(a)).toBe(`🚨 Vispr Flow alert: ${a.summary} Location: ${server.mapsLink(loc)}`);
  });
  it('message, maps and WhatsApp links are identical', () => {
    const a = { speakerName: 'Murugan', phraseText: 'மூச்சு விட முடியல', meaningEn: "I can't breathe", location: loc, time: '13:05' };
    expect(client.alertMessage(a)).toBe(server.alertMessage(a));
    expect(client.mapsLink(loc)).toBe(server.mapsLink(loc));
    expect(client.whatsappLink('+919876543210', 'x y')).toBe(server.whatsappLink('+919876543210', 'x y'));
  });
});

describe('fatigue rule', () => {
  it('3 failures within 120 s start a 2-minute rest', () => {
    const f = new FatigueTracker();
    expect(f.fail(0)).toBe(false);
    expect(f.fail(30_000)).toBe(false);
    expect(f.fail(60_000)).toBe(true);
    expect(f.resting(60_000 + FATIGUE.REST_MS - 1)).toBe(true);
    expect(f.resting(60_000 + FATIGUE.REST_MS)).toBe(false);
  });
  it('failures spread over more than 120 s do not trigger it', () => {
    const f = new FatigueTracker();
    f.fail(0);
    f.fail(70_000);
    expect(f.fail(125_000)).toBe(false);
  });
  it('a success clears the count', () => {
    const f = new FatigueTracker();
    f.fail(0);
    f.fail(1000);
    f.success();
    expect(f.fail(2000)).toBe(false);
  });
});
