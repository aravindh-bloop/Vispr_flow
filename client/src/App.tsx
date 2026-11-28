import { BigButton } from './components/BigButton';
import { EngineBanner } from './components/EngineBanner';
import { t, type Lang } from './i18n';
import DevStt from './screens/DevStt';

export default function App() {
  if (window.location.pathname === '/dev/stt') return <DevStt />;

  const lang: Lang = 'ta'; // replaced by the speaker profile in Phase 3
  const [native, english] = t('speak', lang);

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <header className="px-6 pt-6">
        <h1 className="text-[40px] font-extrabold tracking-tight">Vispr Flow</h1>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 pb-10">
        <BigButton className="aspect-square w-full max-w-sm rounded-full text-[44px]" aria-label={english}>
          {native && <span className="block">{native}</span>}
          <span className="block">{english}</span>
        </BigButton>
      </main>
    </div>
  );
}
