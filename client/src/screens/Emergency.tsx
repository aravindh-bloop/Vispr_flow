/**
 * Emergency: 5 s countdown with a giant CANCEL, then alert the caregiver.
 * SMS when the server has Twilio + a caregiver phone; otherwise a WhatsApp click-to-chat link (no keys needed).
 * Offline: the alert is queued in IndexedDB and the WhatsApp link is built on the device.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Lang, UnderstandResponse } from '../api';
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

export default function Emergency() {
  const { navState, replyLang, uiLang, go, profile, phrases, health } = useApp();
  const res = (navState as { res?: UnderstandResponse } | null)?.res;
  const summary = (navState as { summary?: Summary } | null)?.summary ?? null;
  const summaryIcon = (navState as { icon?: string } | null)?.icon;
  /** What the caregiver receives: the summary in the speaker's language, plus English if different. */
  const alertSummary = summary
    ? summary.english && summary.english !== summary.text
      ? `${summary.text}\n\n${summary.english}`
      : summary.text
    : null;
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ k: 'countdown', n: CANCEL_WINDOW_S });
  const location = useRef<Promise<Location | null> | null>(null);
  const done = useRef(false);

  const caregiver = profile?.caregiverName || profile?.family[0]?.name || 'your caregiver';
  // What they said: the decoded emergency phrase, or (SOS tile) their "I need help" phrase.
  const what = useMemo(() => {
    if (summary) return { text: summary.text, meaningEn: summary.english, icon: summaryIcon ?? '🆘' };
    const c = res?.candidates[0];
    if (c) return { text: phraseText(c, replyLang), meaningEn: c.meaningEn, icon: c.icon };
    const help = phrases.find((p) => p.meaningEn === 'I need help');
    return help
      ? { text: phraseText(help, replyLang), meaningEn: help.meaningEn, icon: help.icon }
      : { text: 'SOS', meaningEn: 'SOS', icon: '🆘' };
  }, [summary, summaryIcon, res, phrases, replyLang]);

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
        <div className="text-[72px]" aria-hidden>
          {what.icon ?? '🆘'}
        </div>
        <p className={`w-full font-extrabold leading-tight ${summary ? 'text-[28px]' : 'text-[40px]'}`}>{what.text}</p>
        {what.text !== what.meaningEn && <p className={summary ? 'text-[20px] opacity-90' : 'text-[28px] opacity-90'}>{what.meaningEn}</p>}

        <div className="mt-2 w-full text-[40px] font-extrabold leading-tight sm:text-[48px]" aria-live="assertive">
          {phase.k === 'countdown' && <Bilingual k="sendingHelp" lang={uiLang} vars={{ name: caregiver, n: phase.n }} />}
          {phase.k === 'sending' && <span>…</span>}
          {phase.k === 'sent' && <Bilingual k="helpOnWay" lang={uiLang} vars={{ name: caregiver }} />}
          {phase.k === 'cancelled' && <Bilingual k="cancelled" lang={uiLang} />}
        </div>

        {sentMessage && phase.k !== 'countdown' && phase.k !== 'cancelled' && (
          <div className="w-full max-w-xl text-left" aria-label="Message to the caregiver">
            <p className="mb-1 text-[20px] font-bold opacity-90">
              📱 <Bilingual k="caregiverReceives" lang={uiLang} vars={{ name: caregiver }} />
            </p>
            <p className="whitespace-pre-line rounded-2xl rounded-tl-none bg-white p-4 text-[18px] leading-snug text-on-bright shadow-lg [overflow-wrap:anywhere]">
              {sentMessage}
            </p>
          </div>
        )}

        {(phase.k === 'simulated' || phase.k === 'queued') && (
          <div className="flex w-full max-w-xl flex-col gap-4">
            <p className="text-[28px] font-bold">
              <Bilingual k={phase.k === 'queued' ? 'offlineQueued' : 'smsNotSetUp'} lang={uiLang} />
            </p>
            <a
              href={phase.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => buzz()}
              className="flex min-h-28 items-center justify-center rounded-3xl bg-[#25D366] px-6 py-4 text-[34px] font-extrabold text-on-bright"
            >
              <Bilingual k="sendOnWhatsapp" lang={uiLang} vars={{ name: caregiver }} />
            </a>
          </div>
        )}
      </section>

      {phase.k === 'countdown' ? (
        <button
          type="button"
          onClick={() => {
            buzz();
            cancel();
          }}
          className="min-h-[45vh] w-full border-t-8 border-sos bg-white text-[64px] font-extrabold text-sos active:bg-paper"
        >
          <Bilingual k="cancel" lang={uiLang} />
        </button>
      ) : (
        phase.k !== 'cancelled' &&
        phase.k !== 'sending' && (
          <div className="px-6 pb-8">
            <BigButton variant="light" className="w-full" onClick={okay}>
              <Bilingual k="imOkay" lang={uiLang} />
            </BigButton>
          </div>
        )
      )}
    </div>
  );
}
