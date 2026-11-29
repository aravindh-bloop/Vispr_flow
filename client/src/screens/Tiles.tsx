/** Quick tiles: tap → spoken instantly in the reply language (on-device voice works offline). */
import { useEffect, useState } from 'react';
import type { Phrase } from '../api';
import { speak } from '../audio/tts';
import { Bilingual } from '../components/Bilingual';
import { BigButton } from '../components/BigButton';
import { phraseText } from '../components/CandidateCard';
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
        <TilesGrid phrases={phrases} lang={replyLang} uiLang={uiLang} onPick={pick} onSos={() => go('emergency', { source: 'sos' })} />
        <BigButton variant="secondary" className="mt-2" onClick={() => go('speak')}>
          🎤 {fatigue.resting() ? <Bilingual k="trySpeaking" lang={uiLang} /> : <Bilingual k="speak" lang={uiLang} />}
        </BigButton>
      </main>
    </div>
  );
}
