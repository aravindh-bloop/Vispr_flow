/** Caregiver settings: speaker (edit / switch / add / delete), phrases, listening, voice check, about. */
import { useEffect, useState } from 'react';
import { api, type Health, type Lang, type Profile } from '../api';
import { loadVoices, speak, voicesAvailable } from '../audio/tts';
import { BigButton } from '../components/BigButton';
import { EngineBanner } from '../components/EngineBanner';
import { ScreenHeader } from '../components/ScreenHeader';
import { buzz } from '../haptics';
import { LANG_NAMES } from '../i18n';
import { useApp, type Screen, type Settings as AppSettings } from '../state';

const SAMPLE: Record<Lang, string> = { ta: 'தண்ணி வேணும்', hi: 'पानी चाहिए', en: 'I want water' };
const card = 'flex flex-col gap-3 rounded-3xl bg-panel p-5';

function Toggle({ label, help, on, onChange }: { label: string; help: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        buzz();
        onChange(!on);
      }}
      className={`flex min-h-20 w-full items-center gap-4 rounded-3xl border-2 px-5 py-3 text-left ${on ? 'border-accent bg-accent text-on-bright' : 'border-paper/40 bg-ink'}`}
    >
      <span className="flex-1">
        <span className="block text-[28px] font-bold">{label}</span>
        <span className="block text-[20px] opacity-80">{help}</span>
      </span>
      <span className="text-[28px] font-extrabold">{on ? 'ON' : 'OFF'}</span>
    </button>
  );
}

function LookSection({ settings, updateSettings }: { settings: AppSettings; updateSettings: (p: Partial<AppSettings>) => void }) {
  return (
    <section className={card} aria-label="Look">
      <h2 className="text-[28px] font-bold">Look</h2>
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-2">
        {(['dark', 'light'] as const).map((th) => (
          <button
            key={th}
            type="button"
            role="radio"
            aria-checked={settings.theme === th}
            onClick={() => {
              buzz();
              updateSettings({ theme: th });
            }}
            className={`min-h-20 rounded-2xl border-2 px-3 text-[26px] font-bold ${settings.theme === th ? 'border-accent bg-accent text-on-bright' : 'border-paper/40'}`}
          >
            {th === 'dark' ? '🌙 Dark' : '☀️ Light'}
          </button>
        ))}
      </div>
      <span className="text-[22px] opacity-80">Text size</span>
      <div role="radiogroup" aria-label="Text size" className="grid grid-cols-3 gap-2">
        {([1, 1.15, 1.3] as const).map((z, i) => (
          <button
            key={z}
            type="button"
            role="radio"
            aria-checked={settings.textScale === z}
            aria-label={['Normal', 'Large', 'Largest'][i]}
            onClick={() => {
              buzz();
              updateSettings({ textScale: z });
            }}
            className={`min-h-20 rounded-2xl border-2 font-bold ${settings.textScale === z ? 'border-accent bg-accent text-on-bright' : 'border-paper/40'}`}
            style={{ fontSize: `${22 + i * 6}px` }}
          >
            A{'+'.repeat(i)}
          </button>
        ))}
      </div>
    </section>
  );
}

function ListeningSection({ settings, updateSettings }: { settings: AppSettings; updateSettings: (p: Partial<AppSettings>) => void }) {
  return (
    <section className={card} aria-label="Listening">
      <h2 className="text-[28px] font-bold">Listening</h2>
      <Toggle
        label="Auto-listen"
        help="Start listening as soon as the speaker talks — no tap needed. Paused while resting."
        on={settings.autoListen}
        onChange={(v) => updateSettings({ autoListen: v })}
      />
      <Toggle
        label="Switch language automatically (experimental)"
        help="Change the app's language from what it hears. Off by default: speech detection often mistakes accented Tamil for English. The selector in the top-right corner always works."
        on={settings.autoLanguage}
        onChange={(v) => updateSettings({ autoLanguage: v })}
      />
      <Toggle
        label="Meal & medicine reminders"
        help="At each routine time, say it and ask “Taken? / Later / Skip”. Only while the app is open."
        on={settings.reminders}
        onChange={(v) => updateSettings({ reminders: v })}
      />
      <Toggle
        label="Show “How it decided”"
        help="Open the explanation under every result: what was heard, scores, learning."
        on={settings.showReasoning}
        onChange={(v) => updateSettings({ showReasoning: v })}
      />
    </section>
  );
}

