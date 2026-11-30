/**
 * Phrase bank management for the caregiver: add new phrases (e.g. "Hello", a grandchild's name), edit or delete
 * them, and "Teach": record how the speaker says a phrase so the decoder learns that form.
 */
import { useEffect, useState } from 'react';
import { api, type Lang, type Phrase } from '../api';
import { useRecorder } from '../audio/recorder';
import { BigButton } from '../components/BigButton';
import { EngineBanner } from '../components/EngineBanner';
import { ScreenHeader } from '../components/ScreenHeader';
import { MicHelp } from '../components/MicHelp';
import { buzz } from '../haptics';
import { LANG_NAMES } from '../i18n';
import { useApp } from '../state';

const ICONS = ['💬', '👋', '🙂', '😢', '☕', '🍵', '🍌', '🍞', '🚶', '🛁', '👓', '📱', '🎵', '🕌', '🛕', '⛪', '🙏', '❤️', '🏠', '👶'];
const input = 'min-h-20 w-full rounded-2xl border-2 border-paper/30 bg-white px-4 text-[26px] text-on-bright';

type Draft = { meaningEn: string; ta: string; hi: string; icon: string };
const EMPTY: Draft = { meaningEn: '', ta: '', hi: '', icon: '💬' };
const PLACEHOLDER = { ta: 'e.g. வணக்கம்', hi: 'e.g. नमस्ते' } as const;

function PhraseForm({
  value,
  onChange,
  nativeLang,
  aiTranslate,
}: {
  value: Draft;
  onChange: (d: Draft) => void;
  nativeLang: Lang;
  aiTranslate: boolean;
}) {
  // The speaker's own language first: that's the text the decoder matches their speech against.
  const order: ('ta' | 'hi')[] = nativeLang === 'hi' ? ['hi', 'ta'] : ['ta', 'hi'];
  return (
    <div className="flex flex-col gap-3">
      <label className="text-[22px]" htmlFor="pf-en">
        Meaning in English
      </label>
      <input
        id="pf-en"
        className={input}
        value={value.meaningEn}
        placeholder="e.g. Hello"
        onChange={(e) => onChange({ ...value, meaningEn: e.target.value })}
      />
      {order.map((l) => (
        <div key={l} className="flex flex-col gap-2">
          <label className="text-[22px]" htmlFor={`pf-${l}`}>
            In {LANG_NAMES[l]}
            {l === nativeLang ? ' (how they say it)' : ''}
          </label>
          <input
            id={`pf-${l}`}
            lang={l}
            className={input}
            value={value[l]}
            placeholder={PLACEHOLDER[l]}
            onChange={(e) => onChange({ ...value, [l]: e.target.value })}
          />
        </div>
      ))}
      <p className="text-[20px] opacity-75">
        {aiTranslate
          ? 'Leave a language blank and the AI decoder translates it from English (you can check and edit it).'
          : 'Leave a language blank to say the English meaning to listeners of that language (add an AI decoder key to translate automatically).'}
      </p>
      <span className="text-[22px]">Picture</span>
      <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Picture">
        {ICONS.map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={value.icon === i}
            onClick={() => {
              buzz();
              onChange({ ...value, icon: i });
            }}
            className={`min-h-20 rounded-2xl text-[36px] ${value.icon === i ? 'bg-accent' : 'bg-ink'}`}
          >
            {i}
          </button>
        ))}
      </div>
    </div>
  );
}

