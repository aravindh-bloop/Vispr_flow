/** Caregiver view of the care log: today's meals/medicines, 7-day medicine record, recent pain reports, share. */
import { useEffect, useState } from 'react';
import { api, type CareState, type DayStat } from '../api';
import { localDate, PAIN_AREAS } from '../care';
import { BigButton } from './BigButton';

const STATUS: Record<string, string> = { taken: '✓ done', skipped: '✗ skipped', snoozed: '⏰ later' };
const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short' });

export function CareToday({ profileId, today, onToast }: { profileId: number; today: DayStat | undefined; onToast: (t: string) => void }) {
  const [care, setCare] = useState<CareState | null>(null);
  const date = localDate();
  useEffect(() => {
    api
      .care(profileId, date)
      .then(setCare)
      .catch(() => setCare(null));
  }, [profileId, date]);

  const share = async () => {
    const r = await api.careSummary(profileId, date, today?.clarity ?? null, today?.attempts ?? 0).catch(() => null);
    if (!r) return;
    try {
      if (navigator.share) await navigator.share({ title: 'Vispr Flow — today', text: r.text });
      else {
        await navigator.clipboard.writeText(r.text);
        onToast('Summary copied');
      }
    } catch {
      // share sheet dismissed
    }
  };

  if (!care) return null;
  const hasMeds = care.adherence.some((d) => d.due > 0);
  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-panel p-5" aria-label="Care today">
      <h2 className="text-[28px] font-bold">Care today</h2>
      {care.routine.length === 0 ? (
        <p className="text-[22px] opacity-80">No meal or medicine times set. Add them in Settings → Edit.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {care.routine.map((r) => (
            <li key={r.key} className="flex items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-[22px]">
              <span aria-hidden>{r.type === 'medicine' ? '💊' : '🍚'}</span>
              <span className="min-w-0 flex-1 [overflow-wrap:break-word]">
                <b>{r.name}</b> · {r.time}
              </span>
              <span className={r.status === 'taken' ? 'font-bold' : 'opacity-70'}>{r.status ? STATUS[r.status] : 'not marked'}</span>
            </li>
          ))}
        </ul>
      )}

      {hasMeds && (
        <div>
          <h3 className="mb-2 text-[22px] font-semibold opacity-85">Medicines taken, last 7 days</h3>
          <table className="w-full table-fixed text-center text-[18px]">
            <thead>
              <tr>
                {care.adherence.map((d) => (
                  <th key={d.date} className="font-normal opacity-70">
                    {dayName(d.date)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {care.adherence.map((d) => (
                  <td key={d.date} className="py-1">
                    <span
                      className={`inline-flex min-w-10 justify-center rounded-xl px-1 py-1 font-bold ${d.taken >= d.due ? 'bg-ok text-on-bright' : 'bg-panel-2'}`}
                    >
                      {d.taken}/{d.due}
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <div>
        <h3 className="mb-2 text-[22px] font-semibold opacity-85">Pain reported</h3>
        {care.pain.length === 0 ? (
          <p className="text-[22px] opacity-80">None in the last 30 days.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-[22px]">
            {care.pain.map((p, i) => {
              const a = PAIN_AREAS.find((x) => x.id === p.area);
              return (
                <li key={i}>
                  {a?.icon} {a?.name.en ?? p.area}
                  {p.level !== null && <b> {p.level}/10</b>}
                  <span className="opacity-70">
                    {' '}
                    ·{' '}
                    {new Date(`${p.at.replace(' ', 'T')}Z`).toLocaleString(undefined, {
                      day: 'numeric',
                      month: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <BigButton variant="secondary" className="text-[24px]" onClick={() => void share()}>
        📤 Share today’s summary
      </BigButton>
    </section>
  );
}
