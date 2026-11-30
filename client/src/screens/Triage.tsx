/**
 * Pain / emergency check-in. Triggered by pain or emergency words instead of an instant SOS:
 * spoken questions one at a time (big buttons + voice answers), then the speaker decides with two buttons.
 * Red flags only pre-highlight "Yes"; nothing is sent without that tap. Not a medical assessment.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type UnderstandResponse } from '../api';
import { useRecorder } from '../audio/recorder';
import { speak, stopSpeaking } from '../audio/tts';
import { Bilingual } from '../components/Bilingual';
import { BigButton } from '../components/BigButton';
import { EngineBanner } from '../components/EngineBanner';
import { ScreenHeader } from '../components/ScreenHeader';
import { localDate, PAIN_AREAS, PAIN_FACES } from '../care';
import { buzz } from '../haptics';
import { say, t } from '../i18n';
import { sendOrQueue } from '../offline';
import { useApp } from '../state';
import {
  nextStep,
  parseArea,
  parseLevel,
  parseYesNo,
  questionFor,
  suggestEmergency,
  summaryText,
  triggerOf,
  type AreaId,
  type TriageState,
} from '../triage';

const levelFill = (n: number) => (n <= 3 ? 'bg-ok' : n <= 6 ? 'bg-warn' : 'bg-danger');

export default function Triage() {
  const { profile, uiLang, replyLang, navState, go } = useApp();
  const res = (navState as { res?: UnderstandResponse } | null)?.res;
  const [s, setS] = useState<TriageState>(() => ({ trigger: triggerOf(res?.emergencyReason ?? res?.candidates[0]?.meaningEn ?? 'pain') }));
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rec = useRecorder();
  const step = nextStep(s);
  const asked = useRef<string | null>(null);
  const retried = useRef(false);

  // Ask each question aloud, once; then listen for a spoken answer (buttons always work).
  useEffect(() => {
    if (asked.current === step) return;
    asked.current = step;
    retried.current = false;
    rec.cancel();
    setNote(null);
    const q = step === 'decide' ? say('isEmergency', replyLang) : questionFor(step, s, replyLang);
    const lead = step === 'decide' && suggestEmergency(s) ? `${say('looksSerious', replyLang)} ` : '';
    void speak(`${lead}${q}`, replyLang).then(() => {
      // The decision is always a tap; only the questions take voice answers.
      if (step !== 'decide' && asked.current === step) void rec.start({ autoListen: true });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per step
  }, [step]);

  // Stop listening only when leaving the screen (`rec` is a new object each render: don't depend on it).
  const recRef = useRef(rec);
  recRef.current = rec;
  useEffect(() => () => recRef.current.cancel(), []);

  // Voice answers.
  useEffect(() => {
    rec.onResult(async (r) => {
      if (!r.speechDetected || !profile) return;
      try {
        // Answers are short (one word, a number): too short for language detection, so use the app's language.
        const stt = await api.transcribe({ audio: r.wav, profileId: profile.id, lang: [replyLang] });
        const text = stt.text;
        let applied = false;
        if (step === 'where') {
          const a = parseArea(text);
          if (a) {
            applied = true;
            setS((x) => ({ ...x, area: a }));
          }
        } else if (step === 'level') {
          const n = parseLevel(text);
          if (n !== null) {
            applied = true;
            setS((x) => ({ ...x, level: n }));
          }
        } else if (step === 'worse' || step === 'redflags') {
          const yn = parseYesNo(text);
          if (yn !== null) {
            applied = true;
            setS((x) => (step === 'worse' ? { ...x, worse: yn } : { ...x, redFlag: yn }));
          }
        }
        if (!applied) {
          setNote(`“${text}” — ${t('notCaught', uiLang)[0] ?? t('notCaught', uiLang)[1]}`);
          if (!retried.current) {
            retried.current = true;
            void rec.start({ autoListen: true });
          }
        }
      } catch {
        setNote(t('notCaught', uiLang)[0] ?? t('notCaught', uiLang)[1]);
      }
    });
  }, [rec, step, profile, uiLang, replyLang]);

  if (!profile) return null;

  const answer = (patch: Partial<TriageState>) => {
    buzz();
    rec.cancel();
    stopSpeaking();
    setS((x) => ({ ...x, ...patch }));
  };

  const logPain = () => {
    if (s.area && s.area !== 'none')
      void sendOrQueue('/api/care/log', { profileId: profile.id, kind: 'pain', area: s.area, level: s.level ?? null, date: localDate() });
  };

  const decide = async (emergency: boolean) => {
    buzz(emergency ? 200 : 40);
    rec.cancel();
    stopSpeaking();
    logPain();
    if (!emergency) {
      await speak(say('noted', replyLang), replyLang);
      go('speak');
      return;
    }
    setBusy(true);
    const at = new Date();
    const local = summaryText(s, { name: profile.name, at, lang: replyLang, emergency: true });
    const english = replyLang === 'en' ? local : summaryText(s, { name: profile.name, at, lang: 'en', emergency: true });
    // With an AI key the wording may be smoothed — only if nothing is added (checked on the server).
    const polished = await api.polishSummary(local, replyLang).catch(() => null);
    const text = polished ?? local;
    go('emergency', { summary: { text, english, lang: replyLang }, icon: s.trigger === 'breathing' ? '😮‍💨' : '🤕' });
  };

  const suggest = suggestEmergency(s);
  const [qNative, qEn] = [
    step === 'decide' ? t('isEmergency', uiLang)[0] : questionFor(step, s, replyLang),
    step === 'decide' ? t('isEmergency', uiLang)[1] : questionFor(step, s, 'en'),
  ];

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <ScreenHeader title="triageTitle" lang={uiLang} subtitle={profile.name} />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-5 py-4">
        <div className="flex items-center gap-3 rounded-2xl border-2 border-warn px-4 py-3" role="note">
          <span aria-hidden className="text-[28px]">
            ⚕️
          </span>
          <span className="min-w-0 flex-1 text-[20px] font-semibold">
            <Bilingual k="disclaimer" lang={uiLang} />
          </span>
          <a href="tel:108" className="flex min-h-14 shrink-0 items-center rounded-xl bg-danger px-3 text-[20px] font-bold text-on-bright">
            📞 108
          </a>
        </div>

        <section className="animate-enter rounded-3xl bg-panel p-5 text-center" aria-live="polite" key={step}>
          <p className="text-[34px] font-extrabold leading-tight [overflow-wrap:break-word]" lang={replyLang}>
            {qNative ?? qEn}
          </p>
          {qNative && qNative !== qEn && <p className="text-[22px] opacity-80">{qEn}</p>}
          {step !== 'decide' && (rec.state === 'armed' || rec.state === 'recording') && (
            <p className="mt-2 text-[20px] font-semibold text-listen">
              👂 <Bilingual k="answerByVoice" lang={uiLang} />
            </p>
          )}
          {note && <p className="mt-2 text-[20px] opacity-80 [overflow-wrap:break-word]">{note}</p>}
        </section>

        {step === 'where' && (
          <div className="grid grid-cols-3 gap-2" role="group" aria-label={qEn}>
            {PAIN_AREAS.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => answer({ area: a.id as AreaId })}
                className="@container flex min-h-28 min-w-0 flex-col items-center justify-center gap-1 rounded-3xl border-2 border-paper/20 bg-panel p-2 text-center active:scale-[0.98]"
              >
                <span aria-hidden className="text-[40px] leading-none">
                  {a.icon}
                </span>
                {uiLang !== 'en' && (
                  <span className="max-w-full text-[min(24px,16cqi)] font-bold leading-tight" lang={uiLang}>
                    {a.name[uiLang]}
                  </span>
                )}
                <span className="max-w-full text-[min(20px,14cqi)] leading-tight opacity-80">{a.name.en}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => answer({ area: 'none' })}
              className="@container col-span-3 flex min-h-20 items-center justify-center gap-2 rounded-3xl border-2 border-paper/30 px-3 text-[24px] font-bold"
            >
              🙂 <Bilingual k="noPain" lang={uiLang} />
            </button>
          </div>
        )}

        {step === 'level' && (
          <>
            <div className="grid grid-cols-4 gap-2" role="group" aria-label="Pain from 0 to 10">
              {PAIN_FACES.map((face, n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`${n} out of 10`}
                  onClick={() => answer({ level: n })}
                  className={`flex min-h-24 flex-col items-center justify-center rounded-2xl text-on-bright active:scale-[0.97] ${levelFill(n)}`}
                >
                  <span aria-hidden className="text-[30px] leading-none">
                    {face}
                  </span>
                  <span className="text-[30px] font-extrabold leading-none">{n}</span>
                </button>
              ))}
            </div>
            <p className="text-[20px] opacity-70">0 = no pain · 10 = worst pain</p>
          </>
        )}

        {(step === 'worse' || step === 'redflags') && (
          <div className="grid grid-cols-2 gap-3">
            <BigButton className="min-h-28 text-[34px]" onClick={() => answer(step === 'worse' ? { worse: true } : { redFlag: true })}>
              <Bilingual k="yes" lang={uiLang} />
            </BigButton>
            <BigButton
              variant="secondary"
              className="min-h-28 text-[34px]"
              onClick={() => answer(step === 'worse' ? { worse: false } : { redFlag: false })}
            >
              <Bilingual k="no" lang={uiLang} />
            </BigButton>
          </div>
        )}

        {step === 'decide' && (
          <div className="flex flex-col gap-3">
            {suggest && (
              <p className="rounded-2xl bg-danger/15 p-3 text-center text-[22px] font-bold">
                ⚠️ <Bilingual k="looksSerious" lang={uiLang} />
              </p>
            )}
            <BigButton
              variant="danger"
              disabled={busy}
              className={`min-h-32 text-[34px] ${suggest ? 'animate-pulse ring-8 ring-danger/50' : ''}`}
              onClick={() => void decide(true)}
            >
              🆘 <Bilingual k="yesEmergency" lang={uiLang} />
            </BigButton>
            <BigButton variant="secondary" disabled={busy} className="min-h-28 text-[30px]" onClick={() => void decide(false)}>
              🙂 <Bilingual k="noOkay" lang={uiLang} />
            </BigButton>
          </div>
        )}
      </main>
    </div>
  );
}
