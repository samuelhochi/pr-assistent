// Schlanke SVG-Diagramme (ohne externe Bibliothek), barrierearm mit Textalternative.
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Bucket } from '../lib/stats';

/** Misst die verfügbare Breite, damit Schrift und Linien nicht mitskaliert werden. */
function useWidth(fallback = 600): [RefObject<HTMLElement | null>, number] {
  const ref = useRef<HTMLElement | null>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
import { fmtNumber } from '../lib/util';

const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

function desc(data: Bucket[], unit = '') {
  return data.map((d) => `${d.label}: ${fmtNumber(d.value)}${unit}`).join(', ');
}

export function BarChart({ data, unit = '', height = 220, horizontal }: { data: Bucket[]; unit?: string; height?: number; horizontal?: boolean }) {
  const [ref, width] = useWidth();
  const max = Math.max(1, ...data.map((d) => d.value));
  if (horizontal) {
    const rowH = 28;
    const h = data.length * rowH + 8;
    const labelW = Math.min(220, width * 0.38);
    const chars = Math.floor(labelW / 7);
    return (
      <figure className="chart" style={{ margin: 0 }} ref={ref as never}>
        <svg viewBox={`0 0 ${width} ${h}`} width={width} height={h} role="img" aria-label={desc(data, unit)}>
          {data.map((d, i) => {
            const w = ((width - labelW - 50) * d.value) / max;
            return (
              <g key={d.key ?? d.label} transform={`translate(0 ${i * rowH + 4})`}>
                <text x={0} y={16} style={{ fill: 'var(--text)' }}>
                  {d.label.length > chars ? `${d.label.slice(0, chars - 1)}…` : d.label}
                </text>
                <rect x={labelW} y={4} width={Math.max(w, 1)} height={16} rx={2} fill="var(--chart-1)" />
                <text x={labelW + w + 6} y={16}>
                  {fmtNumber(d.value)}
                  {unit}
                </text>
              </g>
            );
          })}
        </svg>
      </figure>
    );
  }
  const W = width;
  const pad = { l: 34, r: 8, t: 10, b: 28 };
  const bw = (W - pad.l - pad.r) / Math.max(1, data.length);
  const ticks = niceTicks(max);
  const y = (v: number) => pad.t + (height - pad.t - pad.b) * (1 - v / ticks[ticks.length - 1]);
  return (
    <figure className="chart" style={{ margin: 0 }} ref={ref as never}>
      <svg viewBox={`0 0 ${W} ${height}`} width={W} height={height} role="img" aria-label={desc(data, unit)}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end">
              {fmtNumber(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => (
          <g key={d.key ?? d.label}>
            <rect x={pad.l + i * bw + bw * 0.5 - Math.min(48, bw * 0.64) / 2} y={y(d.value)} width={Math.min(48, bw * 0.64)} height={Math.max(0, height - pad.b - y(d.value))} rx={2} fill="var(--chart-1)">
              <title>{`${d.label}: ${fmtNumber(d.value)}${unit}`}</title>
            </rect>
            <text x={pad.l + i * bw + bw / 2} y={height - 10} textAnchor="middle">
              {d.label.length > 14 ? `${d.label.slice(0, 13)}…` : d.label}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

function niceTicks(max: number): number[] {
  const step = max <= 5 ? 1 : max <= 10 ? 2 : Math.pow(10, Math.floor(Math.log10(max))) * (max / Math.pow(10, Math.floor(Math.log10(max))) > 5 ? 2 : 1);
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top; v += step) out.push(v);
  return out;
}

export function LineChart({ labels, series, height = 230 }: { labels: string[]; series: { name: string; values: number[] }[]; height?: number }) {
  const [ref, W] = useWidth();
  const pad = { l: 34, r: 10, t: 10, b: 28 };
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const x = (i: number) => pad.l + ((W - pad.l - pad.r) * i) / Math.max(1, labels.length - 1);
  const y = (v: number) => pad.t + (height - pad.t - pad.b) * (1 - v / top);
  const every = Math.ceil(labels.length / Math.max(4, Math.floor(W / 80)));
  return (
    <figure className="chart" style={{ margin: 0 }} ref={ref as never}>
      <svg viewBox={`0 0 ${W} ${height}`} width={W} height={height} role="img" aria-label={series.map((s) => `${s.name}: ${s.values.reduce((a, b) => a + b, 0)} gesamt`).join(', ')}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end">
              {fmtNumber(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % every === 0 ? (
            <text key={i} x={x(i)} y={height - 10} textAnchor="middle">
              {l}
            </text>
          ) : null,
        )}
        {series.map((s, si) => (
          <g key={s.name}>
            <polyline fill="none" stroke={COLORS[si]} strokeWidth={2.2} strokeLinejoin="round" points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
            {s.values.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={labels.length > 40 ? 0 : 2.6} fill={COLORS[si]}>
                <title>{`${labels[i]} – ${s.name}: ${v}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <figcaption className="legend">
        {series.map((s, i) => (
          <span key={s.name}>
            <i style={{ background: COLORS[i] }} />
            {s.name}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

export function PieChart({ data, donut, size = 200, center }: { data: Bucket[]; donut?: boolean; size?: number; center?: string }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = size / 2 - 4;
  const ir = donut ? r * 0.6 : 0;
  let a0 = -Math.PI / 2;
  const arcs = data
    .map((d, i) => ({ d, i }))
    .filter((x) => x.d.value > 0)
    .map(({ d, i }) => {
      const a1 = a0 + (d.value / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad: number, a: number) => `${size / 2 + rad * Math.cos(a)} ${size / 2 + rad * Math.sin(a)}`;
      const full = d.value === total;
      const path = full
        ? donut
          ? `M ${p(r, 0)} A ${r} ${r} 0 1 1 ${p(r, Math.PI)} A ${r} ${r} 0 1 1 ${p(r, 0)} M ${p(ir, 0)} A ${ir} ${ir} 0 1 0 ${p(ir, Math.PI)} A ${ir} ${ir} 0 1 0 ${p(ir, 0)} Z`
          : `M ${p(r, 0)} A ${r} ${r} 0 1 1 ${p(r, Math.PI)} A ${r} ${r} 0 1 1 ${p(r, 0)} Z`
        : donut
          ? `M ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1)} L ${p(ir, a1)} A ${ir} ${ir} 0 ${large} 0 ${p(ir, a0)} Z`
          : `M ${size / 2} ${size / 2} L ${p(r, a0)} A ${r} ${r} 0 ${large} 1 ${p(r, a1)} Z`;
      a0 = a1;
      return { d, path, color: COLORS[i % COLORS.length] };
    });
  return (
    <figure className="chart" style={{ margin: 0, display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
      <svg viewBox={`0 0 ${size} ${size}`} style={{ width: size, maxWidth: '100%' }} role="img" aria-label={desc(data)}>
        {total === 0 ? (
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border-soft)" strokeWidth={donut ? r - ir : 1} />
        ) : (
          arcs.map((a) => (
            <path key={a.d.key ?? a.d.label} d={a.path} fill={a.color} fillRule="evenodd" stroke="var(--surface)" strokeWidth={1.5}>
              <title>{`${a.d.label}: ${a.d.value} (${Math.round((a.d.value / total) * 100)} %)`}</title>
            </path>
          ))
        )}
        {donut && (
          <text x={size / 2} y={size / 2 + 7} textAnchor="middle" style={{ fontSize: 22, fontWeight: 800, fill: 'var(--text-strong)' }}>
            {center ?? fmtNumber(total)}
          </text>
        )}
      </svg>
      <figcaption className="legend" style={{ flexDirection: 'column', gap: 6 }}>
        {data.map((d, i) => (
          <span key={d.key ?? d.label}>
            <i style={{ background: COLORS[i % COLORS.length] }} />
            {d.label}: <strong>{fmtNumber(d.value)}</strong>
            {total > 0 && <span className="muted"> ({Math.round((d.value / total) * 100)} %)</span>}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
