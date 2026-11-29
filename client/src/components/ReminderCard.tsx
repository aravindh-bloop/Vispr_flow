/**
 * Meal and medicine reminders from the speaker's routine. From the routine time until an hour after, a card asks
 * "Taken? / Later / Skip" (spoken once). Answers go to the care log (queued when offline); Later hides it 10 min.
 * Only works while the app is open — there are no background push notifications.
 */
import { useEffect, useState } from 'react';
import { api, type Lang, type RoutineItem } from '../api';
import { speak } from '../audio/tts';
import { localDate } from '../care';
import { buzz } from '../haptics';
import { say, t } from '../i18n';
import { sendOrQueue } from '../offline';
import { useApp } from '../state';

const WINDOW_MIN = 60;
const SNOOZE_MS = 10 * 60_000;

export function routineKey(r: RoutineItem): string {
  return `${r.type}|${(r.type === 'medicine' ? r.name : r.label) ?? r.type}|${r.time}`;
}
const nameOf = (r: RoutineItem) => (r.type === 'medicine' ? r.name : r.label) ?? (r.type === 'medicine' ? 'Medicine' : 'Meal');

type Answers = Record<string, string>;
const answersKey = (profileId: number, date: string) => `vf.care.${profileId}.${date}`;
const load = <T,>(k: string, fallback: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Items whose time has come (within the hour) and that aren't answered or snoozed. */
export function dueItems(routine: RoutineItem[], answers: Answers, snoozed: Record<string, number>, now: Date): RoutineItem[] {
  const m = now.getHours() * 60 + now.getMinutes();
  return routine
    .filter((r) => {
      const [h, mm] = r.time.split(':').map(Number);
      const since = m - (h * 60 + (mm || 0));
      const key = routineKey(r);
      return since >= 0 && since <= WINDOW_MIN && !(answers[key] === 'taken' || answers[key] === 'skipped') && !((snoozed[key] ?? 0) > now.getTime());
    })
    .sort((a, b) => (a.type === b.type ? a.time.localeCompare(b.time) : a.type === 'medicine' ? -1 : 1));
}

export function ReminderCard() {
  const { profile, uiLang, settings, online } = useApp();
  const [now, setNow] = useState(() => new Date());
  const date = localDate(now);
  const [answers, setAnswers] = useState<Answers>({});
  const [snoozed, setSnoozed] = useState<Record<string, number>>({});

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Local answers first (offline-safe), then merge the server's view of today.
  useEffect(() => {
    if (!profile) return;
    setAnswers(load(answersKey(profile.id, date), {}));
    setSnoozed(load(`vf.snooze.${profile.id}`, {}));
    if (!online) return;
    api
      .care(profile.id, date)
      .then((c) => {
        const server: Answers = {};
        for (const r of c.routine) if (r.status) server[r.key] = r.status;
        setAnswers((a) => {
          const merged = { ...server, ...a };
          localStorage.setItem(answersKey(profile.id, date), JSON.stringify(merged));
          return merged;
        });
      })
      .catch(() => undefined);
  }, [profile, date, online]);

  const due = profile && settings.reminders ? dueItems(profile.routine, answers, snoozed, now) : [];
  const item = due[0];
  const lang: Lang = uiLang;
  const text = item ? say(item.type === 'medicine' ? 'reminderMed' : 'reminderMeal', lang, { name: nameOf(item) }) : '';

  // Speak each reminder once per day.
  useEffect(() => {
    if (!item || !profile) return;
    const k = `vf.spoken.${profile.id}.${date}.${routineKey(item)}`;
    if (localStorage.getItem(k)) return;
    localStorage.setItem(k, '1');
    void speak(text, lang, { volume: 0.9 });
  }, [item, profile, date, text, lang]);

  if (!item || !profile) return null;
  const key = routineKey(item);

  const answer = (value: 'taken' | 'skipped' | 'snoozed') => {
    buzz();
    void sendOrQueue('/api/care/log', { profileId: profile.id, kind: 'routine', key, value, date });
    if (value === 'snoozed') {
      const next = { ...snoozed, [key]: Date.now() + SNOOZE_MS };
      localStorage.setItem(`vf.snooze.${profile.id}`, JSON.stringify(next));
      setSnoozed(next);
      return;
    }
    const next = { ...answers, [key]: value };
    localStorage.setItem(answersKey(profile.id, date), JSON.stringify(next));
    setAnswers(next);
  };

  const [native, english] = t(item.type === 'medicine' ? 'reminderMed' : 'reminderMeal', lang, { name: nameOf(item) });
  const label = (k: 'taken' | 'eaten' | 'later' | 'skip') => {
    const [n, e] = t(k, lang);
    return (
      <>
        {n && <span className="block text-[min(22px,14cqi)]" lang={lang}>{n}</span>}
        <span className={n ? 'block text-[min(18px,13cqi)] font-semibold opacity-80' : 'block'}>{e}</span>
      </>
    );
  };
  return (
    <aside role="alert" className="mx-3 mt-3 animate-enter rounded-3xl border-4 border-accent bg-panel p-4 shadow-xl sm:mx-auto sm:w-full sm:max-w-xl">
      <p className="text-[28px] font-extrabold leading-tight">
        <span aria-hidden>{item.type === 'medicine' ? '💊' : '🍚'} </span>
        {native ?? english}
        <span className="text-[20px] font-semibold opacity-70"> · {item.time}</span>
      </p>
      {native && <p className="text-[20px] opacity-80">{english}</p>}
      <div className="mt-3 grid grid-cols-3 gap-2 [&>button]:min-w-0">
        <button type="button" onClick={() => answer('taken')} className="@container min-h-20 rounded-2xl bg-ok px-1 text-[min(22px,15cqi)] font-bold text-on-bright">
          ✓ {label(item.type === 'medicine' ? 'taken' : 'eaten')}
        </button>
        <button type="button" onClick={() => answer('snoozed')} className="@container min-h-20 rounded-2xl border-2 border-paper/40 px-1 text-[min(22px,15cqi)] font-bold">
          ⏰ {label('later')}
        </button>
        <button type="button" onClick={() => answer('skipped')} className="@container min-h-20 rounded-2xl border-2 border-paper/40 px-1 text-[min(22px,15cqi)] font-bold">
          ✗ {label('skip')}
        </button>
      </div>
    </aside>
  );
}
