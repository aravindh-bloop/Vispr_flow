/**
 * Two-way conversation (doctor visit) and phone-call captions.
 *  - "Speaker talks": the full Speak flow (cards, confirm, learning), embedded; what's said becomes a speaker turn.
 *  - "Reply": the listener speaks normally → transcribed → shown large and read aloud slowly for the speaker
 *    (translated into the speaker's language when an AI decoder key is set; otherwise shown as heard).
 *  - Call mode: listens continuously to the other caller on speakerphone and captions each segment.
 * Every turn is saved, so Wispr Flow / the AI decoder get the conversation as context and questions boost yes/no.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Lang } from '../api';
import { useRecorder } from '../audio/recorder';
import { speak, stopSpeaking } from '../audio/tts';
import { Bilingual } from '../components/Bilingual';
import { BigButton } from '../components/BigButton';
import { EngineBanner } from '../components/EngineBanner';
import { LangToggle } from '../components/LangToggle';
import { MicHelp } from '../components/MicHelp';
import { Toast } from '../components/Toast';
import { buzz } from '../haptics';
import { LANG_NAMES, t } from '../i18n';
import { useApp } from '../state';
import Speak, { type Said } from './Speak';

/** Read listener replies slowly for the speaker (spec: rate 0.8). */
const REPLY_RATE = 0.8;
const VOLUME = { normal: 0.85, call: 1 } as const;

type ChatTurn = { key: string; role: 'speaker' | 'listener'; text: string; translation?: string | null; icon?: string | null; meaningEn?: string; pending?: boolean };

