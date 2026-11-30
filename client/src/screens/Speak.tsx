/**
 * Home screen: tap once, speak, and Vispr Flow says it for you.
 *
 *   idle → listening → thinking → spoken (≥ 0.80, auto-spoken, ✓/✗ for 8 s)
 *                               → pick   (0.50–0.80, 3 cards, cycle + voice "yes")
 *                               → retry  (< 0.50, "say it again" + tiles; caregiver input after 2 failures)
 *                               → emergency screen
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Candidate, type Lang, type Phrase, type PhraseTexts, type Profile, type UnderstandResponse } from '../api';
import { chime } from '../audio/chime';
import { RECORDER, useRecorder, type RecordingResult } from '../audio/recorder';
import { speak, stopSpeaking, voicesAvailable } from '../audio/tts';
import { Bilingual } from '../components/Bilingual';
import { BigButton } from '../components/BigButton';
import { CandidateCard, phraseText } from '../components/CandidateCard';
import { EngineBanner } from '../components/EngineBanner';
import { ContextChip } from '../components/ContextChip';
import { LangMenu } from '../components/LangMenu';
import { ListeningRing, type RingMode } from '../components/ListeningRing';
import { loadRecent, pushRecent, type RecentItem } from '../components/RecentPhrases';
import { TrySaying } from '../components/TrySaying';
import { MicHelp } from '../components/MicHelp';
import { ReasoningPanel } from '../components/ReasoningPanel';
import { Toast } from '../components/Toast';
import { fatigue } from '../fatigue';
import { say, t } from '../i18n';
import { useApp } from '../state';

const CONFIRM_WINDOW_MS = 8000;
const CYCLE_MS = 2500;
const DONE_MS = 5000;

type Said = { text: string; icon: string | null; meaningEn: string; learned: boolean; phraseId?: number | null; texts?: PhraseTexts };
type View =
  | { k: 'idle'; note?: string }
  | { k: 'listening' }
  | { k: 'thinking'; heard?: string }
  | { k: 'spoken'; res: UnderstandResponse; cand: Candidate }
  | { k: 'pick'; res: UnderstandResponse; cards: Candidate[]; afterReject: boolean }
  | { k: 'retry'; res: UnderstandResponse | null; serverDown?: boolean; background?: boolean }
  | { k: 'done'; said: Said };

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Which phrase a feedback is about; AI free-text sentences carry their text so the server can save them as a phrase. */
function feedbackTarget(
  item: Candidate | Phrase,
  replyLang: Lang,
): { phraseId: number | null; freeText?: { en: string; native?: string } } {
  if (!('phraseId' in item)) return { phraseId: item.id };
  if (item.freeText) return { phraseId: null, freeText: { en: item.meaningEn, native: item.texts[replyLang] } };
  return { phraseId: item.phraseId };
}

type SpeakProps = {
  /** Inside Conversation: no header/nav; reports each thing said so it becomes a speaker turn. */
  embedded?: boolean;
  onSaid?: (said: Said) => void;
  ttsVolume?: number;
  /** Inside Conversation: the listener's language (phrases are spoken in it). Defaults to the app language. */
  outLang?: Lang;
};

export type { Said };

