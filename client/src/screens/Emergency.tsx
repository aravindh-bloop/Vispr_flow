/**
 * Emergency: 5 s countdown with a giant CANCEL, then alert the caregiver.
 * SMS when the server has Twilio + a caregiver phone; otherwise a WhatsApp click-to-chat link (no keys needed).
 * Offline: the alert is queued in IndexedDB and the WhatsApp link is built on the device.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Lang, Phrase, UnderstandResponse } from '../api';
import { speak, stopSpeaking } from '../audio/tts';
import { alertMessage, getLocation, toE164, whatsappLink, type Location } from '../alert';
import { Bilingual } from '../components/Bilingual';
import { BigButton } from '../components/BigButton';
import { phraseText } from '../components/CandidateCard';
import { buzz } from '../haptics';
import { say } from '../i18n';
import { sendOrQueue } from '../offline';
import { useApp } from '../state';

/** Overview §7: emergency cancel window. */
export const CANCEL_WINDOW_S = 5;
const LOCATION_TIMEOUT_MS = 5000;

type AlertResponse = {
  ok: boolean;
  id: number;
  status: 'sent' | 'simulated' | 'cancelled';
  whatsappUrl: string;
  caregiverName: string;
  message: string;
};
/** From the triage check: the paragraph the speaker confirmed (their language + English). */
type Summary = { text: string; english: string; lang: Lang };
type Phase =
  | { k: 'countdown'; n: number }
  | { k: 'sending' }
  | { k: 'sent' }
  | { k: 'simulated'; whatsappUrl: string }
  | { k: 'queued'; whatsappUrl: string }
  | { k: 'cancelled' };

function localTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

type What = { text: string; meaningEn: string; icon: string | null };

/** What the caregiver receives: the summary in the speaker's language, plus English if different. */
function caregiverSummary(summary: Summary | null): string | null {
  if (!summary) return null;
  return summary.english && summary.english !== summary.text ? `${summary.text}\n\n${summary.english}` : summary.text;
}

/** What they said: the triage summary, the decoded emergency phrase, or (SOS tile) their "I need help" phrase. */
function whatTheySaid(
  summary: Summary | null,
  icon: string | undefined,
  res: UnderstandResponse | undefined,
  phrases: Phrase[],
  lang: Lang,
): What {
  if (summary) return { text: summary.text, meaningEn: summary.english, icon: icon ?? '🆘' };
  const c = res?.candidates[0];
  if (c) return { text: phraseText(c, lang), meaningEn: c.meaningEn, icon: c.icon };
  const help = phrases.find((p) => p.meaningEn === 'I need help');
  return help
    ? { text: phraseText(help, lang), meaningEn: help.meaningEn, icon: help.icon }
    : { text: 'SOS', meaningEn: 'SOS', icon: '🆘' };
}

function WhatTheySaid({ what, large }: { what: What; large: boolean }) {
  return (
    <>
      <div className="text-[72px]" aria-hidden>
        {what.icon ?? '🆘'}
      </div>
      <p className={`w-full font-extrabold leading-tight ${large ? 'text-[40px]' : 'text-[28px]'}`}>{what.text}</p>
      {what.text !== what.meaningEn && <p className={large ? 'text-[28px] opacity-90' : 'text-[20px] opacity-90'}>{what.meaningEn}</p>}
    </>
  );
}

function PhaseHeadline({ phase, uiLang, caregiver }: { phase: Phase; uiLang: Lang; caregiver: string }) {
  return (
    <div className="mt-2 w-full text-[40px] font-extrabold leading-tight sm:text-[48px]" aria-live="assertive">
      {phase.k === 'countdown' && <Bilingual k="sendingHelp" lang={uiLang} vars={{ name: caregiver, n: phase.n }} />}
      {phase.k === 'sending' && <span>…</span>}
      {phase.k === 'sent' && <Bilingual k="helpOnWay" lang={uiLang} vars={{ name: caregiver }} />}
      {phase.k === 'cancelled' && <Bilingual k="cancelled" lang={uiLang} />}
    </div>
  );
}

function CaregiverMessage({ message, uiLang, caregiver }: { message: string; uiLang: Lang; caregiver: string }) {
  return (
    <div className="w-full max-w-xl text-left" aria-label="Message to the caregiver">
      <p className="mb-1 text-[20px] font-bold opacity-90">
        📱 <Bilingual k="caregiverReceives" lang={uiLang} vars={{ name: caregiver }} />
      </p>
      <p className="whitespace-pre-line rounded-2xl rounded-tl-none bg-white p-4 text-[18px] leading-snug text-on-bright shadow-lg [overflow-wrap:anywhere]">
        {message}
      </p>
    </div>
  );
}

function WhatsAppFallback({ queued, url, uiLang, caregiver }: { queued: boolean; url: string; uiLang: Lang; caregiver: string }) {
  return (
    <div className="flex w-full max-w-xl flex-col gap-4">
      <p className="text-[28px] font-bold">
        <Bilingual k={queued ? 'offlineQueued' : 'smsNotSetUp'} lang={uiLang} />
      </p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => buzz()}
        className="flex min-h-28 items-center justify-center rounded-3xl bg-[#25D366] px-6 py-4 text-[34px] font-extrabold text-on-bright"
      >
        <Bilingual k="sendOnWhatsapp" lang={uiLang} vars={{ name: caregiver }} />
      </a>
    </div>
  );
}