function VoiceSection({ health, voices }: { health: Health | null; voices: Record<Lang, boolean> | null }) {
  return (
    <section className={card} aria-label="Voice">
      <h2 className="text-[28px] font-bold">Voice on this device</h2>
      {health?.engines.tts === 'sarvam' && (
        <p className="text-[22px]">Using the cloud voice (Sarvam); the built-in voices are the fallback.</p>
      )}
      {health?.engines.tts === 'piper' && (
        <p className="text-[22px]">Built-in voices (Piper, offline): Tamil, Hindi and English. No internet or key needed.</p>
      )}
      {(['ta', 'hi', 'en'] as Lang[]).map((l) => (
        <div key={l} className="flex items-center gap-3">
          <span className="min-w-0 flex-1 text-[24px]">
            {LANG_NAMES[l]} — {voiceStatus(health, voices, l)}
          </span>
          <BigButton variant="secondary" className="shrink-0 px-5 text-[24px]" onClick={() => void speak(SAMPLE[l], l)}>
            ▶ Test
          </BigButton>
        </div>
      ))}
      {health?.engines.tts === 'browser' && voices && !voices.ta && (
        <p className="text-[20px] opacity-80">
          To hear Tamil, install a Tamil text-to-speech voice in the phone’s settings (e.g. Google Text-to-speech → Tamil), or add a Sarvam
          key.
        </p>
      )}
    </section>
  );
}

function AboutSection({ health, go }: { health: Health | null; go: (s: Screen) => void }) {
  return (
    <section className={card} aria-label="About">
      <h2 className="text-[28px] font-bold">About</h2>
      <p className="text-[22px]">
        Speech: {health?.models?.stt ?? '…'} · Meaning: {health?.models?.decoder ?? '…'} · Voice: {health?.models?.tts ?? '…'} · Alerts:{' '}
        {health?.alerts === 'sms' ? 'SMS' : 'WhatsApp link'}
      </p>
      <p className="text-[20px] opacity-80">
        Privacy: with no cloud keys, speech is transcribed on this Vispr Flow server and nothing leaves it. Version {health?.version ?? '…'}
        .
      </p>
      <BigButton variant="secondary" className="text-[24px]" onClick={() => go('dev-stt')}>
        🔬 Speech test page
      </BigButton>
    </section>
  );
}

/** One voice line: the server voice, or whether this device has a browser voice for the language. */
function voiceStatus(health: Health | null, voices: Record<Lang, boolean> | null, l: Lang): string {
  if (health && health.engines.tts !== 'browser') return 'built-in voice ✓';
  if (voices === null) return 'checking…';
  return voices[l] ? 'voice available' : 'no voice installed';
}