/** All of Speak's state, effects and actions; each view renders from this. */
function useSpeak({ embedded = false, onSaid, ttsVolume = 1, outLang }: SpeakProps) {
  const { profile, uiLang, replyLang: appLang, refreshPhrases, sessionId, health, go, settings, updateSettings, noteDetection } = useApp();
  const replyLang: Lang = outLang ?? appLang;
  /** User tapped the ring while auto-listen was waiting: stay paused until they tap to speak again. */
  const autoPaused = useRef(false);
  const rec = useRecorder();
  const yesRec = useRecorder();
  const careRec = useRecorder();
  const [view, setView] = useState<View>({ k: 'idle' });
  const [toast, setToast] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);
  const [caregiverText, setCaregiverText] = useState('');
  const failures = useRef(0);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightRef = useRef(0);
  const highlightAtYes = useRef(0);
  highlightRef.current = highlight;

  const clearConfirm = () => {
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    confirmTimer.current = null;
  };

  const [, setRecent] = useState<RecentItem[]>(() => (profile ? loadRecent(profile.id) : []));
  const finish = useCallback(
    (said: Said) => {
      failures.current = 0;
      fatigue.success();
      if (profile && said.texts)
        setRecent(
          pushRecent(profile.id, { phraseId: said.phraseId ?? null, meaningEn: said.meaningEn, icon: said.icon, texts: said.texts }),
        );
      setCaregiverText('');
      setView({ k: 'done', said });
      refreshPhrases();
      onSaid?.(said);
    },
    [refreshPhrases, onSaid, profile],
  );

  /** Speak a phrase to the listener in the reply language and log the choice. */
  const choose = useCallback(
    (item: Candidate | Phrase, res: UnderstandResponse | null, outcome: 'picked' | 'confirmed') => {
      const text = phraseText(item, replyLang);
      void speak(text, replyLang, { volume: ttsVolume });
      // Which card (1-based) was chosen — drives the clarity score. Tiles after a miss have no rank.
      const rank = res && 'phraseId' in item ? res.candidates.indexOf(item) + 1 || undefined : undefined;
      if (res)
        void api.feedback({ utteranceId: res.utteranceId, outcome, rank, ...feedbackTarget(item, replyLang) }).catch(() => undefined);
      const phraseId = 'phraseId' in item ? item.phraseId : item.id;
      finish({ text, icon: item.icon, meaningEn: item.meaningEn, learned: Boolean(res), phraseId, texts: item.texts });
    },
    [replyLang, finish, ttsVolume],
  );

  const toRetry = useCallback(
    (res: UnderstandResponse | null, serverDown = false) => {
      failures.current += 1;
      if (fatigue.fail()) {
        // 3 failures in 120 s: rest with the tiles (spoken softly there); no auto-listening for 2 minutes.
        yesRec.cancel();
        go('tiles', { rest: true });
        return;
      }
      // Shown, never spoken: the app's voice is the speaker's voice, not a narrator.
      setView({ k: 'retry', res, serverDown });
    },
    [go, yesRec],
  );

  const handle = useCallback(
    (res: UnderstandResponse) => {
      // Pain / emergency words: a short spoken check-in first; the speaker decides whether it is an emergency.
      const emergencyPhrase = (res.route === 'speak' || res.route === 'say') && res.candidates[0]?.isEmergency;
      if (res.emergency || emergencyPhrase) {
        void api
          .feedback({ utteranceId: res.utteranceId, phraseId: res.candidates[0]?.phraseId ?? null, outcome: 'emergency' })
          .catch(() => undefined);
        go('triage', { res });
        return;
      }
      if ((res.route === 'speak' || res.route === 'say') && res.candidates[0]) {
        const cand = res.candidates[0];
        setView({ k: 'spoken', res, cand });
        // "Say what I heard": the speaker's own words, in the language they spoke.
        if (cand.asHeard) void speak(cand.text, uiLang, { volume: ttsVolume });
        else void speak(phraseText(cand, replyLang), replyLang, { volume: ttsVolume });
        clearConfirm();
        confirmTimer.current = setTimeout(() => {
          // No tap inside the window: recorded, not learned from.
          void api.feedback({ utteranceId: res.utteranceId, phraseId: cand.phraseId, outcome: 'spoken_auto' }).catch(() => undefined);
          failures.current = 0;
          setView({ k: 'idle' });
        }, CONFIRM_WINDOW_MS);
        return;
      }
      if (res.route === 'pick' && res.candidates.length) {
        setHighlight(0);
        setView({ k: 'pick', res, cards: res.candidates, afterReject: false });
        return;
      }
      void api.feedback({ utteranceId: res.utteranceId, phraseId: null, outcome: 'retry' }).catch(() => undefined);
      if (res.background) {
        // A TV / other people: not the speaker's failure, nothing spoken; auto-listen pauses so it can't loop.
        autoPaused.current = true;
        setView({ k: 'retry', res, background: true });
        return;
      }
      toRetry(res);
    },
    [go, replyLang, uiLang, toRetry, ttsVolume],
  );

  // Main recorder → transcribe → understand.
  useEffect(() => {
    rec.onResult(async (r: RecordingResult) => {
      if (!profile) return;
      if (!r.speechDetected) {
        setView({ k: 'idle', note: say('sayAgain', uiLang) });
        return;
      }
      setView({ k: 'thinking' });
      try {
        // Always decode in the selected language: Whisper's detector misreads Indian-accented Tamil as English.
        // Detection is still reported (Tamil + English mixing, and the optional auto-switch).
        const stt = await api.transcribe({
          audio: r.wav,
          recordMs: r.durationMs,
          profileId: profile.id,
          sessionId,
          lang: [uiLang],
          detect: true,
        });
        const spoken = uiLang;
        if (stt.detected && !embedded && settings.autoLanguage) noteDetection(stt.detected);
        setView({ k: 'thinking', heard: stt.text });
        const raw = stt.rawText ?? stt.text;
        const res = await api.understandText({
          text: raw,
          profileId: profile.id,
          sessionId,
          sttEngine: stt.engine,
          replyLang,
          spokenLang: spoken,
        });
        // Show what was heard with English words in English ("தண்ணி வேணும் please"); decoding used the original.
        for (const c of res.candidates) if (c.repairedFrom === raw.trim()) c.repairedFrom = stt.text.trim();
        handle(res);
      } catch (err) {
        // Network failure (offline, server down, timeout) vs a server-side error: both leave the tiles working.
        const network = !navigator.onLine || (err instanceof Error && /fetch|network|abort|timeout/i.test(`${err.name} ${err.message}`));
        toRetry(null, network);
      }
    });
  }, [rec, profile, sessionId, handle, toRetry, uiLang, replyLang, noteDetection, embedded, settings.autoLanguage]);

  // Pick: softly read the options, then cycle the highlight and listen for the speaker's "yes".
  const pickKey = view.k === 'pick' ? `${view.res.utteranceId}-${view.afterReject}` : null;
  useEffect(() => {
    if (view.k !== 'pick') return;
    const cards = view.cards;
    let alive = true;
    let cycle: ReturnType<typeof setInterval> | null = null;
    // Cards are shown, not read aloud: highlight cycles and the speaker's "yes" picks.
    cycle = setInterval(() => {
      if (alive && yesRec.state !== 'recording') setHighlight((h) => (h + 1) % cards.length);
    }, CYCLE_MS);
    if (!fatigue.resting()) void yesRec.start({ autoListen: true });
    return () => {
      alive = false;
      if (cycle) clearInterval(cycle);
      yesRec.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only for a new set of cards
  }, [pickKey]);

  useEffect(() => {
    if (yesRec.state === 'recording') highlightAtYes.current = highlightRef.current;
  }, [yesRec.state]);

  useEffect(() => {
    yesRec.onResult(async (r) => {
      if (view.k !== 'pick' || !profile) return;
      const card = view.cards[highlightAtYes.current];
      try {
        const { answer } = await api.yesNo(r.wav, profile.id);
        if (answer === 'yes' && card) {
          choose(card, view.res, 'picked');
          return;
        }
        if (answer === 'no') setHighlight((h) => (h + 1) % view.cards.length);
      } catch {
        // ignore; tapping still works
      }
      if (!fatigue.resting()) void yesRec.start({ autoListen: true });
    });
  }, [yesRec, view, profile, choose]);

  // Caregiver can *say* the correction; transcribed in the listener's (reply) language.
  useEffect(() => {
    careRec.onResult(async (r) => {
      if (!profile || !r.speechDetected) return;
      try {
        const stt = await api.transcribe({ audio: r.wav, recordMs: r.durationMs, profileId: profile.id, lang: [replyLang] });
        setCaregiverText(stt.text);
      } catch {
        // typing still works
      }
    });
  }, [careRec, profile, replyLang]);

  // "Done" view returns to idle on its own.
  useEffect(() => {
    if (view.k !== 'done') return;
    const id = setTimeout(() => setView({ k: 'idle' }), DONE_MS);
    return () => clearTimeout(id);
  }, [view]);

  useEffect(() => () => clearConfirm(), []);

  // Auto-listen: when idle, wait for the speaker's voice (no tap). Not while resting, hidden, or after a mic error.
  useEffect(() => {
    if (!settings.autoListen || view.k !== 'idle' || rec.state !== 'idle' || rec.error || autoPaused.current || fatigue.resting()) return;
    const id = setTimeout(() => {
      if (document.visibilityState === 'visible') void rec.start({ autoListen: true });
    }, 800);
    return () => clearTimeout(id);
  }, [settings.autoListen, view.k, rec, rec.state, rec.error]);

  const listening = rec.state === 'recording' || rec.state === 'armed';
  const ringMode = ringModeOf(rec.state, view.k);

  const onMic = () => {
    if (rec.state === 'armed') {
      autoPaused.current = true; // tap while auto-listen waits = pause it
      rec.cancel();
      return;
    }
    if (listening) {
      rec.stop();
      return;
    }
    autoPaused.current = false;
    stopSpeaking();
    clearConfirm();
    yesRec.cancel();
    chime();
    setView({ k: 'listening' });
    void rec.start();
  };

  const onConfirm = (v: Extract<View, { k: 'spoken' }>) => {
    clearConfirm();
    void api
      .feedback({ utteranceId: v.res.utteranceId, outcome: 'confirmed', ...feedbackTarget(v.cand, replyLang) })
      .catch(() => undefined);
    const prev = v.res.previous;
    if (prev && prev.route !== 'speak' && v.cand.confidence >= 0.8 && v.cand.confidence > prev.confidence) {
      setToast(`Understood faster than last time: ${pct(prev.confidence)} → ${pct(v.cand.confidence)}`);
    }
    finish({
      text: phraseText(v.cand, replyLang),
      icon: v.cand.icon,
      meaningEn: v.cand.meaningEn,
      learned: true,
      phraseId: v.cand.phraseId,
      texts: v.cand.texts,
    });
  };

  const onWrong = (v: Extract<View, { k: 'spoken' }>) => {
    clearConfirm();
    stopSpeaking();
    // Rejecting the raw transcript says nothing about any phrase: log it as a retry.
    void api
      .feedback({ utteranceId: v.res.utteranceId, phraseId: v.cand.phraseId, outcome: v.cand.asHeard ? 'retry' : 'rejected' })
      .catch(() => undefined);
    const rest = v.res.candidates.filter((c) => c !== v.cand);
    if (!rest.length) return toRetry(v.res);
    setHighlight(0);
    setView({ k: 'pick', res: v.res, cards: rest, afterReject: true });
  };

  const onNone = (v: Extract<View, { k: 'pick' }>) => {
    yesRec.cancel();
    if (!v.afterReject) void api.feedback({ utteranceId: v.res.utteranceId, phraseId: null, outcome: 'retry' }).catch(() => undefined);
    toRetry(v.res);
  };

  const submitCaregiver = (res: UnderstandResponse | null) => {
    const text = caregiverText.trim();
    if (!text) return;
    if (res)
      void api.feedback({ utteranceId: res.utteranceId, phraseId: null, outcome: 'picked', correctedText: text }).catch(() => undefined);
    void speak(text, replyLang, { volume: ttsVolume });
    finish({ text, icon: '💬', meaningEn: text, learned: Boolean(res) });
  };

  const noVoice = health && health.engines.tts === 'browser' && !voicesAvailable()[replyLang];

  return {
    appLang,
    autoPaused,
    careRec,
    caregiverText,
    choose,
    clearConfirm,
    confirmTimer,
    embedded,
    failures,
    finish,
    go,
    handle,
    health,
    highlight,
    highlightAtYes,
    highlightRef,
    listening,
    noVoice,
    noteDetection,
    onConfirm,
    onMic,
    onNone,
    onSaid,
    onWrong,
    outLang,
    pickKey,
    profile,
    rec,
    refreshPhrases,
    replyLang,
    ringMode,
    sessionId,
    setCaregiverText,
    setHighlight,
    setRecent,
    setToast,
    setView,
    settings,
    submitCaregiver,
    toRetry,
    toast,
    ttsVolume,
    uiLang,
    updateSettings,
    view,
    yesRec,
  };
}

