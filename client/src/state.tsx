/** App-wide state: server health (engines), current speaker profile, reply language and navigation. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Health, type Lang, type Phrase, type Profile } from './api';
import { setServerTts } from './audio/tts';
import { decideMode, LANG_POLICY, speechLang, type Detected, type UiMode } from './language';
import { setTanglish } from './i18n';
import { kv } from './idb';
import { asLang } from './i18n';
import { flushQueue, useOnline } from './offline';

export type Screen =
  | 'speak'
  | 'setup'
  | 'settings'
  | 'phrases'
  | 'tiles'
  | 'pain'
  | 'train'
  | 'triage'
  | 'conversation'
  | 'progress'
  | 'emergency'
  | 'dev-stt';

const PATHS: Record<Screen, string> = {
  speak: '/',
  setup: '/setup',
  settings: '/settings',
  phrases: '/phrases',
  tiles: '/tiles',
  pain: '/pain',
  train: '/train',
  triage: '/triage',
  conversation: '/conversation',
  progress: '/progress',
  emergency: '/emergency',
  'dev-stt': '/dev/stt',
};

/** Device-level preferences (not part of the speaker profile). */
export type Settings = {
  /** Start listening automatically when the speaker starts talking (no tap needed). */
  autoListen: boolean;
  /** Show the "How it decided" panel under results. */
  showReasoning: boolean;
  /** High-contrast dark (default) or light — light reads better outdoors and for some low-vision users. */
  theme: 'dark' | 'light';
  /** Whole-interface size: 1 = default (text ≥ 28 px), up to 1.3. */
  textScale: 1 | 1.15 | 1.3;
  /** Meal and medicine reminders from the routine (a card until answered). */
  reminders: boolean;
  /** Experimental: switch the app language from what is heard. Off by default — detection misreads accented Tamil. */
  autoLanguage: boolean;
};

/** Theme and size live on <html> so every screen (and the error fallback) follows them. */
export function applyLook(s: Pick<Settings, 'theme' | 'textScale'>): void {
  const root = document.documentElement;
  root.dataset.theme = s.theme;
  root.style.setProperty('zoom', String(s.textScale));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', s.theme === 'light' ? '#ffffff' : '#0b0f14');
}
const SETTINGS_KEY = 'vf.settings';
const DEFAULT_SETTINGS: Settings = {
  autoListen: false,
  showReasoning: false,
  theme: 'dark',
  textScale: 1,
  reminders: true,
  autoLanguage: false,
};
export function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
function screenFromPath(path: string): Screen {
  return (Object.entries(PATHS).find(([, p]) => p === path)?.[0] as Screen | undefined) ?? 'speak';
}

/** How often the engine banner re-reads /api/health. */
const HEALTH_REFRESH_MS = 30_000;
const PROFILE_KEY = 'vf.profileId';
const REPLY_KEY = 'vf.replyLang';
const MODE_KEY = 'vf.uiMode';
const PAUSE_KEY = 'vf.langPausedUntil';
const DETECT_KEY = 'vf.langDetections';
// IndexedDB keys: last good copy of the profile and phrase bank, for offline use.
const profileKey = (id: number) => `profile:${id}`;
const phrasesKey = (id: number) => `phrases:${id}`;

type AppState = {
  health: Health | null;
  healthFailed: boolean;
  profile: Profile | null;
  profileLoading: boolean;
  /** Speaker's own language: UI labels are shown in it + English. */
  uiLang: Lang;
  replyLang: Lang;
  /** Manual language choice (pauses auto-switching for 10 minutes). */
  setReplyLang: (l: Lang) => void;
  /** Display mode: ta / hi / en, or 'tg' = Tamil + English. Speech for 'tg' is Tamil. */
  uiMode: UiMode;
  setUiMode: (m: UiMode) => void;
  /** Feed each utterance's detected language; the app switches after 2 confident detections in a row. */
  noteDetection: (d: Detected) => void;
  /** Auto-switching is paused until this time (ms) after a manual choice. */
  langPausedUntil: number;
  setProfile: (p: Profile) => void;
  phrases: Phrase[];
  refreshPhrases: () => void;
  screen: Screen;
  go: (s: Screen, state?: unknown) => void;
  navState: unknown;
  sessionId: string;
  online: boolean;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Forget the current speaker on this device (after deleting them, or to set up someone new). */
  clearProfile: () => void;
};

const Ctx = createContext<AppState | null>(null);

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside AppProvider');
  return v;
}

