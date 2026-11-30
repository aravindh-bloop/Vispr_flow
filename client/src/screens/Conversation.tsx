/**
 * Call (phone on speakerphone) or face-to-face talk — two controls only:
 *  - 🔊 Speaker (listening): captions what the other person says. Never read aloud.
 *  - 🎤 Reply: the speaker says it however it comes out → one clear sentence (phrase bank / everyday intents /
 *    repair / as heard) → spoken aloud at full volume in the other person's language → Speaker resumes by itself.
 * Every turn is saved, so the transcript can be shared and the decoder gets the conversation as context.
 */
import { useEffect, useRef, useState } from 'react';
import { api, type Lang, type UnderstandResponse } from '../api';
import { useRecorder } from '../audio/recorder';
import { speak, stopSpeaking } from '../audio/tts';
import { BigButton } from '../components/BigButton';
import { phraseText } from '../components/CandidateCard';
import { EngineBanner } from '../components/EngineBanner';
import { MicHelp } from '../components/MicHelp';
import { ScreenHeader } from '../components/ScreenHeader';
import { Toast } from '../components/Toast';
import { buzz } from '../haptics';
import { LANG_NAMES, t } from '../i18n';
import { useApp } from '../state';

type Turn = { key: string; who: 'them' | 'me'; text: string; heard?: string; translation?: string | null; pending?: boolean };

/** The sentence to say for a reply: the decoder's first answer, unless nothing usable was heard. */
function replyText(res: UnderstandResponse, lang: Lang): string | null {
  const c = res.candidates[0];
  if (!c || res.route === 'retry') return null;
  return c.asHeard ? c.text : phraseText(c, lang);
}

/** One caption (the other person) or one spoken reply (the speaker). */
function TurnBubble({ turn: x, speakerName }: { turn: Turn; speakerName: string }) {
  const mine = x.who === 'me';
  return (
    <div
      className={`max-w-[92%] rounded-3xl px-5 py-3 [overflow-wrap:break-word] ${mine ? 'self-end bg-saffron text-on-bright' : 'glass self-start'}`}
    >
      <p className="text-[16px] font-bold uppercase opacity-70">{mine ? speakerName : 'Them'}</p>
      <p className="text-[30px] font-bold leading-tight">{x.translation ?? x.text}</p>
      {x.translation && <p className="text-[20px] opacity-80">{x.text}</p>}
      {x.heard && <p className="text-[18px] opacity-70">Heard: “{x.heard}”</p>}
    </div>
  );
}