type SpeakCtx = ReturnType<typeof useSpeak>;

const ringModeOf = (state: string, view: View['k']): RingMode =>
  state === 'armed' ? 'armed' : state === 'recording' ? 'recording' : state === 'processing' || view === 'thinking' ? 'busy' : 'ready';

/** Which parts of the Speak screen show for this view (pure, so the screen stays simple). */
function visibleParts(view: View, embedded: boolean, autoListen: boolean, noVoice: boolean) {
  const idle = view.k === 'idle';
  return {
    mic: idle || view.k === 'listening' || view.k === 'thinking' || view.k === 'done',
    autoListen: autoListen && !embedded && (idle || view.k === 'listening'),
    home: idle && !embedded,
    noVoice: noVoice && idle && !embedded,
  };
}

function SpeakHeader({ name, routine, profileId }: { name: string; routine: Profile['routine']; profileId: number }) {
  return (
    <>
      <EngineBanner />
      <header className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-5 pt-4">
        <div className="flex items-center gap-3">
          <img src="/icons/icon.svg" alt="" className="h-12 w-12 shrink-0 rounded-2xl" />
          <h1 className="min-w-0 flex-1 leading-tight">
            <span className="block text-[13px] font-medium uppercase tracking-[0.22em] opacity-60">Vispr Flow</span>
            <span className="font-display block text-[44px] leading-none [overflow-wrap:break-word]">{name}</span>
          </h1>
          <LangMenu />
        </div>
        <ContextChip routine={routine} profileId={profileId} />
      </header>
    </>
  );
}

