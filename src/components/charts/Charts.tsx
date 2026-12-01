import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { formatCompact, formatRp } from '@/lib/money';

// ---------------------------------------------------------------------------
// Utilitas
// ---------------------------------------------------------------------------

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(ref.current);
    setW(Math.floor(ref.current.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Tick y yang "bulat": 0 / 250rb / 500rb ... */
function niceTicks(min: number, max: number, count = 4): number[] {
  if (max === min) max = min + 1;
  const span = max - min;
  const raw = span / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

/** Batang dengan ujung data membulat 4px, rata di baseline. */
function barPath(x: number, y: number, w: number, h: number, r = 4, roundTop = true) {
  if (h <= 0 || w <= 0) return '';
  const rr = roundTop ? Math.min(r, h, w / 2) : 0;
  return `M${x},${y + h}V${y + rr}Q${x},${y} ${x + rr},${y}H${x + w - rr}Q${x + w},${y} ${x + w},${y + rr}V${y + h}Z`;
}

export interface Series {
  key: string;
  name: string;
  color: string;
}

function Legend({ series, kind = 'rect' }: { series: Series[]; kind?: 'rect' | 'line' }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] font-medium text-ink-2">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          {kind === 'rect'
            ? <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
            : <span className="h-0.5 w-3.5 rounded-full" style={{ background: s.color }} />}
          {s.name}
        </li>
      ))}
    </ul>
  );
}

