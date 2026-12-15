// Body: how far the user is from the goal, whether it is working (weight and muscles), and the forecast folded away.
import { useMemo, useRef, useState } from "react";
import { BodyFigure, COLORS, isRecovering, type Mode, type MuscleState, type Side } from "./body/BodyFigure.tsx";
import { MUSCLE_NAMES } from "./body/shapes.ts";
import { MuscleDetail, Segmented, WeightChart } from "./Me.tsx";

type P = any;
const FRONT = new Set(["chest", "shoulders", "biceps", "forearms", "abs", "obliques", "quads", "adductors", "traps", "calves"]);
const BACK = new Set(["traps", "upper_back", "lats", "lower_back", "triceps", "shoulders", "glutes", "hamstrings", "calves", "forearms"]);
const day = (d: string | Date, withYear = false) =>
  (typeof d === "string" ? new Date(`${d}T12:00:00Z`) : d).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" });

/** Weekly pace and the date the forecast reaches the goal, or null before the forecast opens. */
function pace(p: P, target: number) {
  const pr = p.projection, cur = p.weight.current;
  if (!pr.unlocked || cur == null) return null;
  const first = pr.points[0];
  const down = (p.weight.start ?? cur) >= target;
  const perWeek = (first.weightKg - cur) / (first.days / 7); // negative = losing
  let prev = { days: 0, kg: cur };
  for (const pt of pr.points) {
    if (down ? pt.weightKg <= target : pt.weightKg >= target) {
      const f = Math.abs(prev.kg - target) / Math.max(0.01, Math.abs(prev.kg - pt.weightKg));
      const days = prev.days + f * (pt.days - prev.days);
      return { perWeek, eta: new Date(Date.now() + days * 86_400_000) };
    }
    prev = { days: pt.days, kg: pt.weightKg };
  }
  return { perWeek, eta: null };
}

/** One conditional forecast while history is short; the longer horizons and the goal date appear after four weeks. */
function ForecastLite({ p, target, eta }: { p: P; target: number; eta: Date | null }) {
  const pr = p.projection, n = pr.daysOfData;
  if (!pr.unlocked) return <p className="body-note">The forecast opens after {pr.unlockAt} days of data ({Math.max(0, pr.unlockAt - n)} to go).</p>;
  // Without logged meals the model would fall back to a typical deficit: that is a guess, not your forecast.
  if (pr.intakeKcal == null) return <p className="body-note">Tell your coach what you eat for a few days and the forecast appears here.</p>;
  const long = n >= 28;
  const pts = long ? pr.points : pr.points.slice(0, 1);
  return (
    <>
      <div className="fc-rows">
        {pts.map((pt: P) => (
          <div className="fc-row" key={pt.days}>
            <span className="fc-when">In {pt.label}</span>
            <span className="fc-kg num">about {Math.round(pt.weightKg)} kg</span>
          </div>
        ))}
      </div>
      <p className="body-note">{long && eta ? `At this pace you reach ${target} kg around ${eta.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}. ` : ""}Rough estimate from your logged meals and estimated energy use over the last {Math.min(14, n)} days, assuming your habits continue.{long ? "" : " Longer forecasts appear after four weeks of data."}</p>
    </>
  );
}

function Progress({ p, target }: { p: P; target: number }) {
  const [ref, setRef] = useState(false);
  const w = p.weight, goal = p.goal;
  const start = w.start ?? w.current, cur = w.current;
  const pct = start && cur && start !== target ? Math.max(0, Math.min(1, (start - cur) / (start - target))) : 0;
  return (
    <section className="body-card">
      <div className="body-card-head">
        <h2>Weight</h2>
        {goal?.photo && <button className="ref" onClick={() => setRef(true)}><img src={goal.photo} alt="" />Your goal</button>}
      </div>
      <WeightChart series={w.series} />
      {w.series.length > 1 && start !== target && <p className="body-note num">Trend weight {cur?.toFixed(1)} kg, {Math.round(pct * 100)}% of the way to {target} kg. Dots show single weigh-ins.</p>}
      {ref && (
        <div className="sheet" role="dialog" aria-label="Goal reference photo" onClick={() => setRef(false)}>
          <div className="sheet-handle" />
          <img src={goal.photo} alt="The physique you aim for" />
          <button className="sheet-close" onClick={() => setRef(false)}>Close</button>
        </div>
      )}
    </section>
  );
}

