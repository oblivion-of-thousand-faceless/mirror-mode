// Today: the decisions for today (energy, food, training, sleep), why, vitals against your usual, and today's timeline.
import { useState } from "react";
import { QUALITY, Ring, Sparkline, UsualChart, usualBand } from "./charts.tsx";
import { planLabel, TaskList, type Task } from "./tasks.tsx";

type P = any;
const g = (n: number) => Math.round(n).toLocaleString("en-US").replace(/,/g, " ");
const hm = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`;

const ICON_PATHS: Record<string, string> = {
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  bed: "M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 14h18M7 9V7a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v2",
  fork: "M7 3v8a2 2 0 0 0 2 2v8M5 3v5M9 3v5M17 3c-2 2-2 6 0 8v10",
  flame: "M12 21c4 0 6-3 6-6 0-4-3-6-4-10-2 2-3 4-3 6-1-1-2-2-2-3-1 2-3 4-3 7 0 3 2 6 6 6z",
  dumbbell: "M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12",
  heart: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
};
const CAUSE_ICON: Record<string, string> = { late_bed: "moon", on_time: "moon", short_sleep: "bed", late_meal: "fork", overate: "flame", session: "dumbbell", recovery: "heart" };
export const Icon = ({ name, size = 16 }: { name: string; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON_PATHS[name] ?? ICON_PATHS.heart} /></svg>
);

const energyColor = (s: number) => (s >= 67 ? QUALITY.good : s >= 40 ? QUALITY.neutral : QUALITY.bad);
const recoveryColor = (s: number | null) => (s == null ? "var(--muted)" : s >= 67 ? QUALITY.good : s >= 34 ? QUALITY.neutral : QUALITY.bad);

export function AskButton({ onAsk, about }: { onAsk: (text: string) => void; about: string }) {
  return <button className="ask" onClick={() => onAsk(about)} aria-label={`Ask the coach about ${about}`}>Ask</button>;
}


/** Last night in plain words: how long you slept against your need, and how well your body recovered. */
function nightWords(p: P) {
  const s = p.today.sleep, rec = p.today.body?.recovery as number | null | undefined;
  const parts: { text: string; tone: string }[] = [];
  if (s?.minutes != null && s?.needMin) {
    const r = s.minutes / s.needMin;
    parts.push(r >= 0.85 ? { text: "Enough sleep", tone: QUALITY.good } : r >= 0.7 ? { text: "A bit short on sleep", tone: QUALITY.neutral } : { text: "Short sleep", tone: QUALITY.bad });
  }
  if (rec != null) parts.push(rec >= 67 ? { text: "Good recovery", tone: QUALITY.good } : rec >= 34 ? { text: "Fair recovery", tone: QUALITY.neutral } : { text: "Low recovery", tone: QUALITY.bad });
  return parts;
}

/** The first thing on screen: the coaches' decision for today and last night in two words. No scores here. */
function State({ p }: { p: P }) {
  // Only the coaches' morning decision goes in the headline; until it exists, say the plan is coming.
  const line = p.dayline ?? "Today's plan is on the way";
  const night = nightWords(p);
  return (
    <section className="state" aria-label="Your state today">
      <span className="label">{p.weekday} · {new Date(`${p.date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}</span>
      <h1 className="state-line">{line}</h1>
      {p.daylineWhy ? <p className="state-why">{p.daylineWhy}</p> : night.length > 0 && (
        <p className="state-night">{night.map((n, i) => <span key={n.text}>{i > 0 && <i aria-hidden="true">·</i>}<b style={{ color: n.tone }}>●</b>{n.text}</span>)}</p>
      )}
    </section>
  );
}

