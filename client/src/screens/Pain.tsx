/** Pain: where (body area) → how much (0–10) → spoken in the listener's language and logged for the caregiver. */
import { useState } from 'react';
import { speak } from '../audio/tts';
import { BigButton } from '../components/BigButton';
import { EngineBanner } from '../components/EngineBanner';
import { ScreenHeader } from '../components/ScreenHeader';
import { Bilingual } from '../components/Bilingual';
import { localDate, NUMBER_WORDS, PAIN_AREAS, PAIN_FACES, type PainArea } from '../care';
import { buzz } from '../haptics';
import { say, t } from '../i18n';
import { sendOrQueue } from '../offline';
import { useApp } from '../state';

const levelFill = (n: number) => (n <= 3 ? 'bg-ok' : n <= 6 ? 'bg-warn' : 'bg-danger');

export default function Pain() {
  const { profile, uiLang, replyLang, go } = useApp();
  const [area, setArea] = useState<PainArea | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  if (!profile) return null;

  const finish = (a: PainArea, level: number | null) => {
    const text =
      level === null ? a.say[replyLang] : `${a.say[replyLang]}. ${say('painLevel', replyLang, { n: NUMBER_WORDS[replyLang][level] })}`;
    void speak(text, replyLang);
    setSaid(text);
    void sendOrQueue('/api/care/log', { profileId: profile.id, kind: 'pain', area: a.id, level, date: localDate() });
  };

  const pickArea = (a: PainArea) => {
    buzz();
    setArea(a);
    setSaid(null);
    void speak(a.say[replyLang], replyLang); // say where straight away; the level is optional
  };

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <ScreenHeader title="pain" lang={uiLang} subtitle={profile.name} back="tiles" />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-5 py-4">
        {said && (
          <div className="animate-enter rounded-3xl bg-accent p-4 text-center text-on-bright" aria-live="polite">
            <p className="text-[32px] font-extrabold leading-tight" lang={replyLang}>
              {said}
            </p>
          </div>
        )}

        {area?.id === 'chest' && (
          <div className="flex flex-col gap-3 rounded-3xl border-4 border-danger bg-panel p-4">
            <Bilingual k="chestWarn" lang={uiLang} className="font-bold" />
            <BigButton variant="danger" onClick={() => go('emergency', { source: 'sos' })}>
              🆘 SOS
            </BigButton>
          </div>
        )}

        {!area ? (
          <div className="grid grid-cols-3 gap-2" role="group" aria-label={t('pain', uiLang)[1]}>
            {PAIN_AREAS.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => pickArea(a)}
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
          </div>
        ) : (
          <>
            <h2 className="text-[26px] font-bold">
              {area.icon} <Bilingual k="painHowMuch" lang={uiLang} />
            </h2>
            <div className="grid grid-cols-4 gap-2" role="group" aria-label="Pain from 0 to 10">
              {PAIN_FACES.map((face, n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`${n} out of 10`}
                  onClick={() => {
                    buzz();
                    finish(area, n);
                  }}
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
            <div className="grid grid-cols-2 gap-3">
              <BigButton
                variant="secondary"
                className="px-3 text-[24px]"
                onClick={() => {
                  setArea(null);
                  setSaid(null);
                }}
              >
                ← <Bilingual k="pain" lang={uiLang} />
              </BigButton>
              <BigButton variant="secondary" className="px-3 text-[24px]" onClick={() => finish(area, null)}>
                <Bilingual k="painSkip" lang={uiLang} />
              </BigButton>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
