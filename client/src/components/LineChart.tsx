/**
 * Single-series line chart (plain SVG, no chart library).
 * Dataviz rules: one series → no legend (the title names it); 2 px line, ≥ 8 px markers, recessive grid;
 * hover/tap crosshair + tooltip; gaps where there is no data; a table view for screen readers / exact values.
 */
import { useEffect, useRef, useState } from 'react';

export type Point = { label: string; value: number | null; detail?: string };

const H = 240;
const PAD = { top: 16, right: 16, bottom: 44, left: 72 };
const pct = (v: number) => `${Math.round(v * 100)}%`;

export function LineChart({ points, title, xTicks }: { points: Point[]; title: string; xTicks?: number }) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const iw = w - PAD.left - PAD.right;
  const ih = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length <= 1 ? iw / 2 : (i / (points.length - 1)) * iw);
  const y = (v: number) => PAD.top + (1 - v) * ih;

  // Path with gaps for nulls.
  let d = '';
  let pen = false;
  points.forEach((p, i) => {
    if (p.value === null) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`;
    pen = true;
  });

  // ~120 px per date label at 22 px; narrow phones get first + last only, so labels never collide.
  const ticks = xTicks ?? Math.max(2, Math.min(5, Math.floor(iw / 120)));
  const tickIdx =
    points.length <= ticks
      ? points.map((_, i) => i)
      : Array.from({ length: ticks }, (_, k) => Math.round((k / (ticks - 1)) * (points.length - 1)));

  const onMove = (clientX: number) => {
    const rect = wrap.current?.getBoundingClientRect();
    if (!rect || !points.length) return;
    const rel = clientX - rect.left - PAD.left;
    const i = Math.round((rel / iw) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, i)));
  };

  const hp = hover !== null ? points[hover] : null;

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="text-[26px] font-bold">{title}</figcaption>
      <div
        ref={wrap}
        className="relative w-full touch-none select-none"
        onPointerMove={(e) => onMove(e.clientX)}
        onPointerDown={(e) => onMove(e.clientX)}
        onPointerLeave={() => setHover(null)}
      >
        <svg
          width={w}
          height={H}
          role="img"
          aria-label={`${title}. ${points.filter((p) => p.value !== null).length} data points; see table below.`}
        >
          {[0, 0.5, 1].map((g) => (
            <g key={g}>
              <line x1={PAD.left} x2={w - PAD.right} y1={y(g)} y2={y(g)} stroke="currentColor" strokeOpacity={0.15} strokeWidth={1} />
              <text x={PAD.left - 10} y={y(g)} dy="0.35em" textAnchor="end" fontSize={22} fill="currentColor" fillOpacity={0.7}>
                {pct(g)}
              </text>
            </g>
          ))}
          {tickIdx.map((i) => (
            <text
              key={i}
              x={x(i)}
              y={H - 12}
              textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
              fontSize={22}
              fill="currentColor"
              fillOpacity={0.7}
            >
              {points[i]?.label}
            </text>
          ))}
          <path d={d} fill="none" stroke="var(--color-series1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {points.map((p, i) =>
            p.value === null ? null : (
              <circle key={i} cx={x(i)} cy={y(p.value)} r={4} fill="var(--color-series1)" stroke="var(--color-ink)" strokeWidth={2} />
            ),
          )}
          {hover !== null && (
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={PAD.top}
              y2={PAD.top + ih}
              stroke="currentColor"
              strokeOpacity={0.4}
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          )}
          {hp && hp.value !== null && hover !== null && (
            <circle cx={x(hover)} cy={y(hp.value)} r={7} fill="var(--color-series1)" stroke="var(--color-paper)" strokeWidth={2} />
          )}
        </svg>
        {hp && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 rounded-2xl bg-paper px-3 py-2 text-[22px] text-ink shadow-xl"
            style={{ left: Math.min(Math.max(x(hover) - 90, 0), w - 180), width: 180 }}
          >
            <div className="font-bold">{hp.label}</div>
            <div>{hp.value === null ? 'No attempts' : pct(hp.value)}</div>
            {hp.detail && <div className="opacity-70">{hp.detail}</div>}
          </div>
        )}
      </div>
      <details className="text-[22px]">
        <summary className="min-h-12 cursor-pointer py-2 opacity-80">Show as table</summary>
        <div className="max-w-full overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr>
                <th className="py-1">When</th>
                <th>Value</th>
                <th>Detail</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={i} className="border-t border-paper/10">
                  <td className="py-1">{p.label}</td>
                  <td>{p.value === null ? '—' : pct(p.value)}</td>
                  <td className="opacity-70">{p.detail ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
