// The Me tab: today's answers (energy, food, training, sleep and why), the muscle map with the forecast, fuel, goal, next and today.
import { useEffect, useMemo, useRef, useState } from "react";
import { BodyFigure, COLORS, type Mode, type MuscleState, type Side } from "./body/BodyFigure.tsx";
import { MUSCLE_NAMES } from "./body/shapes.ts";

type P = any; // the profile JSON built by the server (core/profile.ts)

const g = (n: number) => Math.round(n).toLocaleString("en-US").replace(/,/g, " ");
const hm = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`;
const fmtDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`card ${className}`}>{children}</section>;
}

// ---------------------------------------------------------------- today

function Gauge({ score }: { score: number }) {
  const color = score >= 75 ? "var(--deficit)" : score >= 55 ? "var(--ink)" : score >= 35 ? "var(--load)" : "var(--surplus)";
  const r = 40, c = 2 * Math.PI * r, arc = 0.75; // a 270° gauge open at the bottom
  return (
    <svg className="gauge" viewBox="0 0 100 100" aria-label={`Energy ${score} of 100`}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--surface2)" strokeWidth="10" strokeLinecap="round" strokeDasharray={`${c * arc} ${c}`} transform="rotate(135 50 50)" />
      <circle className="gauge-fill" cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${c * arc * (score / 100)} ${c}`} transform="rotate(135 50 50)" />
      <text x="50" y="55" textAnchor="middle" className="gauge-num">{score}</text>
      <text x="50" y="72" textAnchor="middle" className="gauge-label">ENERGY</text>
    </svg>
  );
}

// Line icons (24 px grid) for the causes; no emoji in the interface.
const ICON_PATHS: Record<string, string> = {
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  bed: "M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M7 9V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2",
  fork: "M7 3v8a2 2 0 0 0 2 2v8M5 3v5M9 3v5M17 3c-2 2-2 6 0 8v10",
  flame: "M12 21c4 0 6-3 6-6 0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-3-1 2-3 4-3 7 0 3 2 6 6 6z",
  dumbbell: "M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12",
  heart: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
};
const CAUSE_ICON: Record<string, string> = { late_bed: "moon", on_time: "moon", short_sleep: "bed", late_meal: "fork", overate: "flame", session: "dumbbell", recovery: "heart" };
const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON_PATHS[name] ?? ICON_PATHS.heart} /></svg>
);
const TONE: Record<string, string> = { bad: "var(--surplus)", good: "var(--deficit)", neutral: "var(--load)" };