/** One saved phrase: its text, usage, and Teach / Edit / Delete. */
function PhraseRow(props: {
  p: Phrase;
  main: string;
  replyLang: string;
  heard?: string;
  isTeaching: boolean;
  recBusy: boolean;
  confirming: boolean;
  onTeach: () => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const { p, main, replyLang, heard, isTeaching, recBusy, confirming } = props;
  return (
    <section className={`flex flex-col gap-3 rounded-3xl bg-panel p-5 ${p.isEmergency ? 'border-2 border-danger' : ''}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="text-[44px]">
          {p.icon ?? '💬'}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[30px] font-bold leading-tight" lang={replyLang}>
            {main}
          </p>
          {main !== p.meaningEn && <p className="text-[22px] opacity-80">{p.meaningEn}</p>}
          <p className="text-[20px] opacity-60">
            used {p.useCount}× · {p.learnedVariants} learned form{p.learnedVariants === 1 ? '' : 's'}
            {p.isEmergency ? ' · emergency' : ''}
          </p>
        </div>
      </div>
      {heard && <p className="text-[22px]">{heard}</p>}
      <div className="grid grid-cols-2 gap-2">
        <BigButton
          variant={isTeaching ? 'danger' : 'secondary'}
          className="col-span-2 px-3 text-[24px]"
          disabled={recBusy}
          onClick={props.onTeach}
        >
          {isTeaching ? '⏹ Done' : '🎤 Teach: record how they say it'}
        </BigButton>
        <BigButton variant="secondary" className="px-3 text-[24px]" onClick={props.onEdit}>
          ✏️ Edit
        </BigButton>
        <BigButton variant={confirming ? 'danger' : 'secondary'} className="px-3 text-[24px]" onClick={props.onRemove}>
          {confirming ? 'Sure?' : '🗑 Delete'}
        </BigButton>
      </div>
    </section>
  );
}

export default function Phrases() {
  const { profile, phrases, refreshPhrases, go, replyLang, health, uiLang } = useApp();
  const aiTranslate = health?.engines.decoder === 'hybrid';
  const [notice, setNotice] = useState<string | null>(null);
  const rec = useRecorder();
  const [adding, setAdding] = useState<Draft | null>(null);
  const [editing, setEditing] = useState<{ id: number; draft: Draft } | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [teaching, setTeaching] = useState<number | null>(null);
  const [heard, setHeard] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const nativeLang = (profile?.languages[0] as Lang | undefined) ?? 'en';

  useEffect(() => {
    rec.onResult(async (r) => {
      const id = teaching;
      if (id === null) return;
      setTeaching(null);
      if (!r.speechDetected) {
        setHeard((h) => ({ ...h, [id]: '(nothing heard — try again)' }));
        return;
      }
      setHeard((h) => ({ ...h, [id]: '…' }));
      try {
        const res = await api.recordStarter(id, r.wav);
        setHeard((h) => ({ ...h, [id]: res.heardText ? `Heard “${res.heardText}” ✓ learned` : '(nothing heard — try again)' }));
        refreshPhrases();
      } catch (e) {
        setHeard((h) => ({ ...h, [id]: e instanceof Error ? e.message : String(e) }));
      }
    });
  }, [rec, teaching, refreshPhrases]);

  if (!profile) return null;

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      refreshPhrases();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const translatedNotice = (langs: string[]) =>
    setNotice(langs.length ? `${langs.map((l) => LANG_NAMES[l as Lang]).join(' and ')} added by AI translation — please check.` : null);

  const add = () =>
    adding?.meaningEn.trim() &&
    run(async () => {
      const r = await api.addPhrase({
        profileId: profile.id,
        meaningEn: adding.meaningEn.trim(),
        texts: { ta: adding.ta, hi: adding.hi },
        icon: adding.icon,
      });
      translatedNotice(r.translated);
      setAdding(null);
    });

  const save = () =>
    editing?.draft.meaningEn.trim() &&
    run(async () => {
      const r = await api.updatePhrase(editing.id, {
        meaningEn: editing.draft.meaningEn.trim(),
        texts: { ta: editing.draft.ta, hi: editing.draft.hi },
        icon: editing.draft.icon,
      });
      translatedNotice(r.translated);
      setEditing(null);
    });

  const remove = (id: number) => {
    if (confirmId !== id) return setConfirmId(id);
    setConfirmId(null);
    void run(() => api.deletePhrase(id));
  };

  const teach = (id: number) => {
    if (rec.state === 'recording' || rec.state === 'armed') {
      rec.stop();
      return;
    }
    setTeaching(id);
    setHeard((h) => ({ ...h, [id]: '' }));
    void rec.start();
  };

  const sorted = [...phrases].sort((a, b) => b.useCount - a.useCount || a.id - b.id);

  return (
    <div className="flex min-h-full flex-col">
      <EngineBanner />
      <ScreenHeader title="phrases" lang={uiLang} subtitle={`${profile.name} · ${phrases.length} phrases`} back="settings" />

      <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-5 py-5 [overflow-wrap:break-word]">
        {error && <p className="rounded-2xl bg-danger p-3 text-on-bright">{error}</p>}
        {notice && <p className="rounded-2xl bg-warn p-3 text-on-bright">{notice}</p>}
        {rec.error && <MicHelp error={rec.error} lang="en" onRetry={() => setTeaching(null)} onTiles={() => go('tiles')} />}

        {adding ? (
          <section className="flex flex-col gap-3 rounded-3xl border-4 border-accent bg-panel p-5">
            <h2 className="text-[28px] font-bold">New phrase</h2>
            <PhraseForm value={adding} onChange={setAdding} nativeLang={nativeLang} aiTranslate={aiTranslate} />
            <div className="grid grid-cols-2 gap-3">
              <BigButton variant="secondary" onClick={() => setAdding(null)}>
                Cancel
              </BigButton>
              <BigButton disabled={!adding.meaningEn.trim()} onClick={() => void add()}>
                ✓ Add
              </BigButton>
            </div>
          </section>
        ) : (
          <BigButton onClick={() => setAdding({ ...EMPTY })}>➕ Add a phrase</BigButton>
        )}

        {sorted.map((p: Phrase) => {
          const main = p.texts[replyLang] ?? p.texts[nativeLang] ?? p.meaningEn;
          const isTeaching = teaching === p.id && (rec.state === 'recording' || rec.state === 'armed');
          if (editing?.id === p.id) {
            return (
              <section key={p.id} className="flex flex-col gap-3 rounded-3xl border-4 border-accent bg-panel p-5">
                <PhraseForm
                  value={editing.draft}
                  onChange={(d) => setEditing({ id: p.id, draft: d })}
                  nativeLang={nativeLang}
                  aiTranslate={aiTranslate}
                />
                <div className="grid grid-cols-2 gap-3">
                  <BigButton variant="secondary" onClick={() => setEditing(null)}>
                    Cancel
                  </BigButton>
                  <BigButton disabled={!editing.draft.meaningEn.trim()} onClick={() => void save()}>
                    ✓ Save
                  </BigButton>
                </div>
              </section>
            );
          }
          return (
            <PhraseRow
              key={p.id}
              p={p}
              main={main}
              replyLang={replyLang}
              heard={heard[p.id]}
              isTeaching={isTeaching}
              recBusy={rec.state === 'processing'}
              confirming={confirmId === p.id}
              onTeach={() => teach(p.id)}
              onEdit={() =>
                setEditing({
                  id: p.id,
                  draft: { meaningEn: p.meaningEn, ta: p.texts.ta ?? '', hi: p.texts.hi ?? '', icon: p.icon ?? '💬' },
                })
              }
              onRemove={() => remove(p.id)}
            />
          );
        })}
      </main>
    </div>
  );
}
