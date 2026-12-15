import { useLayoutEffect, useRef, useState } from "react";
// Small chart primitives shared by the screens: rings, sparklines and a daily series with the user's usual band.

export const QUALITY = { good: "var(--good)", neutral: "var(--neutral)", bad: "var(--bad)" };

/** 270° ring with rounded caps; the value sweeps in once. */
export function Ring({ value, max = 100, size = 160, stroke = 12, color, label, unit = "", sub }: {
  value: number | null; max?: number; size?: number; stroke?: number; color: string; label: string; unit?: string; sub?: string;
}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, arc = 0.75;
  const frac = value == null ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label} ${value ?? "no data"}${unit}`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface2)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * arc} ${c}`} transform={`rotate(135 ${size / 2} ${size / 2})`} />
      <circle className="ring-fill" cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={`${c * arc * frac} ${c}`} transform={`rotate(135 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dy={size * 0.06} textAnchor="middle" className="ring-num" style={{ fontSize: size * 0.3 }}>{value ?? "–"}<tspan className="ring-unit" style={{ fontSize: size * 0.12 }}>{unit}</tspan></text>
      <text x="50%" y="50%" dy={size * 0.25} textAnchor="middle" className="ring-label" style={{ fontSize: Math.max(9, size * 0.065) }}>{label.toUpperCase()}</text>
      {sub && <text x="50%" y="50%" dy={size * 0.38} textAnchor="middle" className="ring-sub" style={{ fontSize: Math.max(9, size * 0.06) }}>{sub}</text>}
    </svg>
  );
}

/** Seven-day line, no axes; only the last point is marked. */
export function Sparkline({ values, color, width = 120, height = 28 }: { values: (number | null)[]; color: string; width?: number; height?: number }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (pts.length < 2) return <svg width={width} height={height} aria-hidden="true" />;
  const lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1]));
  const x = (i: number) => 3 + (i / Math.max(1, values.length - 1)) * (width - 6);
  const y = (v: number) => (hi === lo ? height / 2 : 3 + (1 - (v - lo) / (hi - lo)) * (height - 6));
  const d = pts.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(" ");
  const last = pts.at(-1)!;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className="spark">
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" />
      <circle cx={x(last[0])} cy={y(last[1])} r="3" fill={color} />
    </svg>
  );
}

export const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
};

/** The user's usual range from earlier days (median and middle half), or null with too little history. */
export function usualBand(values: (number | null)[]) {
  const xs = values.filter((v): v is number => v != null);
  if (xs.length < 4) return null;
  return { median: median(xs)!, lo: quantile(xs, 0.25), hi: quantile(xs, 0.75), n: xs.length };
}

/** Daily values as dots on a line, today's point emphasised, behind it the usual band. */
export function UsualChart({ days, color, unit = "", height = 160 }: { days: { date: string; v: number | null }[]; color: string; unit?: string; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(420);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height, padL = 4, padR = 48, padT = 14, padB = 22;
  const vals = days.map((d) => d.v).filter((v): v is number => v != null);
  if (vals.length < 2) return <p className="muted small">Shows once there are two days of data.</p>;
  const band = usualBand(days.slice(0, -1).slice(-14).map((d) => d.v));
  const lo = Math.min(...vals, band?.lo ?? Infinity), hi = Math.max(...vals, band?.hi ?? -Infinity);
  const pad = (hi - lo) * 0.15 || 5;
  const y0 = lo - pad, y1 = hi + pad;
  const x = (i: number) => padL + (i / Math.max(1, days.length - 1)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - (v - y0) / (y1 - y0)) * (H - padT - padB);
  const pts = days.map((d, i) => (d.v == null ? null : ([x(i), y(d.v)] as const)));
  const path = pts.filter(Boolean).map((p, i) => `${i ? "L" : "M"}${p![0].toFixed(1)},${p![1].toFixed(1)}`).join(" ");
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const lastIdx = days.length - 1;
  const idx = days.map((d, i) => [i, d.v] as const).filter((x): x is readonly [number, number] => x[1] != null);
  const hiIdx = idx.reduce((a, b) => (b[1] > a[1] ? b : a))[0], loIdx = idx.reduce((a, b) => (b[1] < a[1] ? b : a))[0];
  return (
    <div ref={box} className="usual-box">
    <svg className="usual-chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Daily values with your usual range">
      {band && (
        <>
          <rect x={padL} width={W - padL - padR} y={y(band.hi)} height={Math.max(2, y(band.lo) - y(band.hi))} fill={color} opacity="0.10" rx="4" />
          <line x1={padL} x2={W - padR} y1={y(band.median)} y2={y(band.median)} stroke={color} strokeOpacity="0.35" strokeDasharray="3 4" />
          <text x={W - padR + 6} y={y(band.median) + 3} className="axis">usual</text>
        </>
      )}
      <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r={i === lastIdx ? 5 : 3} fill={i === lastIdx ? color : "var(--surface)"} stroke={color} strokeWidth="2" />)}
      {pts[lastIdx] && days[lastIdx].v != null && <text x={pts[lastIdx]![0] + 8} y={pts[lastIdx]![1] + 4} className="axis strong">{days[lastIdx].v}{unit}</text>}
      <text x={padL} y={H - 4} className="axis">{fmt(days[0].date)}</text>
      <text x={W - padR} y={H - 4} className="axis" textAnchor="end">{fmt(days[lastIdx].date)}</text>
      {hiIdx !== lastIdx && pts[hiIdx] && <text x={pts[hiIdx]![0]} y={pts[hiIdx]![1] - 9} className="axis" textAnchor="middle">{days[hiIdx].v}{unit}</text>}
      {loIdx !== lastIdx && loIdx !== hiIdx && pts[loIdx] && <text x={pts[loIdx]![0]} y={pts[loIdx]![1] + 17} className="axis" textAnchor="middle">{days[loIdx].v}{unit}</text>}
    </svg>
    </div>
  );
}