/** The giant CANCEL during the countdown; afterwards "I'm okay". */
function EmergencyActions({ phase, uiLang, onCancel, onOkay }: { phase: Phase; uiLang: Lang; onCancel: () => void; onOkay: () => void }) {
  if (phase.k === 'countdown') {
    return (
      <button
        type="button"
        onClick={() => {
          buzz();
          onCancel();
        }}
        className="min-h-[45vh] w-full border-t-8 border-sos bg-white text-[64px] font-extrabold text-sos active:bg-paper"
      >
        <Bilingual k="cancel" lang={uiLang} />
      </button>
    );
  }
  if (phase.k === 'cancelled' || phase.k === 'sending') return null;
  return (
    <div className="px-6 pb-8">
      <BigButton variant="light" className="w-full" onClick={onOkay}>
        <Bilingual k="imOkay" lang={uiLang} />
      </BigButton>
    </div>
  );
}

export default function Emergency() {
  const { navState, replyLang, uiLang, go, profile, phrases, health } = useApp();
  const res = (navState as { res?: UnderstandResponse } | null)?.res;
  const summary = (navState as { summary?: Summary } | null)?.summary ?? null;
  const summaryIcon = (navState as { icon?: string } | null)?.icon;
  const alertSummary = caregiverSummary(summary);
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ k: 'countdown', n: CANCEL_WINDOW_S });
  const location = useRef<Promise<Location | null> | null>(null);
  const done = useRef(false);

  const caregiver = profile?.caregiverName || profile?.family[0]?.name || 'your caregiver';
  const what = useMemo(() => whatTheySaid(summary, summaryIcon, res, phrases, replyLang), [summary, summaryIcon, res, phrases, replyLang]);

  const alertBody = (loc: Location | null) => ({
    profileId: profile?.id,
    phraseText: what.text,
    meaningEn: what.meaningEn,
    summary: alertSummary,
    location: loc,
    localTime: localTime(),
  });

  useEffect(() => {
    location.current = getLocation(LOCATION_TIMEOUT_MS);
    // From triage: read the whole summary aloud first, so everyone in the room hears it in one go.
    if (summary) void speak(summary.text, summary.lang).then(() => speak(say('alertSpoken', uiLang, { name: caregiver }), uiLang));
    else void speak(say('alertSpoken', uiLang, { name: caregiver }), uiLang);
    buzz(400);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per emergency
  }, []);

  // Countdown → send.
  useEffect(() => {
    if (phase.k !== 'countdown') return;
    if (phase.n > 0) {
      const id = setTimeout(() => {
        buzz(60);
        setPhase({ k: 'countdown', n: phase.n - 1 });
      }, 1000);
      return () => clearTimeout(id);
    }
    if (done.current) return;
    done.current = true;
    setPhase({ k: 'sending' });
    void (async () => {
      const loc = await location.current;
      const body = alertBody(loc);
      const r = await sendOrQueue<AlertResponse>('/api/alert', body);
      if (r.sent && r.data.ok) {
        setSentMessage(r.data.message ?? null);
        setPhase(r.data.status === 'sent' ? { k: 'sent' } : { k: 'simulated', whatsappUrl: r.data.whatsappUrl });
      } else {
        const phone = toE164(profile?.caregiverPhone, health?.defaultCountryCode ?? '91');
        const text = alertMessage({
          speakerName: profile?.name ?? 'The speaker',
          phraseText: what.text,
          meaningEn: what.meaningEn,
          summary: alertSummary,
          location: loc,
          time: body.localTime,
        });
        setSentMessage(text);
        setPhase({ k: 'queued', whatsappUrl: whatsappLink(phone, text) });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- driven by the countdown only
  }, [phase]);

  const cancel = () => {
    if (done.current) return;
    done.current = true;
    stopSpeaking();
    setPhase({ k: 'cancelled' });
    // False alarm is still logged (queued if offline).
    void location.current?.then((loc) => sendOrQueue('/api/alert', { ...alertBody(loc), cancelled: true }));
    setTimeout(() => go('speak'), 2000);
  };

  const okay = () => {
    stopSpeaking();
    go('speak');
  };

  return (
    <div className="flex min-h-full flex-col overflow-x-hidden bg-sos text-white">
      <section className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 px-6 py-8 text-center [overflow-wrap:break-word]">
        <WhatTheySaid what={what} large={!summary} />
        <PhaseHeadline phase={phase} uiLang={uiLang} caregiver={caregiver} />
        {sentMessage && phase.k !== 'countdown' && phase.k !== 'cancelled' && (
          <CaregiverMessage message={sentMessage} uiLang={uiLang} caregiver={caregiver} />
        )}
        {(phase.k === 'simulated' || phase.k === 'queued') && (
          <WhatsAppFallback queued={phase.k === 'queued'} url={phase.whatsappUrl} uiLang={uiLang} caregiver={caregiver} />
        )}
      </section>
      <EmergencyActions phase={phase} uiLang={uiLang} onCancel={cancel} onOkay={okay} />
    </div>
  );
}
