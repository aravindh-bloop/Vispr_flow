/**
 * Caregiver-led, voice-first setup:
 *   intro → describe the speaker by voice (or type) → editable cards + read-back → save
 *   → record 10 starter phrases from the speaker (each becomes a confirmed variant) → Speak.
 */
import { useEffect, useState } from 'react';
import { api, type FamilyMember, type Lang, type Phrase, type Profile, type ProfileDraft, type RoutineItem } from '../api';
import { useRecorder } from '../audio/recorder';
import { speak, stopSpeaking } from '../audio/tts';
import { BigButton } from '../components/BigButton';
import { phraseText } from '../components/CandidateCard';
import { EngineBanner } from '../components/EngineBanner';
import { LangToggle } from '../components/LangToggle';
import { MicHelp } from '../components/MicHelp';
import { buzz } from '../haptics';
import { LANG_NAMES } from '../i18n';
import { useApp } from '../state';

const PROMPT = 'Tell me about the speaker. Say their name, family names, languages, and meal and medicine times.';
const EXAMPLE = '“His name is Murugan, wife Lakshmi, son Karthik, speaks Tamil and English, lunch at 1, BP tablet at 8.”';
const STARTERS = [
  'I want water',
  'I want food',
  'I need the toilet',
  'I am in pain',
  'I need my medicine',
  'Yes',
  'No',
  'I need help',
  'I am tired',
  'Thank you',
];
const ALL_LANGS: Lang[] = ['ta', 'en', 'hi'];

type Field = 'name' | 'family' | 'languages' | 'routine';

type Step =
  | { k: 'intro'; typing: boolean }
  | { k: 'busy'; label: string }
  | { k: 'review' }
  | { k: 'starters'; phrases: Phrase[]; i: number; heard?: string; error?: string };

const input = 'min-h-20 w-full rounded-2xl border-2 border-paper/30 bg-white px-4 text-[28px] text-on-bright';
const card = 'flex flex-col gap-3 rounded-3xl bg-panel p-5';

