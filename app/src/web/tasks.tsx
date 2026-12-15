// Day tasks: set and ticked only by the coaches. The user reads them; there is nothing to tick here on purpose.
import type { Task } from "../server/coaches/tools.ts";

export type { Task };
export type DayStatus = "done" | "missed" | "open" | "none";

export const KIND: Record<string, { label: string; color: string; path: string }> = {
  train: { label: "Training", color: "var(--training)", path: "M6 8v8M3 10v4M18 8v8M21 10v4M6 12h12" },
  move: { label: "Move", color: "var(--strain)", path: "M13 4a1.6 1.6 0 1 0 0 .1M9 21l2-6 3 2v4M7 12l3-4 4 1 3 3M11 15l-2-3" },
  food: { label: "Food", color: "var(--food)", path: "M7 3v8a2 2 0 0 0 2 2v8M5 3v5M9 3v5M17 3c-2 2-2 6 0 8v10" },
  sleep: { label: "Sleep", color: "var(--sleep)", path: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" },
  recover: { label: "Recover", color: "var(--recovery-line)", path: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" },
  other: { label: "Other", color: "var(--muted)", path: "M5 12h14M12 5v14" },
};
const COACH: Record<string, string> = { gym: "Gym coach", food: "Nutrition coach", orchestrator: "Coach" };

/** One progress line for Today and the calendar: "2 of 4 done so far" while open, the result once closed. */
export function planLabel(tasks: Task[]) {
  const done = tasks.filter((t) => t.status === "done").length, missed = tasks.filter((t) => t.status === "missed").length;
  if (dayStatus(tasks) === "open") return `${done} of ${tasks.length} done so far`;
  return missed ? `${done} of ${tasks.length} done · ${missed} missed` : `All ${tasks.length} done`;
}

/** A day is green only when every task is done, red as soon as one is missed. */
export function dayStatus(tasks: Task[]): DayStatus {
  if (!tasks.length) return "none";
  // Green or red only once the coaches have closed every task.
  if (tasks.some((t) => t.status === "open")) return "open";
  return tasks.some((t) => t.status === "missed") ? "missed" : "done";
}

function Mark({ t }: { t: Task }) {
  const k = KIND[t.kind] ?? KIND.other;
  if (t.status === "done")
    return <span className="mark done" aria-label="Done"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>;
  if (t.status === "missed")
    return <span className="mark missed" aria-label="Missed"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M7 7l10 10M17 7L7 17" /></svg></span>;
  return (
    <span className="mark open" style={{ color: k.color }} aria-label="Not done yet">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={k.path} /></svg>
    </span>
  );
}

/** "by 00:30" belongs to tonight, not to the morning that already passed. */
const nightTime = (s: string) => (/\b(tonight|tomorrow)\b/i.test(s) ? s : s.replace(/\b(by|before|at) (0[0-4]:\d\d)\b/i, "$1 $2 tonight"));

export function TaskRow({ t, isToday }: { t: Task; isToday: boolean }) {
  const k = KIND[t.kind] ?? KIND.other;
  return (
    <li className={`task is-${t.status}`}>
      <Mark t={t} />
      <div className="task-body">
        <div className="task-line">
          <span className="task-title">{t.title}</span>
          {t.target && <span className="task-target num">{nightTime(t.target)}</span>}
        </div>
        {(t.status !== "open" && t.note ? t.note : t.why) && <span className="task-why">{t.status !== "open" && t.note ? t.note : t.why}</span>}
        {isToday && t.status === "open" && t.kind === "recover" && <span className="task-note">Your coach confirms it after today.</span>}
      </div>
      <span className="task-who" style={{ color: k.color }} title={COACH[t.coach] ?? t.coach}>{k.label}</span>
    </li>
  );
}

export function TaskList({ tasks, isToday = true }: { tasks: Task[]; isToday?: boolean }) {
  return <ol className="tasks">{tasks.map((t) => <TaskRow key={t.id} t={t} isToday={isToday} />)}</ol>;
}