export default function Conversation() {
  const { profile, uiLang, replyLang, setReplyLang, sessionId, go, health } = useApp();
  const rec = useRecorder();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [speakerOpen, setSpeakerOpen] = useState(false);
  const [callMode, setCallMode] = useState(false);
  const [captioning, setCaptioning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const listEnd = useRef<HTMLDivElement | null>(null);
  const captioningRef = useRef(false);
  captioningRef.current = captioning;

  const listenerLang: Lang = replyLang; // the reply-language toggle is the listener's language
  const speakerLang: Lang = uiLang;
  const translationAvailable = health?.engines.decoder === 'hybrid';

  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView, which React would treat as a cleanup.
    listEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns]);

  const onSaid = useCallback(
    (said: Said) => {
      if (!profile) return;
      setSpeakerOpen(false);
      setTurns((t) => [...t, { key: `s${Date.now()}`, role: 'speaker', text: said.text, icon: said.icon, meaningEn: said.meaningEn }]);
      void api.turn({ sessionId, profileId: profile.id, role: 'speaker', text: said.meaningEn === said.text ? said.text : `${said.text} (${said.meaningEn})` }).catch(() => undefined);
      if (callMode) setTimeout(() => setCaptioning(true), 1500); // resume captions after our voice
    },
    [profile, sessionId, callMode],
  );

  // Listener speech → transcript → saved turn (+ translation) → read slowly (not in call mode: they hear the call).
  useEffect(() => {
    rec.onResult(async (r) => {
      if (!profile) return;
      if (r.speechDetected) {
        const key = `l${Date.now()}`;
        setTurns((t) => [...t, { key, role: 'listener', text: '…', pending: true }]);
        try {
          const stt = await api.transcribe({ audio: r.wav, profileId: profile.id, sessionId, lang: [listenerLang] });
          const text = stt.text.trim();
          if (!text) {
            setTurns((t) => t.filter((x) => x.key !== key));
          } else {
            const saved = await api.turn({ sessionId, profileId: profile.id, role: 'listener', text, lang: listenerLang, translateTo: speakerLang });
            setTurns((t) => t.map((x) => (x.key === key ? { key, role: 'listener', text, translation: saved.translation } : x)));
            if (!callMode) {
              const readText = saved.translation ?? text;
              await speak(readText, saved.translation ? speakerLang : listenerLang, { rate: REPLY_RATE, volume: VOLUME.normal });
            }
          }
        } catch {
          setTurns((t) => t.map((x) => (x.key === key ? { ...x, text: '(could not transcribe)', pending: false } : x)));
        }
      }
      // Call mode: keep captioning until switched off.
      if (captioningRef.current) void rec.start({ autoListen: true });
    });
  }, [rec, profile, sessionId, listenerLang, speakerLang, callMode]);

  // Call-mode captions: continuous auto-listen while on; stops while the speaker uses the mic.
  // Only in call mode — a normal Reply recording must not be touched by this.
  useEffect(() => {
    if (!callMode) return;
    if (captioning && !speakerOpen && rec.state === 'idle') void rec.start({ autoListen: true });
    if ((!captioning || speakerOpen) && (rec.state === 'armed' || rec.state === 'recording')) rec.cancel();
  }, [callMode, captioning, speakerOpen, rec, rec.state]);

  if (!profile) return null;

  const listening = rec.state === 'armed' || rec.state === 'recording';
  const onReply = () => {
    if (callMode) {
      setCaptioning((c) => !c);
      return;
    }
    if (listening) rec.stop();
    else {
      stopSpeaking();
      void rec.start();
    }
  };

  const share = async () => {
    const res = await api.transcript(sessionId).catch(() => null);
    const lines = (res?.turns ?? []).map((t) => `${t.role === 'speaker' ? profile.name : 'Listener'}: ${t.text}`);
    if (!lines.length) return;
    const text = `Vispr Flow conversation — ${new Date().toLocaleString()}\n\n${lines.join('\n')}`;
    try {
      if (navigator.share) await navigator.share({ title: 'Vispr Flow conversation', text });
      else {
        await navigator.clipboard.writeText(text);
        setToast('Transcript copied');
      }
    } catch {
      // user dismissed the share sheet
    }
  };

  return (
    // Fixed-height layout: header and footer stay put, the chat scrolls between them.
    <div className="flex h-[100dvh] flex-col overflow-x-hidden">
      <EngineBanner />
      <header className="flex shrink-0 flex-col gap-2 px-4 pt-3">
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 flex-1 text-[30px] font-extrabold leading-tight">
            <Bilingual k="conversation" lang={uiLang} />
          </h1>
          <BigButton variant="secondary" className="px-5 text-[24px]" onClick={() => go('speak')} aria-label="Back">
            ←
          </BigButton>
        </div>
        <LangToggle value={replyLang} onChange={setReplyLang} />
        <button
          type="button"
          role="switch"
          aria-checked={callMode}
          onClick={() => {
            buzz();
            setCallMode((c) => !c);
            setCaptioning(false);
          }}
          className={`min-h-20 rounded-3xl border-2 px-5 text-[28px] font-bold ${callMode ? 'border-accent bg-accent text-ink' : 'border-paper/40 bg-panel'}`}
        >
          📞 {t('callMode', uiLang)[0] ?? ''} {t('callMode', uiLang)[0] ? '· ' : ''}Call mode: {callMode ? 'ON' : 'off'}
        </button>
        {callMode && <p className="text-[20px] leading-snug opacity-90">{t('callNote', uiLang)[1]}</p>}
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" aria-live="polite">
        {turns.length === 0 && (
          <div className="m-auto flex flex-col gap-3 text-center opacity-75">
            <p>Tap “Speaker talks” or “Reply” to start.</p>
            {!translationAvailable && listenerLang !== speakerLang && (
              <p className="text-[22px]">
                The listener speaks {LANG_NAMES[listenerLang]}. Replies are shown as heard; add an AI decoder key to translate them into {LANG_NAMES[speakerLang]}.
              </p>
            )}
          </div>
        )}
        {rec.error && <MicHelp error={rec.error} lang={uiLang} onRetry={onReply} onTiles={() => go('tiles')} />}
        {turns.map((t) => (
          <div
            key={t.key}
            className={`max-w-[92%] rounded-3xl px-5 py-4 [overflow-wrap:break-word] ${t.role === 'speaker' ? 'self-end bg-accent text-ink' : 'self-start border-2 border-paper/30 bg-panel'}`}
          >
            <p className="text-[18px] font-bold uppercase opacity-70">{t.role === 'speaker' ? profile.name : 'Listener'}</p>
            {t.role === 'speaker' ? (
              <>
                <p className="text-[36px] font-extrabold leading-tight">{t.icon && <span aria-hidden>{t.icon} </span>}{t.text}</p>
                {t.meaningEn && t.meaningEn !== t.text && <p className="text-[24px]">{t.meaningEn}</p>}
              </>
            ) : (
              <>
                <p className="text-[36px] font-bold leading-tight">{t.translation ?? t.text}</p>
                {t.translation && <p className="text-[24px] opacity-80">{t.text}</p>}
              </>
            )}
          </div>
        ))}
        {turns.length > 0 && (
          <BigButton variant="secondary" className="mt-2 min-h-20 self-center px-6 text-[26px]" onClick={() => void share()} aria-label="Share transcript">
            📤 {t('shareTranscript', uiLang)[0] ? `${t('shareTranscript', uiLang)[0]} · ` : ''}Share transcript
          </BigButton>
        )}
        <div ref={listEnd} />
      </main>

      {speakerOpen && (
        <div className="max-h-[75dvh] shrink-0 overflow-y-auto border-t-4 border-accent bg-ink">
          <Speak embedded onSaid={onSaid} ttsVolume={callMode ? VOLUME.call : VOLUME.normal} />
          <div className="px-5 pb-4">
            <BigButton variant="secondary" className="w-full" onClick={() => setSpeakerOpen(false)}>
              <Bilingual k="back" lang={uiLang} />
            </BigButton>
          </div>
        </div>
      )}

      {!speakerOpen && (
        <footer className="shrink-0 px-4 pb-4 pt-2">
          <div className="grid grid-cols-2 gap-3 [&>button]:min-w-0 [&>button]:[overflow-wrap:break-word]">
            <BigButton className="min-h-24 px-2 text-[28px]" onClick={() => {
              setCaptioning(false);
              rec.cancel();
              setSpeakerOpen(true);
            }}>
              🗣️ <Bilingual k="speakerTalks" lang={uiLang} />
            </BigButton>
            <BigButton
              variant={listening || captioning ? 'danger' : 'secondary'}
              className="min-h-24 px-2 text-[28px]"
              disabled={rec.state === 'processing' && !callMode}
              onClick={onReply}
            >
              {listening || captioning ? (
                <span>
                  {captioning ? '⏹ ' : ''}
                  <Bilingual k={listening ? 'listening' : 'stop'} lang={uiLang} />
                </span>
              ) : (
                <span>
                  👂 <Bilingual k="reply" lang={uiLang} />
                </span>
              )}
            </BigButton>
          </div>
        </footer>
      )}
      <Toast text={toast} onDone={() => setToast(null)} />
    </div>
  );
}