export default function Settings() {
  const { profile, uiLang, go, setProfile, clearProfile, settings, updateSettings, health } = useApp();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [voices, setVoices] = useState<Record<Lang, boolean> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState<string | null>(null);

  useEffect(() => {
    api
      .profiles()
      .then((r) => setProfiles(r.profiles))
      .catch(() => undefined);
    void loadVoices().then(() => setVoices(voicesAvailable()));
  }, []);

  if (!profile) return null;

  const remove = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await api.deleteProfile(profile.id);
      clearProfile();
      go('setup');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const restore = async (file: File) => {
    setError(null);
    setRestored(null);
    try {
      const data: unknown = JSON.parse(await file.text());
      const r = await api.importProfile(data);
      setProfiles((ps) => [...ps, r.profile]);
      setRestored(`✓ Restored ${r.profile.name} as a new speaker. Switch to them above.`);
    } catch (e) {
      setError(e instanceof SyntaxError ? 'That file is not a Vispr Flow backup.' : e instanceof Error ? e.message : String(e));
    }
  };

  const others = profiles.filter((p) => p.id !== profile.id);
  const langNames = profile.languages.map((l) => LANG_NAMES[l as Lang] ?? l).join(', ');

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <ScreenHeader title="settings" lang={uiLang} subtitle={profile.name} />

      <main className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-5 py-5 [overflow-wrap:break-word]">
        {error && <p className="rounded-2xl bg-danger p-3 text-on-bright">{error}</p>}

        <section className={card} aria-label="Speaker">
          <h2 className="text-[28px] font-bold">Speaker: {profile.name}</h2>
          <p className="text-[22px] opacity-80">
            {langNames}
            {profile.family.length > 0 && ` · Family: ${profile.family.map((f) => f.name).join(', ')}`}
          </p>
          <p className="text-[22px] opacity-80">
            Emergency contact: {profile.caregiverName ?? 'not set'}
            {profile.caregiverPhone ? ` (${profile.caregiverPhone})` : ' — no phone number yet'}
          </p>
          <BigButton onClick={() => go('setup', { edit: true })}>✏️ Edit {profile.name}</BigButton>
          <BigButton variant="secondary" onClick={() => go('phrases')}>
            💬 Manage phrases
          </BigButton>
        </section>

        <section className={card} aria-label="Other speakers">
          <h2 className="text-[28px] font-bold">Speakers on this device</h2>
          {others.map((p) => (
            <BigButton
              key={p.id}
              variant="secondary"
              onClick={() => {
                setProfile(p);
                go('speak');
              }}
            >
              <span className="block">🔁 Switch to {p.name}</span>
              <span className="block text-[20px] font-normal opacity-80">
                {p.languages.map((l) => LANG_NAMES[l as Lang] ?? l).join(', ')}
                {p.caregiverName ? ` · ${p.caregiverName}` : ''}
                {p.createdAt
                  ? ` · set up ${new Date(`${p.createdAt.replace(' ', 'T')}Z`).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
                  : ''}
              </span>
            </BigButton>
          ))}
          <BigButton variant="secondary" onClick={() => go('setup', { fresh: true })}>
            ➕ Set up a new speaker
          </BigButton>
          <BigButton variant={confirmDelete ? 'danger' : 'secondary'} onClick={() => void remove()}>
            {confirmDelete ? `Tap again to delete ${profile.name} and everything learned` : `🗑 Delete ${profile.name}`}
          </BigButton>
          {confirmDelete && (
            <BigButton variant="secondary" onClick={() => setConfirmDelete(false)}>
              Keep {profile.name}
            </BigButton>
          )}
        </section>

        <LookSection settings={settings} updateSettings={updateSettings} />

        <ListeningSection settings={settings} updateSettings={updateSettings} />

        <VoiceSection health={health} voices={voices} />

        <section className={card} aria-label="Backup">
          <h2 className="text-[28px] font-bold">Backup</h2>
          <p className="text-[20px] opacity-80">
            Save {profile.name}’s phrases and everything learned about their speech to a file, to move to a new phone or keep safe.
            Restoring adds a new speaker; nothing is overwritten.
          </p>
          <a
            href={api.backupUrl(profile.id)}
            download
            className="flex min-h-20 items-center justify-center rounded-3xl bg-accent px-4 py-3 text-center text-[26px] font-bold text-on-bright"
          >
            ⬇️ Download backup
          </a>
          <label className="flex min-h-20 cursor-pointer items-center justify-center rounded-3xl border-2 border-paper/40 px-4 py-3 text-center text-[26px] font-bold focus-within:outline focus-within:outline-4 focus-within:outline-accent">
            ⬆️ Restore from a backup file
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void restore(f);
              }}
            />
          </label>
          {restored && <p className="text-[22px] font-bold">{restored}</p>}
        </section>

        <AboutSection health={health} go={go} />
      </main>
    </div>
  );
}
