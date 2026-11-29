/** Quick tiles: tap → spoken instantly in the reply language (on-device voice works offline). */
import { useEffect, useState } from 'react';
import { api, type Phrase } from '../api';
import { speak } from '../audio/tts';
import { Bilingual } from '../components/Bilingual';
import { BigButton } from '../components/BigButton';
import { CandidateCard, phraseText } from '../components/CandidateCard';
import { EngineBanner } from '../components/EngineBanner';
import { LangToggle } from '../components/LangToggle';
import { ScreenHeader } from '../components/ScreenHeader';
import { TilesGrid } from '../components/TilesGrid';
import { fatigue } from '../fatigue';
import { say } from '../i18n';
import { sendOrQueue } from '../offline';
import { useApp } from '../state';

export default function Tiles() {
  const { profile, phrases, replyLang, setReplyLang, uiLang, go, refreshPhrases, navState } = useApp();
  const [said, setSaid] = useState<Phrase | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [savedTyped, setSavedTyped] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const resting = (navState as { rest?: boolean } | null)?.rest === true;

  // Spoken softly, once, when the fatigue rule sends the speaker here.
  useEffect(() => {
    if (resting) void speak(say('restNow', uiLang), uiLang, { volume: 0.6 });
  }, [resting, uiLang]);

  if (!profile) return null;

  const pick = (p: Phrase) => {
    void speak(phraseText(p, replyLang), replyLang);
    setSaid(p);
    void sendOrQueue('/api/tile', { profileId: profile.id, phraseId: p.id }).then((r) => r.sent && refreshPhrases());
  };

  /** Typed text is spoken exactly as written, in the listener's language voice when the script matches. */
  const scriptLang = (text: string) => (/[\u0B80-\u0BFF]/.test(text) ? 'ta' : /[\u0900-\u097F]/.test(text) ? 'hi' : 'en');
  const sayTyped = () => {
    const text = typed.trim();
    if (!text) return;
    void speak(text, scriptLang(text));
    setSavedTyped(false);
  };
  const saveTyped = async () => {
    const text = typed.trim();
    const l = scriptLang(text);
    if (!text) return;
    await api.addPhrase({ profileId: profile.id, meaningEn: text, texts: l === 'en' ? {} : { [l]: text }, icon: '💬' }).catch(() => undefined);
    setSavedTyped(true);
    refreshPhrases();
  };
  const CATEGORY: Record<string, string> = {
    food: '🍚 Food & drink', medicine: '💊 Medicine', care: '🛁 Care', body: '🤕 Body', rest: '😴 Rest', social: '👪 People',
    answer: '✅ Answers', comfort: '🌡️ Comfort', emergency: '🆘 Emergency', custom: '💬 Your phrases',
  };
  const groups = [...new Set(phrases.map((p) => p.category ?? 'custom'))].map((c) => ({ c, items: phrases.filter((p) => (p.category ?? 'custom') === c) }));

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <ScreenHeader title="tiles" lang={uiLang} subtitle={profile.name}>
        <LangToggle value={replyLang} onChange={setReplyLang} />
      </ScreenHeader>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-5 py-4">
        {resting && (
          <div className="rounded-3xl bg-panel p-4 text-center text-[30px] font-bold">
            <Bilingual k="restNow" lang={uiLang} />
          </div>
        )}
        {said && (
          <div className="rounded-3xl bg-accent p-4 text-center text-on-bright" aria-live="polite">
            <span className="text-[48px]" aria-hidden>{said.icon}</span>
            <p className="text-[36px] font-extrabold leading-tight">{phraseText(said, replyLang)}</p>
          </div>
        )}
        {said?.meaningEn === 'I am in pain' && (
          <BigButton variant="secondary" onClick={() => go('pain')}>
            🤕 <Bilingual k="pain" lang={uiLang} /> →
          </BigButton>
        )}
        <TilesGrid phrases={phrases} lang={replyLang} uiLang={uiLang} onPick={pick} onSos={() => go('emergency', { source: 'sos' })} />

        <div className="grid grid-cols-2 gap-3 [&>button]:min-w-0">
          <BigButton variant="secondary" className="px-2 text-[24px]" onClick={() => go('pain')}>
            🤕 <Bilingual k="pain" lang={uiLang} />
          </BigButton>
          <BigButton variant={typing ? 'primary' : 'secondary'} className="px-2 text-[24px]" onClick={() => setTyping((v) => !v)} aria-expanded={typing}>
            ⌨️ <Bilingual k="typeToSpeak" lang={uiLang} />
          </BigButton>
        </div>

        {typing && (
          <section className="flex animate-enter flex-col gap-3 rounded-3xl bg-panel p-4">
            <label htmlFor="type-say" className="text-[22px] opacity-80">Type in any language — it is read out as written.</label>
            <textarea
              id="type-say"
              rows={2}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="rounded-2xl border-2 border-paper/30 bg-white p-4 text-[28px] text-on-bright"
            />
            <div className="grid grid-cols-2 gap-3 [&>button]:min-w-0">
              <BigButton className="px-2 text-[26px]" disabled={!typed.trim()} onClick={sayTyped}>🔊 Say it</BigButton>
              <BigButton variant="secondary" className="px-2 text-[22px]" disabled={!typed.trim() || savedTyped} onClick={() => void saveTyped()}>
                {savedTyped ? '✓ Saved' : '➕ Save as phrase'}
              </BigButton>
            </div>
          </section>
        )}

        <BigButton variant="secondary" className="text-[24px]" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
          📚 <Bilingual k="allPhrases" lang={uiLang} /> ({phrases.length}) {showAll ? '▲' : '▼'}
        </BigButton>
        {showAll &&
          groups.map((g) => (
            <section key={g.c} className="flex flex-col gap-2" aria-label={CATEGORY[g.c] ?? g.c}>
              <h2 className="text-[24px] font-bold opacity-85">{CATEGORY[g.c] ?? g.c}</h2>
              <div className="grid grid-cols-2 gap-3">
                {g.items.map((p) => (
                  <CandidateCard key={p.id} item={p} lang={replyLang} compact onClick={() => pick(p)} />
                ))}
              </div>
            </section>
          ))}
        <BigButton variant="secondary" className="mt-2" onClick={() => go('speak')}>
          🎤 {fatigue.resting() ? <Bilingual k="trySpeaking" lang={uiLang} /> : <Bilingual k="speak" lang={uiLang} />}
        </BigButton>
      </main>
    </div>
  );
}
