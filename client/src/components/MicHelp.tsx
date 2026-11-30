/** Shown when the microphone can't be used: says why, how to fix it, and keeps Tiles one tap away. */
import { Bilingual } from './Bilingual';
import { BigButton } from './BigButton';
import type { Lang } from '../i18n';

export function micProblem(err: Error): 'blocked' | 'missing' | 'insecure' | 'other' {
  if (err.name === 'InsecureContextError' || err.name === 'SecurityError') return 'insecure';
  if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') return 'blocked';
  if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError' || err.name === 'NotReadableError') return 'missing';
  return 'other';
}

const HOW: Record<ReturnType<typeof micProblem>, string> = {
  blocked:
    'Tap the lock or settings icon next to the web address, set Microphone to “Allow”, then try again. On a phone you may also need to allow the browser to use the microphone in the phone’s settings.',
  missing: 'Plug in or turn on a microphone (or close other apps using it), then try again.',
  insecure: 'Open Vispr Flow at http://localhost:3000 on the computer running it, or use an https address (see README → “Using a phone”).',
  other: 'Check that no other app is using the microphone, then try again.',
};

/** `altLabel` replaces the Tiles button text where the fallback is something else (e.g. typing in Setup). */
export function MicHelp({
  error,
  lang,
  onRetry,
  onTiles,
  altLabel,
}: {
  error: Error;
  lang: Lang;
  onRetry: () => void;
  onTiles: () => void;
  altLabel?: string;
}) {
  const kind = micProblem(error);
  return (
    <div role="alert" className="flex w-full flex-col gap-4 rounded-3xl border-4 border-warn bg-panel p-5">
      <p className="text-[30px] font-bold">
        🎤 <Bilingual k={kind === 'insecure' ? 'micInsecure' : kind === 'missing' ? 'micMissing' : 'micBlocked'} lang={lang} />
      </p>
      <p className="text-[24px]">{HOW[kind]}</p>
      {kind === 'other' && <p className="text-[20px] opacity-70">{error.message}</p>}
      <div className="grid grid-cols-2 gap-3">
        <BigButton variant="secondary" onClick={onRetry}>
          <Bilingual k="tryAgain" lang={lang} />
        </BigButton>
        <BigButton onClick={onTiles}>
          {altLabel ?? (
            <>
              🔲 <Bilingual k="tiles" lang={lang} />
            </>
          )}
        </BigButton>
      </div>
    </div>
  );
}