/** The label inside the mic: tap to speak · waiting for voice · stop. */
function MicLabel({ state, listening, noisy, uiLang }: { state: string; listening: boolean; noisy: boolean; uiLang: Lang }) {
  if (state === 'armed') return <Bilingual k="waitingForVoice" lang={uiLang} />;
  if (listening) return <Bilingual k={noisy ? 'tapWhenDone' : 'stop'} lang={uiLang} />;
  return <Bilingual k="tapToSpeak" lang={uiLang} />;
}

/** What was just said, shown big after it was spoken (with a shortcut to Pain for "I am in pain"). */
function SaidCard({ said, embedded, uiLang, go }: { said: Said; embedded: boolean; uiLang: Lang; go: SpeakCtx['go'] }) {
  return (
    <div className="w-full animate-enter rounded-3xl bg-panel p-6 text-center">
      <div className="text-[64px]" aria-hidden>
        {said.icon}
      </div>
      <p className="text-[40px] font-extrabold leading-tight">{said.text}</p>
      {said.text !== said.meaningEn && <p className="text-[28px] opacity-80">{said.meaningEn}</p>}
      {said.learned && (
        <p className="mt-2 text-[28px] font-bold text-ok">
          <Bilingual k="learned" lang={uiLang} />
        </p>
      )}
      {!embedded && said.meaningEn === 'I am in pain' && (
        <BigButton variant="secondary" className="mt-3 w-full text-[24px]" onClick={() => go('pain')}>
          🤕 <Bilingual k="pain" lang={uiLang} /> →
        </BigButton>
      )}
    </div>
  );
}

