/** Progress for the family / speech therapist: clarity today, 14-day trend, learning curve, learned forms, needs practice. */
import { useEffect, useState } from 'react';
import { api, type Progress as ProgressData } from '../api';
import { speak } from '../audio/tts';
import { BigButton } from '../components/BigButton';
import { EngineBanner } from '../components/EngineBanner';
import { LineChart } from '../components/LineChart';
import { ScreenHeader } from '../components/ScreenHeader';
import { CareToday } from '../components/CareToday';
import { Toast } from '../components/Toast';
import { useApp } from '../state';

const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export default function Progress() {
  const { profile, uiLang, replyLang } = useApp();
  const [data, setData] = useState<ProgressData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    api
      .progress(profile.id)
      .then(setData)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [profile]);

  if (!profile) return null;
  const today = data?.today;

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <ScreenHeader title="progress" lang={uiLang} subtitle={profile.name} />

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-5 py-5">
        {error && <p className="rounded-2xl bg-danger p-3 text-on-bright">Could not load progress: {error}</p>}
        {!data && !error && <p>Loading…</p>}

        {data && (
          <>
            <section className="rounded-3xl bg-panel p-6 text-center" aria-label="Clarity today">
              <p className="text-[26px] opacity-80">Understood on the first try, today</p>
              <p className="text-[96px] font-extrabold leading-none">
                {today?.clarity === null || !today ? '—' : `${Math.round(today.clarity * 100)}%`}
              </p>
              <p className="mt-2 text-[24px] opacity-80">
                {today && today.attempts > 0 ? `${today.firstGuess} of ${today.attempts} spoken attempts` : 'No spoken attempts yet today'}
              </p>
            </section>

            <CareToday profileId={profile.id} today={today} onToast={setToast} />

            <div className="grid grid-cols-2 gap-4">
              <section className="rounded-3xl bg-panel p-5">
                <p className="text-[22px] opacity-80">Speech forms learned</p>
                <p className="text-[56px] font-extrabold leading-tight">{data.phrasesLearned}</p>
              </section>
              <section className="rounded-3xl bg-panel p-5">
                <p className="text-[22px] opacity-80">Spoken attempts, all time</p>
                <p className="text-[56px] font-extrabold leading-tight">{data.totalAttempts}</p>
              </section>
            </div>

            <section className="rounded-3xl bg-panel p-5">
              <LineChart
                title="Daily clarity, last 14 days"
                points={data.days.map((d) => ({
                  label: shortDate(d.date),
                  value: d.clarity,
                  detail: d.attempts ? `${d.firstGuess}/${d.attempts} first try` : undefined,
                }))}
              />
            </section>

            <section className="rounded-3xl bg-panel p-5">
              {data.learningCurve.length >= 2 ? (
                <LineChart
                  title="Learning curve (last 20 attempts, rolling)"
                  points={data.learningCurve.map((c) => ({ label: `#${c.n}`, value: c.accuracy, detail: new Date(c.at).toLocaleString() }))}
                />
              ) : (
                <p className="text-[24px] opacity-80">The learning curve appears after a few spoken attempts.</p>
              )}
            </section>

            <section className="flex flex-col gap-3 rounded-3xl bg-panel p-5">
              <h2 className="text-[26px] font-bold">Needs practice</h2>
              {data.needsPractice.length === 0 && <p className="text-[24px] opacity-80">Nothing misunderstood yet.</p>}
              {data.needsPractice.map((n) => (
                <div key={n.phraseId} className="flex flex-col gap-2 rounded-2xl border-2 border-paper/20 p-4">
                  <p className="text-[28px] font-bold">
                    <span aria-hidden>{n.icon} </span>
                    {n.texts[replyLang] ?? n.meaningEn}{' '}
                    <span className="text-[22px] font-normal opacity-70">· misunderstood {n.misses}×</span>
                  </p>
                  {n.heardSamples.map((h, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <BigButton
                        variant="secondary"
                        aria-label={`Play heard form ${h}`}
                        className="min-w-20 text-[28px]"
                        onClick={() => void speak(h, uiLang, { rate: 0.8 })}
                      >
                        ▶
                      </BigButton>
                      <span className="text-[24px] italic opacity-80">heard as “{h}”</span>
                    </div>
                  ))}
                </div>
              ))}
            </section>

            <a
              href={`/api/progress.csv?profileId=${profile.id}`}
              download
              className="flex min-h-20 items-center justify-center rounded-3xl border-2 border-paper/40 bg-panel px-4 py-3 text-center text-[28px] font-bold"
            >
              ⬇ Export daily stats (CSV)
            </a>
          </>
        )}
      </main>
      <Toast text={toast} onDone={() => setToast(null)} />
    </div>
  );
}
