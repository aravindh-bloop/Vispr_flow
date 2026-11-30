/** Dev test page (/dev/stt): mic → WAV → /api/transcribe, with live level, pause and noise feedback. */
import { useEffect, useState } from 'react';
import { api, type TranscribeResponse } from '../api';
import { RECORDER, useRecorder, type RecordingResult } from '../audio/recorder';
import { BigButton } from '../components/BigButton';
import { EngineBanner } from '../components/EngineBanner';
import { t, type Lang } from '../i18n';

type Entry = {
  id: number;
  rec: Omit<RecordingResult, 'wav'> & { url: string; kb: number };
  res?: TranscribeResponse;
  error?: string;
};

const LANG_SETS: { label: string; langs: string[]; ui: Lang }[] = [
  { label: 'Tamil + English', langs: ['ta', 'en'], ui: 'ta' },
  { label: 'Hindi + English', langs: ['hi', 'en'], ui: 'hi' },
  { label: 'English', langs: ['en'], ui: 'en' },
];

function Label({ k, lang }: { k: Parameters<typeof t>[0]; lang: Lang }) {
  const [native, english] = t(k, lang);
  return (
    <>
      {native && <span className="block">{native}</span>}
      <span className="block">{english}</span>
    </>
  );
}

export default function DevStt() {
  const rec = useRecorder();
  const [langIdx, setLangIdx] = useState(0);
  const [autoListen, setAutoListen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const set = LANG_SETS[langIdx];

  useEffect(() => {
    rec.onResult(async (r) => {
      const id = Date.now();
      const entry: Entry = {
        id,
        rec: {
          durationMs: r.durationMs,
          speechDetected: r.speechDetected,
          stopReason: r.stopReason,
          url: URL.createObjectURL(r.wav),
          kb: Math.round(r.wav.size / 1024),
        },
      };
      setEntries((es) => [entry, ...es]);
      setBusy(true);
      try {
        const res = await api.transcribe({ audio: r.wav, lang: set.langs, sessionId: 'dev-stt' });
        setEntries((es) => es.map((e) => (e.id === id ? { ...e, res } : e)));
      } catch (err) {
        setEntries((es) => es.map((e) => (e.id === id ? { ...e, error: err instanceof Error ? err.message : String(err) } : e)));
      } finally {
        setBusy(false);
      }
    });
  }, [rec, set.langs]);

  const active = rec.state === 'recording' || rec.state === 'armed';
  const meter = Math.min(1, rec.level / 0.2);

  let status: Parameters<typeof t>[0] | null = null;
  if (rec.state === 'armed') status = 'waitingForVoice';
  else if (rec.state === 'recording') status = rec.silenceMs >= RECORDER.PAUSE_NOTICE_MS ? 'stillListening' : 'listening';
  else if (rec.state === 'processing' || busy) status = 'understanding';

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <header className="flex flex-wrap items-center justify-between gap-4 px-6 pt-6">
        <h1 className="text-[36px] font-extrabold">STT test</h1>
        <div className="flex flex-wrap gap-3">
          <BigButton
            variant="secondary"
            className="text-[24px]"
            disabled={active}
            onClick={() => setLangIdx((i) => (i + 1) % LANG_SETS.length)}
          >
            {set.label}
          </BigButton>
          <BigButton variant="secondary" className="text-[24px]" disabled={active} onClick={() => setAutoListen((a) => !a)}>
            Auto-listen: {autoListen ? 'on' : 'off'}
          </BigButton>
        </div>
      </header>

      <main className="flex flex-col items-center gap-6 px-6 py-8">
        <BigButton
          variant={active ? 'danger' : 'primary'}
          className="aspect-square w-full max-w-xs rounded-full text-[40px]"
          disabled={rec.state === 'processing'}
          onClick={() => (active ? rec.stop() : void rec.start({ autoListen }))}
        >
          <Label k={active ? 'stop' : 'speak'} lang={set.ui} />
        </BigButton>

        <div className="h-6 w-full max-w-md overflow-hidden rounded-full bg-panel" aria-label="Microphone level">
          <div className="h-full bg-ok transition-[width] duration-75" style={{ width: `${meter * 100}%` }} />
        </div>

        <div className="min-h-[3.5em] text-center" aria-live="polite">
          {rec.noisy && (
            <p className="font-bold text-warn">
              <Label k="tooNoisy" lang={set.ui} />
            </p>
          )}
          {status && <Label k={status} lang={set.ui} />}
          {rec.state === 'recording' && rec.silenceMs > 0 && (
            <p className="text-[20px] opacity-70">
              silence {(rec.silenceMs / 1000).toFixed(1)} s / {RECORDER.SILENCE_END_MS / 1000} s
            </p>
          )}
          {rec.error && <p className="text-danger">Mic error: {rec.error.message}</p>}
        </div>

        <ul className="flex w-full max-w-2xl flex-col gap-4">
          {entries.map((e) => (
            <li key={e.id} className="rounded-3xl bg-panel p-5">
              <p className="text-[32px] font-bold">{e.res ? e.res.text || '(nothing heard)' : e.error ? '—' : '…'}</p>
              {e.error && <p className="text-danger">{e.error}</p>}
              <p className="mt-2 text-[18px] opacity-75">
                {e.res && `${e.res.engine}${e.res.fellBack ? ' (fallback)' : ''} · ${e.res.ms} ms · `}
                audio {(e.rec.durationMs / 1000).toFixed(1)} s · {e.rec.kb} KB · stop: {e.rec.stopReason}
                {!e.rec.speechDetected && ' · no speech detected'}
              </p>
              <audio className="mt-3 w-full" controls src={e.rec.url} />
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
