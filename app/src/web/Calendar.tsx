// Calendar: one cell per day, green when every task the coaches set was done, red when one was missed.
import { useMemo, useRef } from "react";
import { dayStatus, planLabel, TaskList, type DayStatus, type Task } from "./tasks.tsx";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const STATUS_TEXT: Record<DayStatus, string> = { done: "All done", missed: "Missed", open: "In progress", none: "No plan" };
/** A finished day whose tasks are still open waits for the coaches to close it the next morning; it is neither green nor red yet. */
const cellStatus = (s: DayStatus, d: string, today: string, first: string | null) =>
  d > today ? "future" : s === "none" && (!first || d < first) ? "before" : s === "open" && d < today ? "closing" : s;

/** The month range the calendar needs, for fetching. */
export function monthRange(month: string) {
  const [y, m] = month.split("-").map(Number);
  return { from: `${month}-01`, to: iso(y, m - 1, new Date(Date.UTC(y, m, 0)).getUTCDate()) };
}

export function Calendar({ today, month, onMonth, picked: pickedIn, onPick, tasks, load, onRetry, firstPlan }: {
  today: string; month: string; onMonth: (m: string) => void; picked: string | null; onPick: (d: string) => void;
  tasks: Task[]; load: "loading" | "ok" | "error"; onRetry: () => void; firstPlan: string | null;
}) {
  // The shell keeps month and picked day, so leaving the tab and coming back shows the same view.
  const picked = pickedIn ?? today;
  const setPicked = onPick;
  const dayCard = useRef<HTMLElement>(null);
  // On a phone the day card sits under the grid: bring it into view after a tap.
  const pick = (d: string) => {
    setPicked(d);
    requestAnimationFrame(() => {
      const el = dayCard.current;
      // The bottom tab bar covers the last ~80 px; when any of the card is hidden under it, bring the card's top up.
      if (el && matchMedia("(max-width: 999px)").matches && el.getBoundingClientRect().bottom > innerHeight - 80) el.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  const [y, m] = month.split("-").map(Number);
  // Marks come only from a successful load; during an error the grid keeps dates and selection, nothing stale.
  const byDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    if (load === "ok") for (const t of tasks) map.set(t.date, [...(map.get(t.date) ?? []), t]);
    return map;
  }, [tasks, load]);

  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  // Changing month moves the selection with it: today if it is in that month, else the 1st.
  const shift = (d: number) => {
    const t = new Date(Date.UTC(y, m - 1 + d, 1));
    const next = `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}`;
    onMonth(next);
    setPicked(today.startsWith(next) ? today : `${next}-01`);
  };

  const statuses = Array.from({ length: days }, (_, i) => iso(y, m - 1, i + 1)).map((d) => ({ d, s: dayStatus(byDate.get(d) ?? []) }));
  // Days before the coaches' first plan are not failures; they just predate the plan.
  const first = firstPlan;
  const pickedTasks = byDate.get(picked) ?? [];
  const pickedStatus = dayStatus(pickedTasks);
  const pickedTitle = new Date(`${picked}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <div className="cal">
      <section className="cal-month">
        <header className="cal-head">
          <h2>{title}</h2>
          <div className="cal-nav">
            <button onClick={() => shift(-1)} aria-label="Previous month">‹</button>
            <button className="cal-today" onClick={() => { onMonth(today.slice(0, 7)); pick(today); }}>Today</button>
            <button onClick={() => shift(1)} aria-label="Next month">›</button>
          </div>
        </header>
        <div className="cal-week">{WEEK.map((w) => <span key={w}>{w}</span>)}</div>
        <div className="cal-grid">
          {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} className="cal-cell is-blank" />)}
          {statuses.map(({ d, s }, i) => {
            const list = byDate.get(d) ?? [];
            return (
              <button key={d} className="cal-cell" data-status={cellStatus(s, d, today, first)} data-today={d === today ? 1 : 0} aria-current={d === today ? "date" : undefined} aria-pressed={picked === d}
                onClick={() => pick(d)} aria-label={load !== "ok" ? d : `${d}: ${d > today ? "not planned yet" : cellStatus(s, d, today, first) === "closing" ? "awaiting coach review" : list.length ? planLabel(list) : STATUS_TEXT[s]}`}>
                <span className="n num">{i + 1}</span>
                {list.length > 0 && d <= today && s !== "open" || (s === "open" && d < today) ? <span className="cal-mark" aria-hidden="true">{s === "done" ? "✓" : s === "missed" ? "✕" : "…"}</span> : null}
              </button>
            );
          })}
        </div>
        {load !== "ok" && (
          <p className="cal-load">{load === "loading" ? "Loading plans…" : <>Couldn't load plans. <button onClick={onRetry}>Retry</button></>}</p>
        )}
      </section>

      <aside className="cal-side">
        <section className="cal-day" ref={dayCard}>
          <span className="label">{pickedTitle}</span>
          <h3 className={`cal-day-status is-${pickedStatus}`}>{load === "ok" && pickedTasks.length && (picked === today || pickedStatus !== "open") ? planLabel(pickedTasks) : load === "loading" ? "Loading plans…" : load === "error" ? "Couldn't load plans" : picked > today ? "Not planned yet" : pickedStatus === "open" && picked < today ? "Waiting for your coaches to close it" : picked === today && !pickedTasks.length ? "Today's plan is on the way": pickedStatus === "none" && (!first || picked < first) ? "No plan that day" : STATUS_TEXT[pickedStatus]}</h3>
          {load === "error" ? <button className="link" onClick={onRetry}>Retry</button> : load !== "ok" ? null : pickedTasks.length ? <TaskList tasks={pickedTasks} isToday={picked === today} /> : <p className="muted small">{picked === today ? "Your coaches write it each morning, once last night's sleep is in." : picked > today ? "Coaches plan each day that morning." : first && picked > first ? "No tasks were set for this day." : first ? `Your coaches started planning on ${new Date(`${first}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" })}.` : "Your coaches haven't planned a day yet."}</p>}
        </section>
      </aside>
      {load === "ok" && <div className="cal-legend">
        <span><b className="lg-done">✓</b>All done</span>
        <span><b className="lg-missed">✕</b>At least one task missed</span>
        <span><b>…</b>Awaiting coach review</span>
        <span>Past days without a mark had no plan</span>
      </div>}
    </div>
  );
}