function Tooltip({ x, containerW, title, rows }: { x: number; containerW: number; title: string; rows: { name: string; value: string; color?: string }[] }) {
  const w = 176;
  const left = Math.max(0, Math.min(containerW - w, x - w / 2));
  return (
    <div
      className="pointer-events-none absolute top-0 z-10 rounded-xl border border-line bg-surface px-3 py-2 shadow-pop"
      style={{ left, width: w }}
      role="status"
    >
      <p className="text-[12px] font-medium text-ink-2">{title}</p>
      {rows.map((r) => (
        <p key={r.name} className="mt-1 flex items-center gap-2 text-[12px] text-ink-2">
          {r.color && <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: r.color }} />}
          <span className="tnum text-[13.5px] font-bold text-ink">{r.value}</span>
          <span className="truncate">{r.name}</span>
        </p>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Kartu grafik dengan tampilan tabel
// ---------------------------------------------------------------------------

export function ChartCard({
  title, sub, legend, children, table, className, action,
}: {
  title: string;
  sub?: ReactNode;
  legend?: ReactNode;
  children: ReactNode;
  table?: { head: string[]; rows: (string | number)[][] };
  className?: string;
  action?: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className={clsx('rounded-[24px] border border-line bg-surface p-5', className)}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-bold tracking-tight">{title}</h3>
          {sub && <p className="mt-0.5 text-[13px] text-ink-2">{sub}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {action}
          {table && (
            <button
              onClick={() => setShowTable((v) => !v)}
              className="rounded-lg px-2 py-1 text-[12.5px] font-semibold text-ink-2 hover:bg-surface-3 hover:text-ink"
              aria-pressed={showTable}
            >
              {showTable ? 'Grafik' : 'Tabel'}
            </button>
          )}
        </div>
      </div>
      {legend && <div className="mb-3">{legend}</div>}
      {showTable && table ? (
        <div className="max-h-72 overflow-auto rounded-xl border border-line">
          <table className="w-full text-left text-[13px]">
            <thead className="sticky top-0 bg-surface-2 text-ink-2">
              <tr>{table.head.map((h) => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i} className="border-t border-line">
                  {r.map((c, j) => <td key={j} className={clsx('px-3 py-2', j > 0 && 'tnum text-right')}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Diagram batang (grouped / stacked)
// ---------------------------------------------------------------------------

export function BarChart({
  data, series, mode = 'grouped', height = 220, ariaLabel, showLegend = true,
}: {
  data: { label: string; tooltipLabel?: string; values: number[] }[];
  series: Series[];
  mode?: 'grouped' | 'stacked';
  height?: number;
  ariaLabel: string;
  showLegend?: boolean;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const m = { top: 8, right: 4, bottom: 24, left: 46 };
  const innerW = Math.max(0, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;

  const max = useMemo(() => {
    const vals = data.map((d) => (mode === 'stacked' ? d.values.reduce((a, b) => a + b, 0) : Math.max(0, ...d.values)));
    return Math.max(1, ...vals);
  }, [data, mode]);
  const ticks = niceTicks(0, max);
  const top = ticks[ticks.length - 1];
  const y = (v: number) => m.top + innerH - (v / top) * innerH;
  const band = data.length ? innerW / data.length : 0;
  const k = series.length;
  const gap = 2;
  const barW = mode === 'grouped' ? Math.max(2, Math.min(24, (band * 0.72 - (k - 1) * gap) / k)) : Math.max(3, Math.min(24, band * 0.62));
  const groupW = mode === 'grouped' ? k * barW + (k - 1) * gap : barW;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(innerW / 46))));

  return (
    <div>
      {showLegend && series.length > 1 && <div className="mb-3"><Legend series={series} /></div>}
      <div ref={ref} className="relative" onPointerLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={ariaLabel} className="block overflow-visible">
            {ticks.map((t, i) => (
              <g key={`${i}-${t}`}>
                <line x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} stroke="var(--grid)" strokeWidth={1} />
                <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--ink-3)] text-[10.5px] tnum">{formatCompact(t)}</text>
              </g>
            ))}
            {data.map((d, i) => {
              const bx = m.left + i * band;
              const gx = bx + (band - groupW) / 2;
              return (
                <g key={i}>
                  {active === i && <rect x={bx + 1} y={m.top} width={band - 2} height={innerH} rx={6} fill="var(--surface-3)" opacity={0.7} />}
                  {mode === 'grouped'
                    ? d.values.map((v, j) => (
                        <path key={j} d={barPath(gx + j * (barW + gap), y(v), barW, m.top + innerH - y(v))} fill={series[j].color} />
                      ))
                    : (() => {
                        let acc = 0;
                        const lastIdx = d.values.map((v, j) => (v > 0 ? j : -1)).filter((j) => j >= 0).pop();
                        return d.values.map((v, j) => {
                          if (v <= 0) return null;
                          const y0 = y(acc);
                          acc += v;
                          const y1 = y(acc);
                          const h = y0 - y1 - (j === lastIdx ? 0 : gap);
                          return <path key={j} d={barPath(gx, y1 + (j === lastIdx ? 0 : gap), barW, Math.max(0, h - (j === lastIdx ? 0 : 0)), 4, j === lastIdx)} fill={series[j].color} />;
                        });
                      })()}
                  {i % labelEvery === 0 && (
                    <text x={bx + band / 2} y={height - 6} textAnchor="middle" className="fill-[var(--ink-3)] text-[10.5px]">{d.label}</text>
                  )}
                  <rect
                    x={bx} y={m.top} width={band} height={innerH + m.bottom} fill="transparent"
                    tabIndex={0}
                    aria-label={`${d.tooltipLabel ?? d.label}: ${series.map((s, j) => `${s.name} ${formatRp(d.values[j])}`).join(', ')}`}
                    onPointerEnter={() => setActive(i)}
                    onPointerDown={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    style={{ outline: 'none' }}
                  />
                </g>
              );
            })}
            <line x1={m.left} x2={width - m.right} y1={y(0)} y2={y(0)} stroke="var(--line-2)" strokeWidth={1} />
          </svg>
        )}
        {active !== null && data[active] && (
          <Tooltip
            x={m.left + active * band + band / 2}
            containerW={width}
            title={data[active].tooltipLabel ?? data[active].label}
            rows={series.map((s, j) => ({ name: s.name, value: formatRp(data[active].values[j]), color: s.color }))}
          />
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Diagram garis (saldo)
// ---------------------------------------------------------------------------

export function LineChart({
  data, color = 'var(--brand)', height = 220, ariaLabel, name,
}: {
  data: { label: string; tooltipLabel?: string; value: number }[];
  color?: string;
  height?: number;
  ariaLabel: string;
  name: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const m = { top: 12, right: 12, bottom: 24, left: 46 };
  const innerW = Math.max(0, width - m.left - m.right);
  const innerH = height - m.top - m.bottom;
  const values = data.map((d) => d.value);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(1, ...values));
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const x = (i: number) => m.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => m.top + innerH - ((v - lo) / (hi - lo || 1)) * innerH;
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.value)}`).join('');
  const base = y(Math.max(lo, 0));
  const area = data.length ? `${line}L${x(data.length - 1)},${base}L${x(0)},${base}Z` : '';
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(1, Math.floor(innerW / 52))));
  const last = data.length - 1;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - r.left - m.left;
    const i = Math.round((px / (innerW || 1)) * (data.length - 1));
    setActive(Math.max(0, Math.min(data.length - 1, i)));
  };

  return (
    <div ref={ref} className="relative" onPointerLeave={() => setActive(null)}>
      {width > 0 && (
        <svg
          width={width} height={height} role="img" aria-label={ariaLabel} className="block touch-pan-y overflow-visible"
          onPointerMove={onMove} onPointerDown={onMove}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setActive((a) => Math.min(last, (a ?? -1) + 1));
            if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? last + 1) - 1));
          }}
          onBlur={() => setActive(null)}
        >
          {ticks.map((t, i) => (
            <g key={`${i}-${t}`}>
              <line x1={m.left} x2={width - m.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--line-2)' : 'var(--grid)'} strokeWidth={1} />
              <text x={m.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-[var(--ink-3)] text-[10.5px] tnum">{formatCompact(t)}</text>
            </g>
          ))}
          <path d={area} fill={color} opacity={0.1} />
          <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {data.map((d, i) => i % labelEvery === 0 && (
            <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="fill-[var(--ink-3)] text-[10.5px]">{d.label}</text>
          ))}
          {last >= 0 && active === null && (
            <>
              <circle cx={x(last)} cy={y(data[last].value)} r={4} fill={color} stroke="var(--surface)" strokeWidth={2} />
            </>
          )}
          {active !== null && (
            <>
              <line x1={x(active)} x2={x(active)} y1={m.top} y2={m.top + innerH} stroke="var(--ink-3)" strokeWidth={1} />
              <circle cx={x(active)} cy={y(data[active].value)} r={5} fill={color} stroke="var(--surface)" strokeWidth={2} />
            </>
          )}
        </svg>
      )}
      {active !== null && data[active] && (
        <Tooltip x={x(active)} containerW={width} title={data[active].tooltipLabel ?? data[active].label} rows={[{ name, value: formatRp(data[active].value), color }]} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Batang horizontal (kategori)
// ---------------------------------------------------------------------------

export function HBarList({
  items, max: maxItems = 6, onSelect,
}: {
  items: { id: string; name: string; icon?: string | null; color: string; amount: number; share: number; count?: number }[];
  max?: number;
  onSelect?: (id: string) => void;
}) {
  const shown = items.slice(0, maxItems);
  const rest = items.slice(maxItems);
  const rows = rest.length
    ? [...shown, { id: '__other', name: 'Lainnya', icon: '…', color: 'var(--c-other)', amount: rest.reduce((s, r) => s + r.amount, 0), share: rest.reduce((s, r) => s + r.share, 0), count: rest.reduce((s, r) => s + (r.count ?? 0), 0) }]
    : shown;
  const top = Math.max(1, ...rows.map((r) => r.amount));
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => (
        <li key={r.id}>
          <button
            type="button"
            disabled={!onSelect || r.id === '__other'}
            onClick={() => onSelect?.(r.id)}
            className="block w-full text-left disabled:cursor-default"
            aria-label={`${r.name}: ${formatRp(r.amount)}, ${Math.round(r.share)}%`}
          >
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13.5px]">
              <span className="flex min-w-0 items-center gap-2 font-semibold">
                {r.icon && <span aria-hidden className="text-[15px]">{r.icon}</span>}
                <span className="truncate">{r.name}</span>
                {r.count !== undefined && <span className="shrink-0 text-[12px] font-medium text-ink-3">{r.count}×</span>}
              </span>
              <span className="shrink-0 tnum font-bold">
                {formatRp(r.amount)} <span className="ml-1 text-[12px] font-medium text-ink-3">{Math.round(r.share)}%</span>
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-surface-3">
              <div className="h-2 rounded-full transition-[width] duration-500" style={{ width: `${Math.max(1.5, (r.amount / top) * 100)}%`, background: r.color }} />
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Bar tersegmentasi: kebutuhan vs keinginan
// ---------------------------------------------------------------------------

export function SplitBar({
  parts, tall = true, showLegend = true,
}: {
  parts: { key: string; name: string; value: number; color: string; textOn?: 'light' | 'dark' }[];
  tall?: boolean;
  showLegend?: boolean;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const visible = parts.filter((p) => p.value > 0);
  return (
    <div>
      <div
        className={clsx('flex w-full gap-[2px] overflow-hidden', tall ? 'h-7 rounded-[6px]' : 'h-2 rounded-full')}
        role="img"
        aria-label={parts.map((p) => `${p.name} ${formatRp(p.value)} (${total ? Math.round((p.value / total) * 100) : 0}%)`).join(', ')}
      >
        {total === 0 && <div className="h-full w-full bg-surface-3" />}
        {visible.map((p) => {
          const pct = (p.value / total) * 100;
          return (
            <div
              key={p.key}
              className={clsx('flex h-full items-center transition-[width] duration-500', tall ? 'rounded-[4px] px-2' : 'rounded-full')}
              style={{ width: `${pct}%`, background: p.color }}
              title={`${p.name}: ${formatRp(p.value)}`}
            >
              {tall && pct >= 14 && (
                <span className={clsx('text-[12px] font-bold', p.textOn === 'dark' ? 'text-[#1f1503]' : 'text-white')}>{Math.round(pct)}%</span>
              )}
            </div>
          );
        })}
      </div>
      {showLegend && (
        <ul className="mt-3 grid grid-cols-2 gap-3">
          {parts.map((p) => (
            <li key={p.key} className="min-w-0">
              <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
                <span className="size-2.5 rounded-[3px]" style={{ background: p.color }} />
                {p.name}
              </p>
              <p className="mt-0.5 tnum text-[15px] font-bold">
                {formatRp(p.value)}
                <span className="ml-1.5 text-[12.5px] font-semibold text-ink-3">{total ? Math.round((p.value / total) * 100) : 0}%</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