export default function Setup() {
  const { setProfile, go, profile: current, navState } = useApp();
  // Edit mode (from Settings): start on the review cards with the current speaker; save in place.
  const editing = (navState as { edit?: boolean } | null)?.edit === true && current ? current : null;
  const rec = useRecorder();
  const [step, setStep] = useState<Step>(editing ? { k: 'review' } : { k: 'intro', typing: false });
  const [caregiverLang, setCaregiverLang] = useState<Lang>('en');
  const [typed, setTyped] = useState('');
  const [draft, setDraft] = useState<ProfileDraft>(
    editing
      ? { name: editing.name, family: editing.family, languages: editing.languages, routine: editing.routine }
      : { name: null, family: [], languages: [], routine: [] },
  );
  const [saved, setSaved] = useState<Profile | null>(null);
  // First run (no speaker on this device yet): a welcome card before the form.
  const [welcome, setWelcome] = useState(!current && !editing);
  const [field, setField] = useState<Field | null>(null);
  const [fieldNote, setFieldNote] = useState<string | null>(null);
  const [caregiver, setCaregiver] = useState({ name: editing?.caregiverName ?? '', phone: editing?.caregiverPhone ?? '' });
  const [error, setError] = useState<string | null>(null);

  const parse = async (text: string) => {
    setStep({ k: 'busy', label: 'Reading what you said…' });
    try {
      const r = await api.parseProfile(text);
      setDraft(r.draft);
      setStep({ k: 'review' });
      void speak(r.readBack, 'en');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStep({ k: 'intro', typing: true });
    }
  };

  // Re-speak one field on the review cards: only that field is replaced by what's parsed.
  const fieldLabel: Record<Field, string> = {
    name: 'name',
    family: 'family names',
    languages: 'languages',
    routine: 'meal or medicine times',
  };
  const applyField = async (field: Field, text: string) => {
    const { draft: parsed } = await api.parseProfile(text);
    let patch: Partial<ProfileDraft> | null = null;
    if (field === 'name') {
      // A bare name ("Murugan") is fine too: strip lead-ins and take up to 3 words.
      const bare = text
        .replace(/^(his|her|the)?\s*(name\s*(is)?)\s*/i, '')
        .replace(/[.,!?]+$/g, '')
        .trim()
        .split(/\s+/)
        .slice(0, 3)
        .join(' ');
      const name = parsed.name ?? (bare ? bare[0].toUpperCase() + bare.slice(1) : null);
      if (name) patch = { name };
    } else if (parsed[field].length > 0) {
      patch = { [field]: parsed[field] } as Partial<ProfileDraft>;
    }
    const updated = patch !== null;
    if (patch) setDraft((d) => ({ ...d, ...patch }));
    setFieldNote(
      updated
        ? `Heard “${text}” — ${fieldLabel[field]} updated.`
        : `Heard “${text}”, but couldn't find ${fieldLabel[field]} in it. Please try again or type it.`,
    );
    void speak(updated ? `${fieldLabel[field]} updated` : `Sorry, I couldn't find the ${fieldLabel[field]}`, 'en');
  };

  // Caregiver description, a single field, or the speaker's starter phrase — one recorder, routed by step.
  useEffect(() => {
    rec.onResult(async (r) => {
      if (!r.speechDetected) {
        setError('No speech heard. Try again, or type instead.');
        setField(null);
        return;
      }
      if (step.k === 'review' && field) {
        const target = field;
        setField(null);
        setFieldNote('Listening back…');
        try {
          const stt = await api.transcribe({ audio: r.wav, lang: [caregiverLang] });
          await applyField(target, stt.text.trim());
        } catch (e) {
          setFieldNote(e instanceof Error ? e.message : String(e));
        }
        return;
      }
      if (step.k === 'starters') {
        const phrase = step.phrases[step.i];
        setStep({ ...step, heard: '…', error: undefined });
        try {
          const res = await api.recordStarter(phrase.id, r.wav);
          setStep({ ...step, heard: res.heardText || '(nothing heard)' });
        } catch (e) {
          setStep({ ...step, heard: undefined, error: e instanceof Error ? e.message : String(e) });
        }
        return;
      }
      setStep({ k: 'busy', label: 'Listening back…' });
      try {
        const stt = await api.transcribe({ audio: r.wav, lang: [caregiverLang] });
        setTyped(stt.text);
        await parse(stt.text);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStep({ k: 'intro', typing: true });
      }
    });
  });

  // Prompt the caregiver for each starter phrase.
  const starterIdx = step.k === 'starters' ? step.i : -1;
  useEffect(() => {
    if (step.k !== 'starters' || !saved) return;
    const p = step.phrases[step.i];
    if (p) void speak(`Ask ${saved.name} to say: ${p.meaningEn}`, 'en');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per phrase
  }, [starterIdx]);

  const listening = rec.state === 'recording' || rec.state === 'armed';
  const toggleRecord = () => {
    setError(null);
    if (listening) rec.stop();
    else void rec.start();
  };

  const loadDemo = async () => {
    setStep({ k: 'busy', label: 'Loading demo speaker…' });
    try {
      const { profile } = await api.demoProfile();
      setProfile(profile);
      go('speak');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStep({ k: 'intro', typing: false });
    }
  };

  const save = async () => {
    if (!draft.name?.trim()) {
      setError('Please add the speaker’s name.');
      return;
    }
    setStep({ k: 'busy', label: 'Saving…' });
    try {
      const languages = draft.languages.length ? draft.languages : ['en'];
      const { profile } = await api.saveProfile({
        ...(editing ? { id: editing.id, replyLang: editing.replyLang, region: editing.region } : {}),
        name: draft.name.trim(),
        family: draft.family.filter((f) => f.name.trim()),
        languages,
        routine: draft.routine,
        caregiverName: caregiver.name.trim() || draft.family[0]?.name || null,
        caregiverPhone: caregiver.phone.trim() || null,
      });
      if (editing) {
        setProfile(profile);
        go('settings');
        return;
      }
      setSaved(profile);
      setProfile(profile);
      const { phrases } = await api.phrases(profile.id);
      const starters = STARTERS.map((m) => phrases.find((p) => p.meaningEn === m)).filter((p): p is Phrase => Boolean(p));
      setStep({ k: 'starters', phrases: starters, i: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStep({ k: 'review' });
    }
  };

  const nextStarter = () => {
    if (step.k !== 'starters') return;
    if (step.i + 1 >= step.phrases.length) {
      stopSpeaking();
      void speak('All set. Tap and speak.', 'en');
      go('speak');
    } else setStep({ ...step, i: step.i + 1, heard: undefined, error: undefined });
  };

  /** 🎤 on a card: re-say just that field. (A plain function, not a component, so it isn't remounted each render.) */
  const fieldMic = (f: Field) => {
    const active = field === f && (rec.state === 'recording' || rec.state === 'armed');
    return (
      <BigButton
        variant={active ? 'danger' : 'secondary'}
        className="shrink-0 px-4 text-[22px]"
        disabled={rec.state === 'processing' || (field !== null && field !== f)}
        aria-label={`Say the ${fieldLabel[f]} again`}
        onClick={() => {
          setError(null);
          if (active) {
            rec.stop();
            return;
          }
          setField(f);
          setFieldNote(null);
          void rec.start();
        }}
      >
        {active ? '⏹ Done' : '🎤 Say'}
      </BigButton>
    );
  };

  // ---------- helpers for the editable cards ----------
  const setFamily = (i: number, patch: Partial<FamilyMember>) =>
    setDraft((d) => ({ ...d, family: d.family.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  const setRoutine = (i: number, patch: Partial<RoutineItem>) =>
    setDraft((d) => ({ ...d, routine: d.routine.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const toggleLang = (l: Lang) => {
    buzz();
    setDraft((d) => ({ ...d, languages: d.languages.includes(l) ? d.languages.filter((x) => x !== l) : [...d.languages, l] }));
  };

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-5 py-6">
        {!welcome && <h1 className="text-[36px] font-extrabold">{editing ? `Edit ${editing.name}` : 'Set up a speaker'}</h1>}
        {error && <p className="rounded-2xl bg-danger px-4 py-3 text-on-bright">{error}</p>}
        {rec.error && (
          <MicHelp
            error={rec.error}
            lang="en"
            onRetry={() => void rec.start()}
            onTiles={() => setStep({ k: 'intro', typing: true })}
            altLabel="⌨️ Type instead"
          />
        )}

        {step.k === 'intro' && welcome && (
          <section className="flex animate-enter flex-col gap-5">
            <div className="flex flex-col items-center gap-3 rounded-3xl bg-panel px-5 py-8 text-center">
              <img src="/icons/icon.svg" alt="" className="h-24 w-24 rounded-3xl" />
              <h1 className="text-[40px] font-extrabold leading-tight">Welcome to Vispr Flow</h1>
              <p className="text-[24px] opacity-85">
                For people whose speech is hard to understand. They speak; Vispr Flow works out what they mean and says it clearly — in
                Tamil, Hindi or English.
              </p>
            </div>
            <ol className="flex flex-col gap-3">
              {[
                ['🗣️', 'Describe the speaker', 'Name, family, languages, meal and medicine times — by voice or typing.'],
                ['🎓', 'Teach a few phrases', 'They say 10 everyday phrases; Vispr Flow learns their way of speaking.'],
                ['🎤', 'Tap and speak', 'It speaks for them, shows picture cards when unsure, and gets better every day.'],
              ].map(([icon, title, body], i) => (
                <li key={title} className="flex items-start gap-4 rounded-3xl bg-panel p-4">
                  <span aria-hidden className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-panel-2 text-[32px]">
                    {icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[26px] font-bold">
                      {i + 1}. {title}
                    </span>
                    <span className="block text-[20px] opacity-80">{body}</span>
                  </span>
                </li>
              ))}
            </ol>
            <BigButton className="min-h-28 text-[32px]" onClick={() => setWelcome(false)}>
              Set up a speaker
            </BigButton>
            <BigButton variant="secondary" onClick={() => void loadDemo()}>
              ▶ Try the demo speaker (Murugan)
            </BigButton>
            <p className="text-center text-[18px] opacity-60">
              No account needed. Works without internet keys; speech stays on this Vispr Flow server.
            </p>
          </section>
        )}

        {step.k === 'intro' && !welcome && (
          <>
            <p className="text-[30px] font-bold">{PROMPT}</p>
            <p className="text-[24px] opacity-75">For example: {EXAMPLE}</p>
            <div className="flex flex-col gap-2">
              <span className="text-[22px] opacity-80">I’ll be speaking in:</span>
              <LangToggle value={caregiverLang} onChange={setCaregiverLang} />
            </div>
            <BigButton
              variant={listening ? 'danger' : 'primary'}
              className="min-h-32 text-[36px]"
              disabled={rec.state === 'processing'}
              onClick={() => {
                // Say the prompt first, then listen, so the mic doesn't record the app's own voice.
                if (listening) toggleRecord();
                else void speak(PROMPT, 'en').then(toggleRecord);
              }}
            >
              {listening
                ? rec.silenceMs > 700
                  ? 'Still listening… tap when done'
                  : 'Listening… tap when done'
                : '🎤 Tap and describe the speaker'}
            </BigButton>
            {step.typing ? (
              <div className={card}>
                <label htmlFor="describe" className="text-[26px] font-bold">
                  Type it instead
                </label>
                <textarea
                  id="describe"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  rows={4}
                  className="rounded-2xl border-2 border-paper/30 bg-white p-4 text-[26px] text-on-bright"
                />
                <BigButton disabled={!typed.trim()} onClick={() => void parse(typed)}>
                  Read it
                </BigButton>
              </div>
            ) : (
              <BigButton variant="secondary" onClick={() => setStep({ k: 'intro', typing: true })}>
                ⌨️ Type instead
              </BigButton>
            )}
            <BigButton variant="secondary" className="border-accent" onClick={() => void loadDemo()}>
              ▶ Load demo speaker (Murugan)
            </BigButton>
            {current && (
              <BigButton variant="secondary" onClick={() => go('speak')}>
                ← Back to {current.name}
              </BigButton>
            )}
          </>
        )}

        {step.k === 'busy' && (
          <div className="flex flex-col items-center gap-4 py-10">
            <span aria-hidden className="h-14 w-14 animate-spin rounded-full border-4 border-paper/30 border-t-accent" />
            <p>{step.label}</p>
          </div>
        )}

        {step.k === 'review' && (
          <>
            <p className="text-[28px] font-bold">{editing ? 'Change anything below.' : 'Is this right? Fix anything below.'}</p>
            <p className="text-[20px] opacity-75">Type to fix a card, or tap 🎤 Say on a card to say just that part again.</p>
            {fieldNote && (
              <p className="rounded-2xl bg-panel p-3 text-[24px]" aria-live="polite">
                {fieldNote}
              </p>
            )}
            {typed && <p className="text-[22px] italic opacity-60">Heard: “{typed}”</p>}

            <section className={card}>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="name" className="text-[26px] font-bold">
                  Name
                </label>
                {fieldMic('name')}
              </div>
              <input id="name" className={input} value={draft.name ?? ''} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            </section>

            <section className={card}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[26px] font-bold">Family</h2>
                {fieldMic('family')}
              </div>
              {draft.family.map((f, i) => (
                <div key={i} className="flex flex-col gap-2 rounded-2xl border-2 border-paper/20 p-3">
                  <input
                    aria-label="Family member name"
                    placeholder="Name"
                    className={input}
                    value={f.name}
                    onChange={(e) => setFamily(i, { name: e.target.value })}
                  />
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <input
                      aria-label="Relation"
                      placeholder="Relation (wife, son…)"
                      className={`${input} min-w-0`}
                      value={f.relation}
                      onChange={(e) => setFamily(i, { relation: e.target.value })}
                    />
                    <BigButton
                      variant="secondary"
                      className="px-5"
                      aria-label={`Remove ${f.name}`}
                      onClick={() => setDraft({ ...draft, family: draft.family.filter((_, j) => j !== i) })}
                    >
                      ✗
                    </BigButton>
                  </div>
                </div>
              ))}
              <BigButton
                variant="secondary"
                onClick={() => setDraft({ ...draft, family: [...draft.family, { name: '', relation: 'family' }] })}
              >
                + Add family member
              </BigButton>
            </section>

            <section className={card}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="min-w-0 text-[26px] font-bold">
                  Languages{' '}
                  {draft.languages[0] && (
                    <span className="opacity-70">(main: {LANG_NAMES[draft.languages[0] as Lang] ?? draft.languages[0]})</span>
                  )}
                </h2>
                {fieldMic('languages')}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {ALL_LANGS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={draft.languages.includes(l)}
                    onClick={() => toggleLang(l)}
                    className={`min-h-20 min-w-0 rounded-2xl px-1 text-[24px] font-bold ${draft.languages.includes(l) ? 'bg-paper text-ink' : 'border-2 border-paper/40'}`}
                  >
                    {LANG_NAMES[l]}
                  </button>
                ))}
              </div>
            </section>

            <section className={card}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="min-w-0 text-[26px] font-bold">Meals and medicines</h2>
                {fieldMic('routine')}
              </div>
              {draft.routine.map((r, i) => (
                <div key={i} className="flex flex-col gap-2 rounded-2xl border-2 border-paper/20 p-3">
                  <div className="grid grid-cols-[auto_1fr] items-center gap-2">
                    <span aria-hidden className="text-[36px]">
                      {r.type === 'meal' ? '🍚' : '💊'}
                    </span>
                    <input
                      aria-label={r.type === 'meal' ? 'Meal' : 'Medicine'}
                      className={input}
                      value={(r.type === 'meal' ? r.label : r.name) ?? ''}
                      onChange={(e) => setRoutine(i, r.type === 'meal' ? { label: e.target.value } : { name: e.target.value })}
                    />
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <input
                      aria-label="Time"
                      type="time"
                      className={`${input} min-w-0`}
                      value={r.time}
                      onChange={(e) => setRoutine(i, { time: e.target.value })}
                    />
                    <BigButton
                      variant="secondary"
                      className="px-5"
                      aria-label="Remove"
                      onClick={() => setDraft({ ...draft, routine: draft.routine.filter((_, j) => j !== i) })}
                    >
                      ✗
                    </BigButton>
                  </div>
                </div>
              ))}
              <div className="grid grid-cols-2 gap-2">
                <BigButton
                  variant="secondary"
                  className="text-[26px]"
                  onClick={() => setDraft({ ...draft, routine: [...draft.routine, { type: 'meal', label: 'Lunch', time: '13:00' }] })}
                >
                  + Meal
                </BigButton>
                <BigButton
                  variant="secondary"
                  className="px-3 text-[26px]"
                  onClick={() => setDraft({ ...draft, routine: [...draft.routine, { type: 'medicine', name: 'Tablet', time: '08:00' }] })}
                >
                  + Medicine
                </BigButton>
              </div>
            </section>

            <section className={card}>
              <h2 className="text-[26px] font-bold">Emergency contact</h2>
              <p className="text-[20px] opacity-75">
                Who gets the alert when {draft.name || 'the speaker'} presses SOS or says an emergency word.
              </p>
              <label htmlFor="cg-name" className="text-[22px]">
                Name
              </label>
              <input
                id="cg-name"
                className={input}
                placeholder={draft.family[0]?.name ?? 'Caregiver'}
                value={caregiver.name}
                onChange={(e) => setCaregiver({ ...caregiver, name: e.target.value })}
              />
              <label htmlFor="cg-phone" className="text-[22px]">
                Phone (WhatsApp / SMS)
              </label>
              <input
                id="cg-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                className={input}
                placeholder="+91 98765 43210"
                value={caregiver.phone}
                onChange={(e) => setCaregiver({ ...caregiver, phone: e.target.value })}
              />
            </section>

            <BigButton className="min-h-28 bg-ok text-[34px]" onClick={() => void save()}>
              ✓ {editing ? 'Save changes' : 'Yes, save'}
            </BigButton>
            {editing ? (
              <BigButton variant="secondary" onClick={() => go('settings')}>
                Cancel
              </BigButton>
            ) : (
              <BigButton variant="secondary" onClick={() => setStep({ k: 'intro', typing: false })}>
                🎤 Say it again
              </BigButton>
            )}
          </>
        )}

        {step.k === 'starters' && saved && step.phrases[step.i] && (
          <>
            <p className="text-[24px] opacity-80">
              Teach Vispr Flow {saved.name}’s voice · {step.i + 1} / {step.phrases.length}
            </p>
            <div className={`${card} items-center text-center`}>
              <p className="text-[28px]">Ask {saved.name} to say:</p>
              <div className="text-[72px]" aria-hidden>
                {step.phrases[step.i].icon}
              </div>
              <p className="text-[40px] font-extrabold leading-tight">
                {phraseText(step.phrases[step.i], (saved.languages[0] as Lang) ?? 'en')}
              </p>
              <p className="text-[28px] opacity-80">{step.phrases[step.i].meaningEn}</p>
            </div>
            <BigButton
              variant={listening ? 'danger' : 'primary'}
              className="min-h-28 text-[34px]"
              disabled={rec.state === 'processing' || step.heard === '…'}
              onClick={toggleRecord}
            >
              {listening ? 'Listening… tap when done' : step.heard && step.heard !== '…' ? '🎤 Record again' : `🎤 Record ${saved.name}`}
            </BigButton>
            {step.heard && (
              <p className="text-center text-[28px]">
                {step.heard === '…' ? (
                  'Saving…'
                ) : (
                  <>
                    Heard: “{step.heard}” <span className="text-ok">✓ saved</span>
                  </>
                )}
              </p>
            )}
            {step.error && <p className="text-danger">{step.error}</p>}
            <div className="grid grid-cols-2 gap-3">
              <BigButton variant="secondary" onClick={nextStarter}>
                Skip
              </BigButton>
              <BigButton disabled={!step.heard || step.heard === '…'} onClick={nextStarter}>
                {step.i + 1 >= step.phrases.length ? 'Finish ✓' : 'Next →'}
              </BigButton>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
