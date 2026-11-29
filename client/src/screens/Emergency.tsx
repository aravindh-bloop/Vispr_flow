/** Placeholder until Phase 5 (alert + 5 s cancel): shows the emergency clearly and says it aloud. */
import { useEffect } from 'react';
import type { UnderstandResponse } from '../api';
import { speak } from '../audio/tts';
import { Bilingual } from '../components/Bilingual';
import { BigButton } from '../components/BigButton';
import { phraseText } from '../components/CandidateCard';
import { useApp } from '../state';

export default function Emergency() {
  const { navState, replyLang, uiLang, go } = useApp();
  const res = (navState as { res?: UnderstandResponse } | null)?.res;
  const top = res?.candidates[0];
  const text = top ? phraseText(top, replyLang) : 'Emergency';

  useEffect(() => {
    void speak(text, replyLang);
  }, [text, replyLang]);

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-8 bg-danger px-6 py-10 text-center text-ink">
      <p className="text-[48px] font-extrabold">
        <Bilingual k="emergency" lang={uiLang} />
      </p>
      {top && (
        <>
          <div className="text-[96px]" aria-hidden>{top.icon}</div>
          <p className="text-[44px] font-extrabold leading-tight">{text}</p>
          {text !== top.meaningEn && <p className="text-[30px]">{top.meaningEn}</p>}
        </>
      )}
      {res?.heardText && <p className="text-[24px] opacity-80">Heard: “{res.heardText}”</p>}
      <BigButton variant="secondary" className="w-full max-w-md" onClick={() => go('speak')}>
        <Bilingual k="back" lang={uiLang} />
      </BigButton>
    </div>
  );
}