/** The small 🔊 Speaker switch and the other person's language. */
function CallControls(props: { speakerOn: boolean; onToggleSpeaker: () => void; theirLang: Lang; onTheirLang: (l: Lang) => void }) {
  const { speakerOn, theirLang } = props;
  const [speakerNative, speakerEn] = ['🔊 Speaker', speakerOn ? '(listening)' : '(off)'];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={speakerOn}
        onClick={props.onToggleSpeaker}
        className={`min-h-12 rounded-full border-2 px-4 text-[20px] font-bold ${speakerOn ? 'border-listen bg-listen text-on-bright' : 'border-paper/40'}`}
      >
        {speakerNative} <span className="font-normal">{speakerEn}</span>
      </button>
      <label className="flex items-center gap-1 text-[18px] opacity-85">
        They speak
        <select
          aria-label="They speak"
          value={theirLang}
          onChange={(e) => props.onTheirLang(e.target.value as Lang)}
          className="min-h-12 rounded-xl border-2 border-paper/30 bg-panel px-2 text-[18px] font-bold text-paper"
        >
          {(['ta', 'en', 'hi'] as Lang[]).map((l) => (
            <option key={l} value={l}>
              {LANG_NAMES[l]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** One big Reply button (Done while recording) and any "didn't catch that" note. */
function ReplyFooter(props: { note: string | null; replying: boolean; busy: boolean; processing: boolean; onReply: () => void }) {
  const { note, replying, busy, processing } = props;
  const label = replying ? '⏹ Done' : busy ? '…' : '🎤 Reply';
  return (
    <footer className="shrink-0 px-4 pb-4 pt-2">
      {note && <p className="mb-2 text-center text-[20px] opacity-85">{note}</p>}
      <BigButton
        variant={replying ? 'danger' : 'primary'}
        className="min-h-28 w-full text-[34px]"
        disabled={processing || (busy && !replying)}
        onClick={props.onReply}
      >
        {label}
      </BigButton>
    </footer>
  );
}

export default function Conversation() {
  const { profile, uiLang, sessionId, go, health } = useApp();
  const listen = useRecorder(); // the other person (speakerphone / in the room)
  const reply = useRecorder(); // the speaker
  const [turns, setTurns] = useState<Turn[]>([]);
  const [speakerOn, setSpeakerOn] = useState(false);
  const [theirLang, setTheirLang] = useState<Lang>(uiLang);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const speakerOnRef = useRef(false);
  speakerOnRef.current = speakerOn;
  const end = useRef<HTMLDivElement | null>(null);
  const translationAvailable = health?.engines.decoder === 'hybrid';

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns]);

  // 🔊 Speaker on: keep listening to the other person; each segment becomes a caption.
  useEffect(() => {
    if (speakerOn && !busy && reply.state === 'idle' && listen.state === 'idle') void listen.start({ autoListen: true });
    if ((!speakerOn || busy) && (listen.state === 'armed' || listen.state === 'recording')) listen.cancel();
  }, [speakerOn, busy, reply.state, listen, listen.state]);

  useEffect(() => {
    listen.onResult(async (r) => {
      if (!profile || !r.speechDetected) return;
      const key = `t${Date.now()}`;
      setTurns((x) => [...x, { key, who: 'them', text: '…', pending: true }]);
      try {
        const stt = await api.transcribe({ audio: r.wav, recordMs: r.durationMs, profileId: profile.id, sessionId, lang: [theirLang] });
        const text = stt.text.trim();
        if (!text) return setTurns((x) => x.filter((y) => y.key !== key));
        const lang = theirLang;
        const saved = await api.turn({ sessionId, profileId: profile.id, role: 'listener', text, lang, translateTo: uiLang });
        setTurns((x) => x.map((y) => (y.key === key ? { key, who: 'them', text, translation: saved.translation } : y)));
      } catch {
        setTurns((x) => x.filter((y) => y.key !== key));
      }
    });
  }, [listen, profile, sessionId, theirLang, uiLang]);

  // 🎤 Reply: speaker's words → one clear sentence → said aloud → Speaker resumes.
  useEffect(() => {
    reply.onResult(async (r) => {
      if (!profile) return;
      if (!r.speechDetected) {
        setBusy(false);
        return;
      }
      setNote(null);
      try {
        const stt = await api.transcribe({ audio: r.wav, recordMs: r.durationMs, profileId: profile.id, sessionId, lang: [uiLang] });
        const res = await api.understandText({
          text: stt.rawText ?? stt.text,
          profileId: profile.id,
          sessionId,
          sttEngine: stt.engine,
          replyLang: theirLang,
          spokenLang: uiLang,
        });
        if (res.emergency) {
          go('triage', { res });
          return;
        }
        const text = replyText(res, theirLang);
        if (!text) {
          // Shown, not spoken.
          setNote(t('notCaught', uiLang)[0] ?? t('notCaught', uiLang)[1]);
          return;
        }
        setTurns((x) => [...x, { key: `m${Date.now()}`, who: 'me', text, heard: stt.text !== text ? stt.text : undefined }]);
        void api.turn({ sessionId, profileId: profile.id, role: 'speaker', text }).catch(() => undefined);
        void api
          .feedback({ utteranceId: res.utteranceId, phraseId: res.candidates[0]?.phraseId ?? null, outcome: 'spoken_auto' })
          .catch(() => undefined);
        await speak(text, res.candidates[0]?.asHeard ? uiLang : theirLang, { volume: 1 });
      } catch {
        setNote(t('serverDown', uiLang)[0] ?? t('serverDown', uiLang)[1]);
      } finally {
        setBusy(false); // Speaker (if on) resumes listening
      }
    });
  }, [reply, profile, sessionId, theirLang, uiLang, go]);

  if (!profile) return null;

  const replying = reply.state === 'recording' || reply.state === 'armed';
  const micError = listen.error ?? reply.error;
  const onReply = () => {
    buzz();
    if (replying) {
      reply.stop();
      return;
    }
    stopSpeaking();
    setBusy(true);
    listen.cancel();
    void reply.start();
  };

  const share = async () => {
    const res = await api.transcript(sessionId).catch(() => null);
    const lines = (res?.turns ?? []).map((x) => `${x.role === 'speaker' ? profile.name : 'Them'}: ${x.text}`);
    if (!lines.length) return;
    const text = `Vispr Flow call — ${new Date().toLocaleString()}\n\n${lines.join('\n')}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Vispr Flow call', text });
      else {
        await navigator.clipboard.writeText(text);
        setToast('Transcript copied');
      }
    } catch {
      // share sheet dismissed
    }
  };

  return (
    <div className="flex h-[100dvh] flex-col overflow-x-hidden">
      <EngineBanner />
      <ScreenHeader title="conversation" lang={uiLang}>
        <CallControls
          speakerOn={speakerOn}
          onToggleSpeaker={() => {
            buzz();
            setSpeakerOn((v) => !v);
          }}
          theirLang={theirLang}
          onTheirLang={setTheirLang}
        />
      </ScreenHeader>

      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" aria-live="polite">
        {turns.length === 0 && (
          <p className="m-auto max-w-md text-center text-[22px] opacity-75">
            Put the phone on speaker and turn on 🔊 Speaker to see what they say. Tap Reply to answer.
            {!translationAvailable && theirLang !== uiLang ? ` Their words are shown as heard (an AI key adds translation).` : ''}
          </p>
        )}
        {micError && <MicHelp error={micError} lang={uiLang} onRetry={onReply} onTiles={() => go('tiles')} />}
        {turns.map((x) => (
          <TurnBubble key={x.key} turn={x} speakerName={profile.name} />
        ))}
        {turns.length > 0 && (
          <button type="button" className="min-h-12 self-center text-[20px] underline opacity-80" onClick={() => void share()}>
            📤 Share transcript
          </button>
        )}
        <div ref={end} />
      </main>

      <ReplyFooter note={note} replying={replying} busy={busy} processing={reply.state === 'processing'} onReply={onReply} />
      <Toast text={toast} onDone={() => setToast(null)} />
    </div>
  );
}