function MicArea({ c }: { c: SpeakCtx }) {
  const { embedded, go, listening, onMic, rec, ringMode, uiLang, view } = c;
  return (
    <>
      <ListeningRing mode={ringMode} level={rec.level} onClick={onMic} disabled={rec.state === 'processing' || view.k === 'thinking'}>
        <MicLabel state={rec.state} listening={listening} noisy={rec.noisy} uiLang={uiLang} />
      </ListeningRing>
      <div className="min-h-[4em] text-center" aria-live="polite">
        {rec.state === 'recording' && (
          <Bilingual k={rec.silenceMs >= RECORDER.PAUSE_NOTICE_MS ? 'stillListening' : 'listening'} lang={uiLang} />
        )}
        {(view.k === 'thinking' || rec.state === 'processing') && (
          <div className="flex flex-col items-center gap-2">
            <span aria-hidden className="h-12 w-12 animate-spin rounded-full border-4 border-paper/30 border-t-accent" />
            <Bilingual k="understanding" lang={uiLang} />
            {view.k === 'thinking' && view.heard && <p className="text-[24px] italic opacity-50">“{view.heard}”</p>}
          </div>
        )}
        {view.k === 'idle' && view.note && <p>{view.note}</p>}
        {rec.error && <MicHelp error={rec.error} lang={uiLang} onRetry={onMic} onTiles={() => go('tiles')} />}
      </div>
      {view.k === 'done' && <SaidCard said={view.said} embedded={embedded} uiLang={uiLang} go={go} />}
    </>
  );
}

