/**
 * Train my voice: the speaker says each phrase once; what Whisper hears becomes a confirmed "this is how I say it"
 * form, so the decoder matches their speech next time. Phrases with the fewest learned forms come first.
 */
import { useEffect, useMemo, useState } from 'react';
import { api, type Lang, type Phrase } from '../api';
import { useRecorder } from '../audio/recorder';
import { speak } from '../audio/tts';
import { Bilingual } from '../components/Bilingual';
import { BigButton } from '../components/BigButton';
import { phraseText } from '../components/CandidateCard';
import { EngineBanner } from '../components/EngineBanner';
import { ListeningRing, type RingMode } from '../components/ListeningRing';
import { MicHelp } from '../components/MicHelp';
import { ScreenHeader } from '../components/ScreenHeader';
import { useApp } from '../state';

type Result = { heard: string; learned: boolean; soundsLike?: string | null } | { error: string } | null;

/** What was heard for the last recording, and whether it was learned. */
function TrainResult({ result, processing, uiLang }: { result: Result; processing: boolean; uiLang: Lang }) {
  const verdict = (r: Extract<Result, { heard: string }>) => {
    if (r.learned) return <b className="text-ok">✓ learned</b>;
    if (r.soundsLike) return <>— that sounded like “{r.soundsLike}”. Say this phrase, or Skip.</>;
    return '— try once more';
  };
  return (
    <div className="min-h-[3em] text-center text-[26px]" aria-live="polite">
      {processing && <Bilingual k="understanding" lang={uiLang} />}
      {result && 'heard' in result && (
        <p>
          Heard “{result.heard || '…'}” {verdict(result)}
        </p>
      )}
      {result && 'error' in result && <p>{result.error === 'nothing' ? 'Nothing heard. Tap and try again.' : result.error}</p>}
    </div>
  );
}

function TrainDone({ done, uiLang, onSpeak }: { done: number; uiLang: Lang; onSpeak: () => void }) {
  return (
    <div className="w-full rounded-3xl bg-panel p-6 text-center">
      <p className="text-[64px]" aria-hidden>
        🎉
      </p>
      <p className="text-[32px] font-extrabold">
        All done — {done} phrase{done === 1 ? '' : 's'} learned
      </p>
      <p className="text-[22px] opacity-80">Train again any time; every round makes it better at your voice.</p>
      <BigButton className="mt-4 w-full" onClick={onSpeak}>
        🎤 <Bilingual k="speak" lang={uiLang} />
      </BigButton>
    </div>
  );
}

const ringMode = (state: string): RingMode => (state === 'recording' ? 'recording' : state === 'processing' ? 'busy' : 'ready');

export default function Train() {
  const { profile, phrases, refreshPhrases, uiLang, go } = useApp();
  const rec = useRecorder();
  // Fix the order when the screen opens, so learning doesn't reshuffle the list mid-session.
  const [order] = useState<number[]>(() =>
    [...phrases]
      .filter((p) => !p.isEmergency)
      .sort((a, b) => a.learnedVariants - b.learnedVariants || a.id - b.id)
      .map((p) => p.id),
  );
  const [i, setI] = useState(0);
  const [result, setResult] = useState<Result>(null);
  const [done, setDone] = useState(0);
  const byId = useMemo(() => new Map(phrases.map((p) => [p.id, p])), [phrases]);
  const phrase: Phrase | undefined = byId.get(order[i]);

  useEffect(() => {
    rec.onResult(async (r) => {
      if (!phrase) return;
      if (!r.speechDetected) {
        setResult({ error: 'nothing' });
        return;
      }
      try {
        const res = await api.recordStarter(phrase.id, r.wav, uiLang);
        setResult({ heard: res.heardText, learned: res.learned, soundsLike: res.soundsLike });
        if (res.learned) setDone((d) => d + 1);
        refreshPhrases();
      } catch (e) {
        setResult({ error: e instanceof Error ? e.message : String(e) });
      }
    });
  }, [rec, phrase, uiLang, refreshPhrases]);

  if (!profile) return null;
  const total = order.length;
  const mode = ringMode(rec.state);
  const next = () => {
    setResult(null);
    setI((x) => Math.min(total, x + 1));
  };
  const text = phrase ? phraseText(phrase, uiLang) : '';

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <ScreenHeader title="trainVoice" lang={uiLang} subtitle={`${profile.name} · ${Math.min(i + 1, total)} / ${total}`} />
      <main className="@container mx-auto flex w-full max-w-3xl flex-1 flex-col items-center gap-5 px-5 py-5">
        <div
          className="h-3 w-full overflow-hidden rounded-full bg-panel-2"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={i}
        >
          <div className="h-full bg-accent transition-all" style={{ width: `${(i / Math.max(1, total)) * 100}%` }} />
        </div>

        {phrase ? (
          <>
            <p className="text-center text-[24px] opacity-80">Say this the way you usually say it:</p>
            <div className="w-full rounded-3xl bg-panel p-5 text-center">
              <div className="text-[64px]" aria-hidden>
                {phrase.icon}
              </div>
              <p className="text-[40px] font-extrabold leading-tight [overflow-wrap:break-word]" lang={uiLang}>
                {text}
              </p>
              {text !== phrase.meaningEn && <p className="text-[24px] opacity-80">{phrase.meaningEn}</p>}
              <BigButton variant="secondary" className="mt-3 text-[22px]" onClick={() => void speak(text, uiLang)}>
                🔊 Hear it
              </BigButton>
            </div>

            <ListeningRing
              mode={mode}
              level={rec.level}
              disabled={rec.state === 'processing'}
              onClick={() => (rec.state === 'recording' ? rec.stop() : (setResult(null), void rec.start()))}
            >
              {rec.state === 'recording' ? <Bilingual k="stop" lang={uiLang} /> : <Bilingual k="tapToSpeak" lang={uiLang} />}
            </ListeningRing>
            {rec.error && <MicHelp error={rec.error} lang={uiLang} onRetry={() => void rec.start()} onTiles={() => go('tiles')} />}

            <TrainResult result={result} processing={rec.state === 'processing'} uiLang={uiLang} />

            <div className="grid w-full grid-cols-2 gap-3">
              <BigButton variant="secondary" className="text-[26px]" onClick={next}>
                Skip →
              </BigButton>
              <BigButton className="text-[26px]" disabled={!(result && 'heard' in result && result.learned)} onClick={next}>
                Next →
              </BigButton>
            </div>
          </>
        ) : (
          <TrainDone done={done} uiLang={uiLang} onSpeak={() => go('speak')} />
        )}
      </main>
    </div>
  );
}