function Muscles({ p, mode, title }: { p: P; mode: Mode; title: string }) {
  const [side, setSide] = useState<Side>("front");
  const [selected, setSelected] = useState<string | null>(null);
  const muscles = useMemo(() => new Map<string, MuscleState>(p.muscles.map((m: MuscleState) => [m.id, m])), [p.muscles]);
  const shown = p.muscles.filter((m: MuscleState) => (side === "front" ? FRONT : BACK).has(m.id));
  const focus: MuscleState | undefined = selected ? muscles.get(selected) : undefined;
    const name = (m: MuscleState) => (MUSCLE_NAMES[m.id] ?? m.id).toLowerCase();
  const pick = (m: MuscleState) => {
    if (selected === m.id) return setSelected(null);
    if (!(side === "front" ? FRONT : BACK).has(m.id)) setSide(side === "front" ? "back" : "front");
    setSelected(m.id);
    // On a phone, bring the opened numbers into view.
    // Move focus to the opened numbers so keyboard and screen-reader users land on the result.
    requestAnimationFrame(() => { detail.current?.focus({ preventScroll: true }); detail.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); });
  };
  const chips = (list: MuscleState[]) => list.map((m, i) => <span key={m.id}>{i > 0 && ", "}<button className="mlink" aria-expanded={selected === m.id} aria-controls={`detail-${mode}`} onClick={() => pick(m)}>{name(m)}</button></span>);
  const by = (t: string) => p.muscles.filter((m: MuscleState) => m.trend === t).sort((a: MuscleState, b: MuscleState) => Math.abs(b.trendPct ?? 0) - Math.abs(a.trendPct ?? 0));
  const up = by("up"), down = by("down");
  const early = p.muscles.some((m: MuscleState) => /early read/.test(m.trendNote ?? ""));
  const detail = useRef<HTMLDivElement>(null);
  const recovering = p.muscles.filter(isRecovering).sort((a: MuscleState, b: MuscleState) => a.recovery - b.recovery);
  const compared = p.muscles.some((m: MuscleState) => m.trendPct != null);
  const trained = p.muscles.some((m: MuscleState) => m.trend !== "none");
  const summary = mode === "progress"
    ? !compared ? (trained ? "Too soon to compare lifts: it needs a second session of the same exercise." : "No recent training yet.")
    : early
      ? <>Early signs from your first sessions. Lifting more: {up.length ? chips(up) : "none yet"}.{down.length ? <> Lifting less: {chips(down)}.</> : null}</>
      : <>{up.length ? <>Stronger: {chips(up)}.</> : "No muscle stronger yet."}{down.length ? <> Weaker: {chips(down)}.</> : null}</>
    : !trained ? "No workouts logged yet."
    : recovering.length ? <>Estimated from logged workouts. Still recovering: {chips(recovering)}.</> : "No lingering load in your logged workouts.";
  const logged = p.muscles.some((m: MuscleState) => m.hoursSince != null || m.weeklySets > 0);
  if (mode === "recovery" && !logged) return <section className="body-card"><div className="body-card-head"><h2>{title}</h2></div><p className="body-note">{trained ? "Not enough recent strength data to estimate recovery." : "No workouts logged yet."}</p></section>;
  return (
    <section className="body-card">
      <div className="body-card-head">
        <h2>{title}</h2>
        <Segmented value={side} options={[["front", "Front"], ["back", "Back"]]} onChange={(s) => { setSide(s); setSelected(null); }} />
      </div>
      <p className="body-note">{summary}</p>
      {focus && <div ref={detail} id={`detail-${mode}`} className="detail-wrap" tabIndex={-1} role="region" aria-label={`${MUSCLE_NAMES[focus.id] ?? focus.id} details`}><MuscleDetail m={focus} mode={mode} /></div>}
      <div className="figure-wrap">
        <BodyFigure side={side} muscles={muscles} selected={selected} mode={mode} onTap={(gr) => { const m = muscles.get(gr); if (m) pick(m); }} />
      </div>
      {!focus && <p className="body-hint">Tap a muscle to see its numbers.</p>}
      <details className="all-muscles">
        <summary>All muscles <span aria-hidden="true">▾</span></summary>
        <div className="all-list">{p.muscles.map((m: MuscleState) => <button key={m.id} className="mchip" aria-expanded={selected === m.id} aria-controls={`detail-${mode}`} onClick={() => pick(m)}>{name(m)}</button>)}</div>
      </details>
      {mode === "progress" ? (
        <div className="legend">
          <span><i style={{ background: COLORS.stronger }} />{early ? "lifting more" : "stronger"}</span>
          <span><i style={{ background: COLORS.weaker }} />{early ? "lifting less" : "weaker"}</span>
          <span><i style={{ background: COLORS.holding }} />grey: {early ? "about the same" : "stable"} or too soon to compare</span>
          <span><i style={{ background: COLORS.untrained }} />no recent training</span>
        </div>
      ) : (
        <div className="legend"><span><i style={{ background: COLORS.load }} />still recovering; tap one for how far</span></div>
      )}
    </section>
  );
}