export function DayCard({ p }: { p: P }) {
  const [why, setWhy] = useState(false);
  const t = p.today, e = p.energy;
  const food = t.food, over = food.left < 0;
  const trainColor = { harder: "var(--deficit)", planned: "var(--ink)", lighter: "var(--load)", rest: "var(--surplus)" }[t.train.level as string] ?? "var(--ink)";
  const trainWord = { harder: "Harder", planned: "As planned", lighter: "Lighter", rest: "Rest" }[t.train.level as string] ?? t.train.level;
  const trainArrow = { harder: "↗", planned: "→", lighter: "↘", rest: "■" }[t.train.level as string] ?? "";
  const s = t.sleep;
  return (
    <Card>
      <div className="day-top">
        <Gauge score={e.score} />
        <p className="headline">{t.headline}</p>
      </div>
      <div className="tiles">
        <div className="tile">
          <span className="label" style={{ color: "var(--deficit)" }}>Food</span>
          <span className="big num" style={{ color: over ? "var(--surplus)" : "var(--ink)" }}>{g(Math.abs(food.left))}</span>
          <span className="sub">{over ? "kcal over" : "kcal left"}</span>
          <span className="bar"><i style={{ width: `${Math.min(100, (food.eaten / food.target) * 100)}%`, background: over ? "var(--surplus)" : "var(--deficit)" }} /></span>
          <span className="tiny num">{g(food.eaten)} of {g(food.target)}{food.target !== p.food.plan.kcal ? ` (plan ${g(p.food.plan.kcal)} ${food.target > p.food.plan.kcal ? "+" : "−"}${g(Math.abs(food.target - p.food.plan.kcal))})` : ""}</span>
        </div>
        <div className="tile">
          <span className="label" style={{ color: "var(--load)" }}>Train</span>
          <span className="arrow" style={{ color: trainColor }}>{trainArrow}</span>
          <span className="mid" style={{ color: trainColor }}>{trainWord}</span>
          <span className="tiny">{String(t.train.text).replace(/^[^:]+:\s*/, "")}</span>
        </div>
        <div className="tile">
          <span className="label" style={{ color: "var(--sleep)" }}>Sleep</span>
          {s?.minutes != null ? (
            <>
              <span className="big num">{hm(s.minutes)}</span>
              <span className="sub">{s.needMin ? `${Math.round((s.minutes / s.needMin) * 100)}% of need` : "asleep"}</span>
              <span className="tiny num">{s.bedtime ? `bed ${s.bedtime}` : ""}{s.usualBedtime ? ` · usual ${s.usualBedtime}` : ""}</span>
            </>
          ) : <span className="sub">no data yet</span>}
        </div>
      </div>
      <button className="why-row" onClick={() => setWhy((w) => !w)} aria-expanded={why}>
        <span className="label">Why</span>
        <span className="muted small">{t.causes.length ? `${t.causes.length} reasons behind ${e.score}` : `what makes up ${e.score}`}</span>
        <svg className={`chev ${why ? "up" : ""}`} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {why && (
        <div className="why">
          {t.causes.map((c: P) => (
            <div className="cause" key={c.key}><span className="ci" style={{ color: TONE[c.tone], background: `color-mix(in srgb, ${TONE[c.tone]} 14%, transparent)` }}><Icon name={CAUSE_ICON[c.key] ?? "heart"} /></span><span>{c.text}</span></div>
          ))}
          {t.pattern && <div className="pattern">↘ {t.pattern}</div>}
          {t.body && (
            <div className="signals">
              {[
                ["Recovery", t.body.recovery, "%", t.body.usualRecovery, "%", true],
                ["HRV", t.body.hrv && Math.round(t.body.hrv), "", t.body.usualHrv, " ms", true],
                ["RHR", t.body.rhr && Math.round(t.body.rhr), "", t.body.usualRhr, " bpm", false],
              ].map(([label, v, unit, usual, uu, higherBetter]) => {
                const bad = v != null && usual != null && (higherBetter ? (v as number) < (usual as number) * 0.92 : (v as number) > (usual as number) * 1.05);
                return (
                  <div key={label as string}><span className="label">{label}</span><b className="num" style={{ color: bad ? "var(--surplus)" : "var(--ink)" }}>{v ?? "–"}{v != null ? unit : ""}</b><span className="tiny num">{usual != null ? `usual ${usual}${uu}` : ""}</span></div>
                );
              })}
              <div><span className="label">Strain</span><b className="num">{t.body.strainYesterday != null ? t.body.strainYesterday.toFixed(1) : "–"}</b><span className="tiny">yesterday</span></div>
            </div>
          )}
          <div className="parts">
            <span className="label">How energy is counted</span>
            {e.parts.map((x: P) => (
              <div className="part" key={x.key}>
                <span>{x.label}</span>
                <span className="bar"><i style={{ width: `${x.value}%`, background: x.value >= 67 ? "var(--deficit)" : x.value >= 40 ? "var(--load)" : "var(--surplus)" }} /></span>
                <span className="tiny num">{x.detail}</span>
              </div>
            ))}
            <span className="tiny">{e.eat.text}</span>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- muscles and forecast

export function Segmented<T extends string>({ value, options, onChange, accent }: { value: T; options: [T, string][]; onChange: (v: T) => void; accent?: string }) {
  return (
    <div className="seg" role="tablist">
      {options.map(([v, label]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)} style={value === v && accent ? { background: accent, color: "#14101c" } : undefined}>{label}</button>
      ))}
    </div>
  );
}

export function MuscleDetail({ m, mode }: { m: MuscleState; mode: Mode }) {
  const name = MUSCLE_NAMES[m.id] ?? m.id;
  if (mode === "progress") {
    const color = { up: COLORS.stronger, down: COLORS.weaker, none: COLORS.untrained, flat: COLORS.holding }[m.trend];
    // A first comparison of two sessions is a lift going up or down, not yet a stronger muscle.
    const early = /early read/.test(m.trendNote ?? "");
    const tooSoon = m.trend === "flat" && m.trendPct == null;
    const word = tooSoon ? "too soon to compare" : early
      ? { up: "lifting more", down: "lifting less", none: "no recent training", flat: "about the same" }[m.trend]
      : { up: "stronger", down: "weaker", none: "no recent training", flat: "stable" }[m.trend];
    return (
      <div className="detail">
        <div><b>{name}</b>{m.focus && <span className="goal-tag">goal</span>}<p className="muted small">{m.trendNote}</p></div>
        <div className="stat"><b className="num" style={{ color }}>{m.trendPct != null ? `${m.trendPct > 0 ? "+" : ""}${m.trendPct.toFixed(1)}%` : "—"}</b><span className="label">{word}</span></div>
      </div>
    );
  }
  const since = m.hoursSince == null ? "Not trained in the last 10 days" : m.hoursSince < 24 ? `Trained ${m.hoursSince} h ago` : `Trained ${Math.round(m.hoursSince / 24)} d ago`;
  return (
    <div className="detail">
      <div><b>{name}</b>{m.focus && <span className="goal-tag">goal</span>}<p className="muted small">{since}</p></div>
      <div className="stats2">
        <div className="stat"><b className="num" style={{ color: m.recovery < 60 ? "var(--load)" : "var(--ink)" }}>{m.recovery}%</b><span className="label">recovered</span></div>
        <div className="stat"><b className="num">{m.weeklySets}</b><span className="label">sets / 7d</span></div>
      </div>
    </div>
  );
}

export function Forecast({ p }: { p: P }) {
  const pr = p.projection, now = p.body.now;
  // Open on the first forecast horizon when there is one: the forecast is what this panel is for.
  const [h, setH] = useState(pr.unlocked ? 1 : 0);
  const pt = h > 0 ? pr.points[h - 1] : null;
  const label = h === 0 ? "body · now" : `forecast · in ${pt.label}`;
  const nowFat = (now.weightKg * now.bodyFatPct) / 100, nowLean = now.weightKg - nowFat;
  return (
    <div className="forecast">
      <div className="row-between">
        <span className="label">{label}</span>
        {h > 0 ? <span className="label" style={{ color: "var(--mind)" }}>projection · last {Math.min(14, pr.daysOfData)} days</span> : p.body.fromPhoto && <span className="label" style={{ color: "var(--mind)" }}>from your photo</span>}
      </div>
      <Segmented value={String(h)} accent={h > 0 ? "var(--mind)" : undefined}
        options={[["0", "Now"], ["1", "1 mo"], ["2", "3 mo"], ["3", "6 mo"]]}
        onChange={(v) => { if (v === "0" || pr.unlocked) setH(Number(v)); }} />
      {!pr.unlocked && <p className="muted small">The forecast opens after {pr.unlockAt} days of data ({Math.max(0, pr.unlockAt - pr.daysOfData)} to go).</p>}
      {h === 0 ? (
        <div className="stats3">
          <div><b className="num xl">{now.weightKg.toFixed(1)}</b><span className="unit">kg</span><span className="label">trend weight</span></div>
          <div><b className="num xl">{Math.round(now.bodyFatPct)}</b><span className="unit">%</span><span className="label">body fat est.</span></div>
          <div><b className="num xl">{Math.round(now.heightCm)}</b><span className="unit">cm</span><span className="label">height</span></div>
        </div>
      ) : (
        <>
          <div className="stats3">
            <div><b className="num xl" style={{ color: "var(--mind)" }}>{pt.weightKg.toFixed(1)}</b><span className="unit">kg</span><span className="label num">±{pt.rangeKg} kg</span></div>
            <div><b className="num xl" style={{ color: "var(--mind)" }}>{Math.round(pt.bodyFatPct)}</b><span className="unit">%</span><span className="label">body fat</span></div>
            <div><b className="num xl">{(pt.weightKg - now.weightKg > 0 ? "+" : "−") + Math.abs(pt.weightKg - now.weightKg).toFixed(1)}</b><span className="unit">kg</span><span className="label">from now</span></div>
          </div>
          <p className="fatmuscle num">
            <span style={{ color: "var(--deficit)" }}>↓ fat {(pt.fatKg - nowFat > 0 ? "+" : "−") + Math.abs(pt.fatKg - nowFat).toFixed(1)} kg</span>
            <span style={{ color: "var(--load)" }}>{pt.leanKg - nowLean >= 0 ? "↑" : "↓"} muscle {(pt.leanKg - nowLean >= 0 ? "+" : "−") + Math.abs(pt.leanKg - nowLean).toFixed(1)} kg</span>
          </p>
          <p className="muted small">If the last {Math.min(14, pr.daysOfData)} days continue: {g(pr.dailyDeficitKcal)} kcal/day under what you burn, about {Math.round(pr.sessionsPerWeek)} sessions a week, {pr.proteinPerKg.toFixed(1)} g protein per kg.</p>
        </>
      )}
    </div>
  );
}

export function MusclesCard({ p }: { p: P }) {
  const [side, setSide] = useState<Side>("front");
  const [mode, setMode] = useState<Mode>("progress");
  const [selected, setSelected] = useState<string | null>(null);
  const muscles = useMemo(() => new Map<string, MuscleState>(p.muscles.map((m: MuscleState) => [m.id, m])), [p.muscles]);
  const touch = useRef<number | null>(null);
  const visible = useMemo(() => new Set((side === "front" ? ["chest", "shoulders", "biceps", "forearms", "abs", "obliques", "quads", "adductors", "traps", "calves"] : ["traps", "upper_back", "lats", "lower_back", "triceps", "shoulders", "glutes", "hamstrings", "calves", "forearms"])), [side]);
  const shown = p.muscles.filter((m: MuscleState) => visible.has(m.id));
  const focus: MuscleState | undefined = (selected && muscles.get(selected)) || (mode === "recovery"
    ? shown.filter((m: MuscleState) => m.load > 0.04).sort((a: MuscleState, b: MuscleState) => b.load - a.load)[0]
    : shown.filter((m: MuscleState) => m.trend === "up").sort((a: MuscleState, b: MuscleState) => (b.trendPct ?? 0) - (a.trendPct ?? 0))[0] ?? shown[0]);
  const count = (t: string) => p.muscles.filter((m: MuscleState) => m.trend === t).length;
  const flip = () => setSide((s) => (s === "front" ? "back" : "front"));
  return (
    <Card>
      <div className="row-between">
        <span className="label">Muscles · tap one</span>
        <Segmented value={side} options={[["front", "Front"], ["back", "Back"]]} onChange={setSide} />
      </div>
      <Segmented value={mode} options={[["progress", "Progress"], ["recovery", "Recovery"]]} onChange={(m) => { setMode(m); setSelected(null); }} />
      <div className="figure-wrap"
        onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => { if (touch.current != null && Math.abs(e.changedTouches[0].clientX - touch.current) > 50) flip(); touch.current = null; }}>
        <BodyFigure side={side} muscles={muscles} selected={selected} mode={mode} onTap={(gr) => setSelected((s) => (s === gr ? null : gr))} />
      </div>
      {focus && <MuscleDetail m={focus} mode={mode} />}
      <div className={`legend ${mode === "progress" ? "grid2" : ""}`}>
        {mode === "progress" ? (
          <>
            <span><i style={{ background: COLORS.stronger }} />stronger · {count("up")}</span>
            <span><i style={{ background: COLORS.weaker }} />weaker · {count("down")}</span>
            <span><i style={{ background: COLORS.holding }} />holding · {count("flat")}</span>
            <span><i style={{ background: COLORS.untrained }} />not trained · {count("none")}</span>
          </>
        ) : (
          <>
            <span><i style={{ background: COLORS.load }} />trained &lt; 24 h</span>
            <span><i style={{ background: "color-mix(in srgb, #ff7a12 45%, transparent)" }} />recovering</span>
          </>
        )}
      </div>
      <hr />
      <Forecast p={p} />
    </Card>
  );
}

// ---------------------------------------------------------------- fuel, goal, next, today

export function FuelCard({ p }: { p: P }) {
  const f = p.food, now = p.body.now;
  const floor = Math.round((now.weightKg * (now.bodyFatPct > 25 ? 1.4 : 1.6)) / 5) * 5;
  // Always seven slots ending today; a day with nothing logged stays an empty slot, not a missing one.
  const byDate = new Map((p.week.days as { date: string; kcal: number; vsPlan: number }[]).map((d) => [d.date, d]));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${p.date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 6 + i);
    const key = d.toISOString().slice(0, 10);
    return byDate.get(key) ?? { date: key, kcal: 0, vsPlan: 0, empty: true };
  }) as { date: string; kcal: number; vsPlan: number; empty?: boolean }[];
  const max = Math.max(300, ...days.map((d) => Math.abs(d.vsPlan)));
  return (
    <Card>
      <div className="row-between"><span className="label">Fuel · what moves the forecast</span><span className="label">{f.meals} entries</span></div>
      <div className="meter">
        <div className="row-between"><span>Protein</span><span><b className="num lg">{g(f.proteinG)}</b> <span className="muted small num">/ {g(f.plan.proteinG)} g</span></span></div>
        <span className="bar"><i style={{ width: `${Math.min(100, (f.proteinG / f.plan.proteinG) * 100)}%`, background: "var(--deficit)" }} /></span>
        <p className="muted small">Plan {f.plan.proteinG} g. It keeps muscle while you cut: a week average under {floor} g a day and the forecast counts muscle loss.</p>
      </div>
      <hr />
      <div className="row-between"><span>Week vs plan</span><b className="num lg" style={{ color: p.week.balance > 0 ? "var(--surplus)" : "var(--deficit)" }}>{p.week.balance > 0 ? "+" : "−"}{g(Math.abs(p.week.balance))} kcal</b></div>
      <div className="week">
        {days.map((d) => {
          const hgt = (Math.abs(d.vsPlan) / max) * 36;
          const wd = new Date(`${d.date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "narrow", timeZone: "UTC" });
          return (
            <div className="wday" key={d.date} title={`${d.date}: ${g(d.kcal)} kcal`}>
              <div className="plot">{d.empty ? <span className="nolog" title="Nothing logged" /> : <i style={{ height: `${Math.max(3, hgt)}px`, background: d.vsPlan > 0 ? "var(--surplus)" : "var(--deficit)", [d.vsPlan > 0 ? "bottom" : "top"]: "50%" } as React.CSSProperties} />}</div>
              <span className="label">{wd}</span>
            </div>
          );
        })}
      </div>
      <p className="muted small">Above the line: over the {g(f.plan.kcal)} kcal plan. Below: under it.</p>
    </Card>
  );
}

export function WeightChart({ series }: { series: { date: string; kg: number; trend: number }[] }) {
  if (series.length < 2)
    return series[0] ? (
      <div className="one-weigh"><span className="dot" /><b className="num">{series[0].kg} kg</b><span className="muted small">{new Date(`${series[0].date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}</span></div>
    ) : null;
  const W = 320, H = 132, padR = 44, padB = 18, padT = 8;
  const vals = series.flatMap((s) => [s.kg, s.trend]);
  // Ticks on a round step (0.5, 1, 2 or 5 kg) so the axis reads 92.0 · 92.5 · 93.0, never 92.8.
  const span = Math.max(...vals) - Math.min(...vals);
  const step = [0.5, 1, 2, 5, 10].find((s) => span / s <= 4) ?? 10;
  let lo = Math.floor(Math.min(...vals) / step) * step, hi = Math.ceil(Math.max(...vals) / step) * step;
  if (hi - lo < step) { lo -= step; hi += step; } // equal weigh-ins: keep a visible range instead of a zero-height axis
  // Place points by date, so a gap between weigh-ins shows as a gap.
  const t = series.map((s) => Date.parse(`${s.date}T12:00:00Z`)), t0 = t[0], span_t = Math.max(1, t.at(-1)! - t0);
  const x = (i: number) => 4 + ((t[i] - t0) / span_t) * (W - padR - 12);
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padB - padT);
  // Monotone cubic through the trend points, so the curve never overshoots between weigh-ins.
  const pts = series.map((s, i) => [x(i), y(s.trend)] as const);
  const slope = pts.map((_, i) => {
    if (i === 0 || i === pts.length - 1) return 0;
    const d0 = (pts[i][1] - pts[i - 1][1]) / (pts[i][0] - pts[i - 1][0]), d1 = (pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]);
    return d0 * d1 <= 0 ? 0 : (2 * d0 * d1) / (d0 + d1);
  });
  const line = pts.map((pt, i) => {
    if (i === 0) return `M${pt[0].toFixed(1)},${pt[1].toFixed(1)}`;
    const [x0, y0] = pts[i - 1], dx = (pt[0] - x0) / 3;
    return `C${(x0 + dx).toFixed(1)},${(y0 + slope[i - 1] * dx).toFixed(1)} ${(pt[0] - dx).toFixed(1)},${(pt[1] - slope[i] * dx).toFixed(1)} ${pt[0].toFixed(1)},${pt[1].toFixed(1)}`;
  }).join(" ");
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
  const last = series.at(-1)!;
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weight trend ${last.trend} kg`}>
      <defs><linearGradient id="wfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--deficit)" stopOpacity="0.28" /><stop offset="1" stopColor="var(--deficit)" stopOpacity="0" /></linearGradient></defs>
      {ticks.map((t) => <g key={t}><line x1="0" x2={W - padR} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="0.6" /><text x={W - 2} y={y(t) + 3} className="axis" textAnchor="end">{t.toFixed(1)}</text></g>)}
      <path d={`${line} L${x(series.length - 1)},${H - padB} L0,${H - padB} Z`} fill="url(#wfill)" />
      {series.map((s, i) => <circle key={s.date} cx={x(i)} cy={y(s.kg)} r="1.8" fill="var(--muted)" opacity="0.7" />)}
      <path d={line} fill="none" stroke="var(--deficit)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(series.length - 1)} cy={y(last.trend)} r="4" fill="var(--deficit)" />
      <text x="2" y={H - 3} className="axis">{fmt(series[0].date)}</text>
      <text x={W - padR - 8} y={H - 3} className="axis" textAnchor="end">{fmt(last.date)}</text>
    </svg>
  );
}

export function GoalCard({ p }: { p: P }) {
  const [ref, setRef] = useState(false);
  const goal = p.goal, w = p.weight;
  const target = goal?.targetKg ?? w.target;
  if (!target) return null;
  const start = w.start ?? w.current, cur = w.current;
  const pct = start && cur && start !== target ? Math.max(0, Math.min(1, (start - cur) / (start - target))) : 0;
  const eta = (() => {
    if (cur == null) return null;
    if (p.projection.unlocked) {
      let prev = { days: 0, kg: cur };
      for (const pt of p.projection.points) {
        if (pt.weightKg <= target) {
          const f = (prev.kg - target) / Math.max(0.01, prev.kg - pt.weightKg);
          const days = prev.days + f * (pt.days - prev.days);
          const first = p.projection.points[0];
          return `${((cur - first.weightKg) / (first.days / 7)).toFixed(1)} kg/week · ${fmtDate(new Date(Date.now() + days * 86_400_000))}`;
        }
        prev = { days: pt.days, kg: pt.weightKg };
      }
    }
    return null;
  })();
  return (
    <Card>
      <div className="row-between">
        <span className="label" style={{ color: "var(--mind)" }}>Goal</span>
        {goal?.photo && <button className="ref" onClick={() => setRef(true)}><img src={goal.photo} alt="" />reference</button>}
      </div>
      <p><b className="num huge">{target}</b> <span className="unit">kg</span></p>
      {goal?.look && <p className="muted">{goal.look.replace(/^./, (c: string) => c.toUpperCase())}</p>}
      <div className="track"><span className="bar"><i style={{ width: `${pct * 100}%`, background: "var(--deficit)" }} /></span><span className="knob" style={{ left: `calc(${pct * 100}% - 8px)` }} /></div>
      <div className="row-between label num"><span>{start?.toFixed(1)}</span><span style={{ color: "var(--deficit)" }}>{Math.round(pct * 100)}%</span><span style={{ color: "var(--mind)" }}>{target}</span></div>
      <WeightChart series={w.series} />
      <div className="goal-foot num"><span>{cur?.toFixed(1)} kg trend · {start && cur ? `${cur - start > 0 ? "+" : "−"}${Math.abs(cur - start).toFixed(1)} since start` : ""}</span>{eta && <span className="muted">{eta.replace(" · ", " · goal ")}</span>}</div>
      {ref && (
        <div className="sheet" role="dialog" aria-label="Goal reference photo" onClick={() => setRef(false)}>
          <div className="sheet-handle" />
          <img src={goal.photo} alt="The physique you aim for" />
          <button className="sheet-close" onClick={() => setRef(false)}>Close</button>
        </div>
      )}
    </Card>
  );
}

/** "Lat pulldown · 2×6–8 · 65 kg" keeps each part on one line; lines break only between parts. */
const segments = (line: string) => line.split(" · ").map((part, i) => <span key={i}>{i > 0 && " · "}<span className="seg-part">{part}</span></span>);

export function NextCard({ p }: { p: P }) {
  const blocks = [["Gym coach", "var(--load)", p.next.gym], ["Nutrition coach", "var(--deficit)", p.next.food]] as const;
  if (!p.next.gym.length && !p.next.food.length) return null;
  return (
    <Card>
      <span className="label">Next</span>
      {blocks.filter(([, , lines]) => lines.length).map(([who, color, lines]) => (
        <div className="next" key={who} style={{ borderColor: color }}>
          <span className="label" style={{ color }}>{who}</span>
          <b>{segments(String(lines[0]).replace(/\*\*/g, ""))}</b>
          {lines.slice(1).map((l: string, i: number) => <span className="muted" key={i}>{segments(l.replace(/\*\*/g, ""))}</span>)}
        </div>
      ))}
    </Card>
  );
}

export function TodayCard({ p }: { p: P }) {
  if (!p.timeline.length) return null;
  const color = (k: string) => ({ meal: "var(--deficit)", workout: "var(--load)", weight: "var(--ink)", mind: "var(--mind)" }[k] ?? "var(--muted)");
  return (
    <Card>
      <span className="label">Today</span>
      <ol className="timeline">
        {p.timeline.map((m: P, i: number) => (
          <li key={i}>
            <span className="label num">{m.time}</span>
            <span className="tl-dot" style={{ background: color(m.kind) }} />
            <span className="tl-body"><b>{m.title}</b><span className="muted small">{m.detail}</span></span>
            {m.source === "box" && <span className="label">box</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function Me({ profile }: { profile: P | null }) {
  useEffect(() => { document.title = "Me · mirror_mode"; return () => { document.title = "mirror_mode"; }; }, []);
  if (!profile) return <div className="content"><p className="empty">Loading…</p></div>;
  const p = profile;
  return (
    <div className="content">
      <div className="me">
        {p.summary && <p className="summary">{/[.!?]$/.test(p.summary) ? p.summary : `${p.summary}.`}</p>}
        <DayCard p={p} />
        <MusclesCard p={p} />
        <FuelCard p={p} />
        <GoalCard p={p} />
        <NextCard p={p} />
        <TodayCard p={p} />
        <p className="footer muted small">{p.wearables.whoop ? "WHOOP connected" : "WHOOP not connected"} · Apple Health not connected</p>
      </div>
    </div>
  );
}