/** What the coaches set for today. Ticked only by them, after the user tells them. */
function Plan({ tasks, load, onRetry, onTalk }: { tasks: Task[]; load: "loading" | "ok" | "error" | "stale"; onRetry: () => void; onTalk: () => void }) {
  return (
    <section className="plan" aria-label="Today's tasks from your coaches">
      <div className="plan-head">
        <h2>Your coaches' plan</h2>
        {tasks.length > 0 && (load === "stale"
          ? <span className="plan-count">Couldn't refresh progress · <button className="link" onClick={onRetry}>Retry</button></span>
          : <span className="plan-count num">{planLabel(tasks)}</span>)}
      </div>
      {tasks.length ? <TaskList tasks={tasks} /> : (
        <p className="plan-empty">{load === "ok" ? "No plan yet. Your coaches write it each morning, once last night's sleep is in." : load === "error" ? <>Couldn't load the plan. <button className="link" onClick={onRetry}>Retry</button></> : "Loading the plan…"}</p>
      )}
      <button className="talk" onClick={onTalk}>
        <span>Update your coach</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </button>
      <p className="plan-foot">Tell them what you ate, did or felt, any time. They mark the tasks for you.</p>
    </section>
  );
}

type VitalDef = { key: string; label: string; unit: string; color: (v: number | null, usual: number | null) => string; better: "higher" | "lower" | null; fmt?: (v: number) => string };
const VITALS: VitalDef[] = [
  { key: "recovery", label: "Recovery", unit: "%", color: (v) => recoveryColor(v), better: "higher" },
  { key: "hrv", label: "HRV", unit: " ms", color: () => "var(--recovery-line)", better: "higher" },
  { key: "rhr", label: "Resting HR", unit: " bpm", color: () => "var(--recovery-line)", better: "lower" },
  { key: "sleepMin", label: "Sleep", unit: "", color: () => "var(--sleep)", better: "higher", fmt: hm },
  { key: "strain", label: "Strain", unit: "", color: () => "var(--strain)", better: null, fmt: (v) => v.toFixed(1) },
];

/** A vital's days, today's value and the usual band from the 14 days before it (the same window the "why" text uses). Strain is yesterday's finished day. */
function series(days: P[], key: string, date: string) {
  const list = key === "strain" ? days.filter((d) => d.date < date) : days.filter((d) => d.date <= date);
  const last = list.at(-1);
  const today = last && (key === "strain" || last.date === date) ? last[key] ?? null : null;
  const before = list.filter((d) => d.date < (key === "strain" ? last?.date ?? date : date)).slice(-14);
  return { list, today, band: usualBand(before.map((d) => d[key])) };
}
/** "vs usual" only with two weeks behind it; before that, say how many days it is. */
const vs = (b: { n: number }) => (b.n >= 14 ? "vs usual" : `vs last ${b.n} d`);

function Vitals({ p, selected, onSelect }: { p: P; selected: string; onSelect: (k: string) => void }) {
  const days: P[] = p.vitals ?? [];
  return (
    <section className="vitals span-12" aria-label="Vitals against your usual">
      {VITALS.map((def) => {
        // Strain is a day that is still going; show yesterday's finished number.
        const { list, today, band } = series(days, def.key, p.date);
        const delta = today != null && band ? today - (def.key === "strain" ? band.median : Math.round(band.median)) : null;
        const good = delta == null || def.better == null ? null : def.better === "higher" ? delta >= 0 : delta <= 0;
        const fmt = def.fmt ?? ((v: number) => String(Math.round(v)));
        const color = def.color(today, band?.median ?? null);
        return (
          <button key={def.key} className={`vital ${selected === def.key ? "on" : ""}`} style={{ "--sel": color } as React.CSSProperties} onClick={() => onSelect(def.key)} aria-pressed={selected === def.key}>
            <span className="label">{def.label}{def.key === "strain" ? " · yesterday" : ""}</span>
            <span className="vital-num num" style={{ color: def.key === "recovery" ? color : "var(--ink)" }}>{today != null ? fmt(today) : "–"}<small>{def.unit}</small></span>
            {delta != null && Math.abs(delta) >= (def.key === "sleepMin" ? 10 : 1) ? (
              <span className="chip num" style={{ color: good == null ? "var(--muted)" : good ? QUALITY.good : QUALITY.bad }}>
                {delta > 0 ? "▲" : "▼"} {def.key === "sleepMin" ? hm(Math.abs(delta)) : fmt(Math.abs(delta)).replace(/^0\./, ".")}{def.key === "sleepMin" ? "" : def.unit.trim() === "%" ? " pts" : def.unit} {vs(band!)}
              </span>
            ) : <span className="chip muted">{band ? `about ${vs(band).replace(/^vs /, "")}` : "building your usual"}</span>}
            <Sparkline values={list.slice(-7).map((d: P) => d[def.key])} color={color} />
          </button>
        );
      })}
    </section>
  );
}

function Why({ p, onAsk }: { p: P; onAsk: (t: string) => void }) {
  const t = p.today;
  const night = nightWords(p);
  const tone: Record<string, string> = { bad: QUALITY.bad, good: QUALITY.good, neutral: QUALITY.neutral };
  return (
    <section className="card span-12">
      <div className="row-between"><span className="label">What shaped today's plan</span><AskButton onAsk={onAsk} about="today's plan" /></div>
      {night.length > 0 && <p className="state-night">{night.map((n, i) => <span key={n.text}>{i > 0 && <i aria-hidden="true">·</i>}<b style={{ color: n.tone }}>●</b>{n.text}</span>)}</p>}
      {t.causes.length === 0 && <p className="muted">Nothing unusual about last night or yesterday.</p>}
      <div className="causes">
        {t.causes.map((c: P) => (
          <div className="cause" key={c.key}>
            <span className="ci" style={{ color: tone[c.tone], background: `color-mix(in srgb, ${tone[c.tone]} 14%, transparent)` }}><Icon name={CAUSE_ICON[c.key] ?? "heart"} /></span>
            <span>{c.text}</span>
          </div>
        ))}
      </div>
      {t.pattern && <div className="pattern"><span className="label" style={{ color: "var(--weight)" }}>Your pattern</span><p>{t.pattern}</p></div>}
    </section>
  );
}

function Trend({ p, metric, onAsk }: { p: P; metric: string; onAsk: (t: string) => void }) {
  const def = VITALS.find((v) => v.key === metric) ?? VITALS[0];
  const { list, band } = series(p.vitals ?? [], metric, p.date);
  const days = list.map((d: P) => ({ date: d.date, v: d[metric] }));
  const color = def.key === "recovery" ? "var(--good)" : def.color(null, null);
  return (
    <section className="card span-5">
      <div className="row-between"><span className="label">{def.label} · {days.length} days</span><span className="row-end">{band && <span className="muted small num">{band.n >= 14 ? "usual" : `last ${band.n} d`} {def.fmt ? def.fmt(band.lo) : Math.round(band.lo)}–{def.fmt ? def.fmt(band.hi) : Math.round(band.hi)}{def.unit}</span>}<AskButton onAsk={onAsk} about={`my ${def.label.toLowerCase()} trend`} /></span></div>
      <UsualChart days={days.map((d: P) => ({ date: d.date, v: d.v == null ? null : def.key === "sleepMin" ? Math.round((d.v / 60) * 10) / 10 : d.v }))} color={color} unit={def.key === "sleepMin" ? " h" : def.unit.trim()} />
      <p className="muted small">{band ? `Band: your middle half over the ${band.n} days before. Big dot: ${metric === "strain" ? "yesterday" : "today"}.${band.n < 14 ? " It becomes your usual after 14 days." : ""}` : "Your range appears after 4 days of data."}</p>
    </section>
  );
}

function Timeline({ p }: { p: P }) {
  const color = (k: string) => ({ meal: "var(--food)", workout: "var(--training)", weight: "var(--weight)", mind: "var(--weight)" }[k] ?? "var(--muted)");
  return (
    <section className="card span-7">
      <span className="label">Today so far</span>
      {p.timeline.length === 0 ? <p className="muted">Nothing logged yet today. Tell the coach what you ate or how you trained.</p> : (
        <ol className="timeline">
          {p.timeline.map((m: P, i: number) => (
            <li key={i}>
              <span className="label num">{m.time}</span>
              <span className="tl-dot" style={{ background: color(m.kind) }} />
              <span className="tl-body"><b>{m.title}</b><span className="muted small">{m.detail}</span></span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Today({ profile, profileError, onProfileRetry, tasks, load, onRetry, onAsk, onTalk }: { profile: P | null; profileError: boolean; onProfileRetry: () => void; tasks: Task[]; load: "loading" | "ok" | "error" | "stale"; onRetry: () => void; onAsk: (text: string) => void; onTalk: () => void }) {
  const [metric, setMetric] = useState("recovery");
  if (!profile) return <p className="empty">{profileError ? <>Couldn't load today's overview. <button className="link" onClick={onProfileRetry}>Retry</button></> : "Loading…"}</p>;
  return (
    <div className="today">
      <State p={profile} />
      <Plan tasks={tasks} load={load} onRetry={onRetry} onTalk={onTalk} />
      <details className="more">
        <summary>
          <span>Why this plan?</span>
          <svg className="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </summary>
        <div className="grid more-body">
          <Why p={profile} onAsk={onAsk} />
          <h3 className="more-sub span-12">Body metrics</h3>
          <section className="card span-12 energy-card">
            <Ring value={profile.energy.score} color={energyColor(profile.energy.score)} label="Energy" size={112} stroke={9} />
            <div>
              <span className="label">Energy today</span>
              <p className="muted small">How ready your body is, out of 100.</p>
            </div>
            <div className="parts">
              <span className="label">Made of</span>
              {profile.energy.parts.map((x: P) => (
                <div className="part" key={x.key}>
                  <span>{x.label}</span>
                  <span className="meter"><i style={{ width: `${x.value}%`, background: x.value >= 67 ? QUALITY.good : x.value >= 40 ? QUALITY.neutral : QUALITY.bad }} /></span>
                  <span className="muted small num">{x.detail}</span>
                </div>
              ))}
            </div>
          </section>
          <Vitals p={profile} selected={metric} onSelect={setMetric} />
          <Trend p={profile} metric={metric} onAsk={onAsk} />
          <Timeline p={profile} />
        </div>
      </details>
    </div>
  );
}