export function Body({ profile: p }: { profile: P | null }) {
  if (!p) return null;
  const target = p.goal?.targetKg ?? p.weight.target;
  const cur = p.weight.current;
  if (!target || cur == null) {
    return (
      <div className="today body-page">
        <section className="state">
          <span className="label">Body{target ? ` · goal ${target} kg` : ""}</span>
          <h1 className="state-line">{target ? "Waiting for your first weigh-in" : "No goal yet"}</h1>
          <p className="state-why">{target ? "Tell your coach your weight or send a photo of the scale." : "Send your coach a photo of the body you want and a target weight. They set the goal and the plan."}</p>
        </section>
        <div className="body-grid">
          {!target && cur != null && <div className="bg-weight"><section className="body-card"><div className="body-card-head"><h2>Weight</h2></div><WeightChart series={p.weight.series} /></section></div>}
          {p.muscles.some((m: MuscleState) => m.trend !== "none") && <div className="bg-muscles"><Muscles p={p} mode="progress" title="Muscles" /></div>}
          {p.muscles.some((m: MuscleState) => m.trend !== "none") && (
            <details className="more bg-more">
              <summary><span>Recovery</span><svg className="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></summary>
              <div className="more-stack"><Muscles p={p} mode="recovery" title="Recovery" /></div>
            </details>
          )}
        </div>
      </div>
    );
  }
  const startKg = p.weight.start ?? cur;
  const losing = startKg > target || (startKg === target && cur > target); // the goal can be to lose or to gain
  const left = losing ? cur - target : target - cur;
  const atGoal = startKg === target;
  const pc = pace(p, target);
  const first = p.weight.series[0], since = first?.date;
  const moved = (first?.trend ?? cur) - cur;
  const why = p.weight.series.length < 2
    ? "First weigh-in logged. Your trend appears after the next one."
    : Math.abs(moved) < 0.2
    ? `Weight trend about the same since ${since ? day(since) : "the start"}.`
    : `Weight trend ${moved > 0 ? "down" : "up"} ${Math.abs(moved).toFixed(1)} kg since ${since ? day(since) : "the start"}.`;
  return (
    <div className="today body-page">
      <section className="state" aria-label="Your progress">
        <span className="label">Body · goal {target} kg</span>
        <a className="jump" href="#fold" onClick={(e) => { e.preventDefault(); const d = document.getElementById("fold") as HTMLDetailsElement | null; if (d) { d.open = true; d.querySelector("summary")?.focus({ preventScroll: true }); d.scrollIntoView({ behavior: "smooth", block: "start" }); } }}>Forecast &amp; recovery ↓</a>
        <h1 className="state-line">{atGoal ? (Math.abs(cur - target) < 0.3 ? "At your goal weight" : `${Math.abs(cur - target).toFixed(1)} kg ${cur > target ? "above" : "below"} your goal weight`) : left > 0.05 ? `${left.toFixed(1)} kg to your goal` : "You reached your goal weight"}</h1>
        <p className="state-why">{why}</p>
      </section>
      <div className="body-grid">
        <div className="bg-weight"><Progress p={p} target={target} /></div>
        <div className="bg-muscles"><Muscles p={p} mode="progress" title="Muscles" /></div>
        <details className="more bg-more" id="fold">
          <summary>
            <span>Forecast and recovery</span>
            <svg className="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
          </summary>
          <div className="more-stack">
            <section className="body-card">
              <div className="body-card-head"><h2>Forecast</h2></div>
              <ForecastLite p={p} target={target} eta={pc?.eta ?? null} />
            </section>
            <Muscles p={p} mode="recovery" title="Recovery" />
          </div>
        </details>
      </div>
    </div>
  );
}