function SpokenView({ c, view }: { c: SpeakCtx; view: Extract<View, { k: 'spoken' }> }) {
  const { choose, clearConfirm, onConfirm, onWrong, replyLang, uiLang } = c;
  return (
    <div className="flex w-full animate-enter flex-col gap-5">
      <div className="rounded-3xl bg-panel p-6 text-center">
        <div className="text-[72px]" aria-hidden>
          {view.cand.icon}
        </div>
        {view.cand.asHeard && (
          <p className="text-[22px] font-semibold opacity-75">
            <Bilingual k="saidAsHeard" lang={uiLang} />
          </p>
        )}
        {view.cand.repairedFrom && (
          <div className="mb-2 flex flex-col items-center gap-1 text-[22px]" aria-label={`Heard ${view.cand.repairedFrom}`}>
            <p className="opacity-75 [overflow-wrap:break-word]">
              {t('heardLabel', uiLang)[0] ?? t('heardLabel', uiLang)[1]}: “{view.cand.repairedFrom}”
            </p>
            <p className="font-semibold opacity-90">
              ↓ {t('sayingLabel', uiLang)[0] ?? t('sayingLabel', uiLang)[1]}
              {view.cand.repairBy === 'ai' && <span className="opacity-70"> · AI</span>}
            </p>
          </div>
        )}
        <p className="text-[40px] font-extrabold leading-tight [overflow-wrap:break-word]" lang={view.cand.asHeard ? uiLang : replyLang}>
          {view.cand.asHeard ? view.cand.text : phraseText(view.cand, replyLang)}
        </p>
        {!view.cand.asHeard && !phraseText(view.cand, replyLang).startsWith(view.cand.meaningEn) && (
          <p className="text-[28px] opacity-80">{view.cand.meaningEn}</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <BigButton className="min-h-28 bg-ok text-[36px]" onClick={() => onConfirm(view)}>
          ✓ <Bilingual k="correct" lang={uiLang} />
        </BigButton>
        <BigButton variant="danger" className="min-h-28 text-[36px]" onClick={() => onWrong(view)}>
          ✗ <Bilingual k="wrong" lang={uiLang} />
        </BigButton>
      </div>
      {view.cand.asHeard && view.res.candidates.length > 1 && (
        <div className="flex flex-col gap-2">
          <p className="text-center text-[24px] opacity-80">
            <Bilingual k="orDidYouMean" lang={uiLang} />
          </p>
          <div className="grid grid-cols-2 gap-3">
            {view.res.candidates.slice(1).map((c, i) => (
              <CandidateCard
                key={c.phraseId ?? `alt-${i}`}
                item={c}
                lang={replyLang}
                compact
                onClick={() => {
                  clearConfirm();
                  choose(c, view.res, 'picked');
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PickView({ c, view }: { c: SpeakCtx; view: Extract<View, { k: 'pick' }> }) {
  const { choose, highlight, onNone, replyLang, uiLang, yesRec } = c;
  return (
    <div className="flex w-full animate-enter flex-col gap-4">
      <p className="text-center text-[32px] font-bold">
        <Bilingual k="didYouMean" lang={uiLang} />
      </p>
      {view.cards.map((c, i) => (
        <CandidateCard
          key={c.phraseId ?? `free-${i}`}
          item={c}
          lang={replyLang}
          highlighted={i === highlight}
          onClick={() => choose(c, view.res, 'picked')}
        />
      ))}
      <p className="text-center text-[24px] opacity-75">
        <Bilingual k="sayYes" lang={uiLang} />
        {yesRec.state === 'recording' && ' 🎤'}
      </p>
      <BigButton variant="secondary" onClick={() => onNone(view)}>
        <Bilingual k="noneOfThese" lang={uiLang} />
      </BigButton>
    </div>
  );
}

function RetryView({ c, view }: { c: SpeakCtx; view: Extract<View, { k: 'retry' }> }) {
  const { careRec, caregiverText, embedded, failures, go, onMic, setCaregiverText, submitCaregiver, uiLang } = c;
  return (
    <div className="flex w-full animate-enter flex-col gap-4">
      <p className="text-center text-[30px] font-bold">
        <Bilingual
          k={view.background ? 'background' : view.serverDown ? 'serverDown' : view.res?.heardText.trim() ? 'notKnownYet' : 'sayAgain'}
          lang={uiLang}
        />
      </p>
      {view.res?.heardText.trim() && (
        <p className="text-center text-[22px] italic opacity-70 [overflow-wrap:break-word]">
          Heard: “{view.res.heardText.length > 140 ? `${view.res.heardText.slice(0, 140)}…` : view.res.heardText}”
        </p>
      )}
      <BigButton className="min-h-28 text-[36px]" onClick={onMic}>
        🎤 <Bilingual k="tapToSpeak" lang={uiLang} />
      </BigButton>
      {failures.current >= 2 && (
        <div className="flex flex-col gap-3 rounded-3xl border-4 border-accent p-4">
          <label htmlFor="caregiver-text" className="text-[28px] font-bold">
            <Bilingual k="caregiverHelp" lang={uiLang} />
          </label>
          <input
            id="caregiver-text"
            value={caregiverText}
            onChange={(e) => setCaregiverText(e.target.value)}
            className="min-h-20 rounded-2xl border-2 border-paper/30 bg-white px-4 text-[30px] text-on-bright"
            placeholder="e.g. I want coffee"
          />
          <div className="grid grid-cols-2 gap-3">
            <BigButton
              variant={careRec.state === 'recording' ? 'danger' : 'secondary'}
              onClick={() => (careRec.state === 'recording' ? careRec.stop() : void careRec.start())}
              disabled={careRec.state === 'processing'}
            >
              🎤 {careRec.state === 'recording' ? <Bilingual k="stop" lang={uiLang} /> : <Bilingual k="speak" lang={uiLang} />}
            </BigButton>
            <BigButton disabled={!caregiverText.trim()} onClick={() => submitCaregiver(view.res)}>
              <Bilingual k="save" lang={uiLang} />
            </BigButton>
          </div>
        </div>
      )}
      {!embedded && (
        <BigButton variant="secondary" className="text-[26px]" onClick={() => go('tiles')}>
          🖼️ <Bilingual k="tiles" lang={uiLang} />
        </BigButton>
      )}
    </div>
  );
}

function AutoListenChip({ c }: { c: SpeakCtx }) {
  const { rec, uiLang, updateSettings } = c;
  return (
    <div className="flex w-full items-center gap-3 rounded-2xl bg-listen px-4 py-2 text-on-bright" role="status">
      <span aria-hidden className="text-[26px]">
        👂
      </span>
      <span className="min-w-0 flex-1 text-[22px] font-bold leading-tight">
        <Bilingual k="autoListenOn" lang={uiLang} />
      </span>
      <button
        type="button"
        onClick={() => {
          rec.cancel();
          updateSettings({ autoListen: false });
        }}
        className="min-h-14 shrink-0 rounded-xl border-2 border-on-bright/40 px-3 text-[20px] font-bold"
      >
        <Bilingual k="turnOff" lang={uiLang} />
      </button>
    </div>
  );
}

function HomeNav({ c }: { c: SpeakCtx }) {
  const { go, uiLang } = c;
  return (
    <nav className="mt-auto flex w-full flex-col gap-3" aria-label="More">
      <div className="grid grid-cols-3 gap-2 [&>button]:min-w-0 [&>button]:px-2">
        <BigButton variant="secondary" className="@container flex-col rounded-[2rem] text-[22px]" onClick={() => go('tiles')}>
          <span aria-hidden className="block text-[30px]">
            🔲
          </span>
          <span className="block text-[min(22px,15cqi)] leading-tight">
            <Bilingual k="tiles" lang={uiLang} />
          </span>
        </BigButton>
        <BigButton variant="secondary" className="@container flex-col rounded-[2rem] text-[22px]" onClick={() => go('conversation')}>
          <span aria-hidden className="block text-[30px]">
            📞
          </span>
          <span className="block text-[min(22px,15cqi)] leading-tight">
            <Bilingual k="conversation" lang={uiLang} />
          </span>
        </BigButton>
        <BigButton
          variant="danger"
          className="@container flex-col rounded-[2rem] text-[22px]"
          onClick={() => go('emergency', { source: 'sos' })}
        >
          <span aria-hidden className="block text-[30px]">
            🆘
          </span>
          <span className="block text-[min(22px,15cqi)] leading-tight">SOS</span>
        </BigButton>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-[20px]">
        <button type="button" className="min-h-12 underline-offset-4 opacity-85 hover:underline" onClick={() => go('train')}>
          🎓 {t('trainVoice', uiLang)[0] ?? t('trainVoice', uiLang)[1]}
        </button>
        <button type="button" className="min-h-12 underline-offset-4 opacity-85 hover:underline" onClick={() => go('progress')}>
          📈 {t('progress', uiLang)[0] ?? t('progress', uiLang)[1]}
        </button>
        <button type="button" className="min-h-12 underline-offset-4 opacity-85 hover:underline" onClick={() => go('settings')}>
          ⚙️ {t('settings', uiLang)[0] ?? t('settings', uiLang)[1]}
        </button>
      </div>
      <TrySaying />
    </nav>
  );
}

export default function Speak(props: SpeakProps = {}) {
  const c = useSpeak(props);
  const { embedded, listening, noVoice, profile, rec, setToast, settings, toast, uiLang, view } = c;
  if (!profile) return null;
  const show = visibleParts(view, embedded, settings.autoListen, Boolean(noVoice));
  return (
    <div className="flex min-h-full flex-col">
      {!embedded && <SpeakHeader name={profile.name} routine={profile.routine} profileId={profile.id} />}

      {rec.noisy && listening && (
        <div className="mx-5 mt-3 rounded-3xl bg-warn px-5 py-3 text-on-bright">
          <Bilingual k="tooNoisy" lang={uiLang} className="font-bold" />
        </div>
      )}

      <main className="@container mx-auto flex w-full max-w-3xl flex-1 flex-col items-center gap-5 px-5 py-5">
        {show.mic && <MicArea c={c} />}

        {view.k === 'spoken' && <SpokenView c={c} view={view} />}

        {view.k === 'pick' && <PickView c={c} view={view} />}

        {view.k === 'retry' && <RetryView c={c} view={view} />}

        {'res' in view && view.res && <ReasoningPanel res={view.res} lang={uiLang} open={settings.showReasoning} />}

        {show.autoListen && <AutoListenChip c={c} />}

        {show.home && <HomeNav c={c} />}
        {show.noVoice && (
          <p className="text-center text-[20px] opacity-70">
            <Bilingual k="noVoice" lang={uiLang} />
          </p>
        )}
      </main>
      <Toast text={toast} onDone={() => setToast(null)} />
    </div>
  );
}