function newSessionId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `s-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthFailed, setHealthFailed] = useState(false);
  const [profile, setProfileState] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [uiMode, setUiModeState] = useState<UiMode>(() => {
    const m = localStorage.getItem(MODE_KEY);
    return m === 'tg' ? 'tg' : asLang(m ?? localStorage.getItem(REPLY_KEY) ?? undefined);
  });
  const replyLang = speechLang(uiMode);
  setTanglish(uiMode === 'tg'); // label display follows the mode on this render
  const [langPausedUntil, setLangPausedUntil] = useState(() => Number(localStorage.getItem(PAUSE_KEY)) || 0);
  // Recent detections survive a reload (session only), so a streak isn't lost if the tab is reloaded.
  const detections = useRef<Detected[]>(
    (() => {
      try {
        return JSON.parse(sessionStorage.getItem(DETECT_KEY) ?? '[]') as Detected[];
      } catch {
        return [];
      }
    })(),
  );
  const applyMode = useCallback((m: UiMode) => {
    setUiModeState(m);
    localStorage.setItem(MODE_KEY, m);
    localStorage.setItem(REPLY_KEY, speechLang(m));
    detections.current = [];
    sessionStorage.removeItem(DETECT_KEY);
  }, []);
  const setReplyLangState = applyMode;
  const [phrases, setPhrases] = useState<Phrase[]>([]);
  const online = useOnline();
  const [screen, setScreen] = useState<Screen>(() => screenFromPath(window.location.pathname));
  const [navState, setNavState] = useState<unknown>(null);
  const [sessionId] = useState(newSessionId);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      applyLook(next);
      return next;
    });
  }, []);

  useEffect(() => {
    const load = () =>
      api
        .health()
        .then((h) => {
          setHealth(h);
          setHealthFailed(false);
          setServerTts(h.engines.tts !== 'browser');
        })
        .catch(() => setHealthFailed(true));
    void load();
    void flushQueue(); // anything queued while offline last time
    // Refresh so a cloud engine failing mid-session (and recovering) shows in the banner.
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, HEALTH_REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  // Restore the last speaker; no stored speaker → setup.
  useEffect(() => {
    const stored = Number(localStorage.getItem(PROFILE_KEY));
    if (!stored) {
      setProfileLoading(false);
      if (screenFromPath(window.location.pathname) === 'speak') setScreen('setup');
      return;
    }
    api
      .profile(stored)
      .then(({ profile }) => {
        setProfileState(profile);
        void kv.set(profileKey(profile.id), profile);
      })
      .catch(async (err: unknown) => {
        // Offline / server down: use the last good copy. Only a real "not found" sends us to setup.
        const cached = await kv.get<Profile>(profileKey(stored));
        if (cached && !(err instanceof Error && /no_profile/.test(err.message))) setProfileState(cached);
        else {
          localStorage.removeItem(PROFILE_KEY);
          setScreen('setup');
        }
      })
      .finally(() => setProfileLoading(false));
  }, []);

  const refreshPhrases = useCallback(() => {
    if (!profile) return;
    const id = profile.id;
    api
      .phrases(id)
      .then(({ phrases }) => {
        setPhrases(phrases);
        void kv.set(phrasesKey(id), phrases);
      })
      .catch(async () => setPhrases((await kv.get<Phrase[]>(phrasesKey(id))) ?? [])); // offline copy
  }, [profile]);
  useEffect(refreshPhrases, [refreshPhrases]);

  useEffect(() => {
    const onPop = () => setScreen(screenFromPath(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = useCallback((s: Screen, state?: unknown) => {
    setNavState(state ?? null);
    setScreen(s);
    if (window.location.pathname !== PATHS[s]) window.history.pushState(null, '', PATHS[s]);
  }, []);

  const setProfile = useCallback(
    (p: Profile) => {
      const switched = localStorage.getItem(PROFILE_KEY) !== String(p.id);
      localStorage.setItem(PROFILE_KEY, String(p.id));
      void kv.set(profileKey(p.id), p);
      setProfileState(p);
      // A different speaker: the app starts in *their* language (it is what Whisper listens for and what is spoken).
      if (switched || !localStorage.getItem(REPLY_KEY)) {
        const lang = asLang(p.languages[0]);
        setReplyLangState(lang);
        localStorage.setItem(REPLY_KEY, lang);
      }
    },
    [setReplyLangState],
  );

  const clearProfile = useCallback(() => {
    localStorage.removeItem(PROFILE_KEY);
    setProfileState(null);
    setPhrases([]);
  }, []);

  /** Manual choice from the language menu: pause auto-switching for 10 minutes. */
  const setUiMode = useCallback(
    (m: UiMode) => {
      applyMode(m);
      const until = Date.now() + LANG_POLICY.PAUSE_MS;
      setLangPausedUntil(until);
      localStorage.setItem(PAUSE_KEY, String(until));
    },
    [applyMode],
  );
  const setReplyLang = useCallback((l: Lang) => setUiMode(l), [setUiMode]);
  const noteDetection = useCallback(
    (d: Detected) => {
      detections.current = [...detections.current, d].slice(-LANG_POLICY.STREAK);
      sessionStorage.setItem(DETECT_KEY, JSON.stringify(detections.current));
      const next = decideMode(detections.current, uiMode, Date.now(), langPausedUntil);
      if (next) applyMode(next);
    },
    [uiMode, langPausedUntil, applyMode],
  );

  const value = useMemo<AppState>(
    () => ({
      health,
      healthFailed,
      profile,
      profileLoading,
      uiLang: replyLang,
      replyLang,
      setReplyLang,
      setProfile,
      uiMode,
      setUiMode,
      noteDetection,
      langPausedUntil,
      phrases,
      refreshPhrases,
      screen,
      go,
      navState,
      sessionId,
      online,
      settings,
      updateSettings,
      clearProfile,
    }),
    [
      health,
      healthFailed,
      profile,
      profileLoading,
      replyLang,
      setReplyLang,
      setProfile,
      uiMode,
      setUiMode,
      noteDetection,
      langPausedUntil,
      phrases,
      refreshPhrases,
      screen,
      go,
      navState,
      sessionId,
      online,
      settings,
      updateSettings,
      clearProfile,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
