// What the last weeks say about how plans and real days fit together. Counted here, so that no model has to count or guess.
import type { EntryRow } from "./snapshot.ts";
import { addDays, DAY_CUT, daysBetween, localParts } from "./time.ts";
import type { Area, PlanItem } from "./types.ts";

export const PATTERN_DAYS = 28;
// Our own thresholds: below them a pattern is more likely chance than habit.
const AREA_MIN = 4, PART_MIN = 3, STUCK_RUN = 3, STUCK_FRESH = 14, TRAINED_MIN = 4, TRAINED_SHARE = 0.6, MAX_STUCK = 4;

/**
 * `moved` marks the old time of an item the person had put to another part of the day: a no to that time, not to the thing.
 * `limited` marks an item that a limit such as an injury took off the plan. That says nothing about what suits the person.
 */
export type PastItem = Pick<PlanItem, "date" | "area" | "title" | "when" | "status" | "note"> & { limited: boolean; moved: boolean };
type Part = "morning" | "afternoon" | "evening";

/** A night or a meal has its time of day by nature, so only these are compared by it. */
const MOVABLE: readonly Area[] = ["training", "focus", "habits"];

export const partOf = (time: string): Part => (time < DAY_CUT || time >= "17:00" ? "evening" : time < "12:00" ? "morning" : "afternoon");
const days = (xs: { date: string }[]) => new Set(xs.map((x) => x.date)).size;

/**
 * Short lines for the agents, or none when too little is known. An item that stayed open means that nothing was said about it,
 * so it is named as unknown and never counted as missed.
 * `trainedOn` holds the days with a recorded workout: training planned for them was not simply left without a word.
 */
export function planPatterns(past: PastItem[], today: string, trainedOn: ReadonlySet<string> = new Set()): string[] {
  const items = past.filter((i) => i.date < today && i.date >= addDays(today, -PATTERN_DAYS) && !i.limited);
  const settled = items.filter((i) => i.status !== "open");
  const done = (xs: PastItem[]) => xs.filter((i) => i.status === "done").length;
  const lines: string[] = [], stuck: { last: string; line: string }[] = [];
  for (const [area, own] of Map.groupBy(settled, (i): Area => i.area)) {
    const parts = Map.groupBy(own, (i) => (i.when && MOVABLE.includes(area) ? partOf(i.when) : null));
    const whole = own.filter((i) => !i.moved);
    if (days(whole) >= AREA_MIN) {
      const silent = items.filter((i) => i.area === area && i.status === "open" && !(area === "training" && trainedOn.has(i.date))).length;
      const named = (["morning", "afternoon", "evening"] as const).flatMap((p) => { const xs = parts.get(p) ?? []; return days(xs) >= PART_MIN ? [`planned for the ${p} ${done(xs)} of ${xs.length} done`] : []; });
      lines.push(`${area}: ${done(whole)} done, ${whole.length - done(whole)} marked as not done${silent ? `, ${silent} unknown` : ""}${named.length ? `; ${named.join(", ")}` : ""}`);
    }
    for (const [part, xs] of parts) {
      // One bad day is one day, however many items it had, and anything done on it counts for it.
      const latest = [...Map.groupBy(xs, (i) => i.date)].sort(([a], [b]) => b.localeCompare(a)).slice(0, STUCK_RUN);
      if (latest.length < STUCK_RUN || latest.some(([, d]) => done(d) > 0) || daysBetween(latest[0]![0], today) > STUCK_FRESH) continue;
      const titles = [...new Set(latest.flatMap(([, d]) => d.map((i) => (i.note ? `${i.title}: ${i.note}` : i.title))))].slice(0, 3);
      stuck.push({ last: latest[0]![0], line: `KEEPS NOT HAPPENING: ${area}${part ? ` in the ${part}` : MOVABLE.includes(area) ? " without a set time" : ""}, the last ${STUCK_RUN} times (${titles.join("; ")})` });
    }
  }
  return [...lines, ...stuck.sort((a, b) => b.last.localeCompare(a.last)).slice(0, MAX_STUCK).map((s) => s.line)];
}

/** When they really train, whatever was planned. One session a day counts, and only those whose time is known. */
export function trainingTime(workouts: EntryRow[], today: string, tz: string): string | null {
  // A workout mentioned without a time carries the moment it was said, which tells when they talk and not when they train.
  // Watches record plain walks as workouts too.
  const known = (w: EntryRow) => w.time !== null && !/^walk/i.test(w.data.type ?? "") && (w.source !== "chat" || !saidAt(w, tz));
  const perDay = new Map(workouts.filter((w) => w.date <= today && w.date >= addDays(today, -PATTERN_DAYS) && known(w)).map((w) => [w.date, partOf(w.time!)]));
  if (perDay.size < TRAINED_MIN) return null;
  const top = [...Map.groupBy(perDay.values(), (p) => p)].sort(([, a], [, b]) => b.length - a.length)[0]!;
  return top[1].length / perDay.size >= TRAINED_SHARE ? `They usually train in the ${top[0]}: ${top[1].length} of ${perDay.size} days with a known time` : null;
}

function saidAt(w: EntryRow, tz: string) {
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const apart = Math.abs(minutes(localParts(tz, new Date(w.createdAt)).time) - minutes(w.time!));
  return Math.min(apart, 1440 - apart) <= 1;
}
