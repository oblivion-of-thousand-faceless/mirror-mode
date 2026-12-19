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
export type Part = "morning" | "afternoon" | "evening";

/** A night or a meal has its time of day by nature, so only these are compared by it. */
export const MOVABLE: readonly Area[] = ["training", "focus", "habits"];

export const partOf = (time: string): Part => (time < DAY_CUT || time >= "17:00" ? "evening" : time < "12:00" ? "morning" : "afternoon");
const days = (xs: { date: string }[]) => new Set(xs.map((x) => x.date)).size;

export type Stuck = { part: Part | null; last: string; titles: string[] };
export type AreaPattern = {
  area: Area;
  /** Null until enough days are settled. `silent` counts open items, about which nothing was said. */
  total: { done: number; not: number; silent: number } | null;
  parts: { part: Part; done: number; of: number }[];
  stuck: Stuck[];
};
/** From which day on an area counts, after the person had it counted from scratch. */
export type Since = Partial<Record<Area, string>>;

/**
 * An item that stayed open means that nothing was said about it, so it is named as unknown and never counted as missed.
 * `trainedOn` holds the days with a recorded workout: training planned for them was not simply left without a word.
 */
export function areaPatterns(past: PastItem[], today: string, trainedOn: ReadonlySet<string> = new Set(), since: Since = {}): AreaPattern[] {
  const items = past.filter((i) => i.date < today && i.date >= addDays(today, -PATTERN_DAYS) && i.date >= (since[i.area] ?? "") && !i.limited);
  const done = (xs: PastItem[]) => xs.filter((i) => i.status === "done").length;
  const out: AreaPattern[] = [];
  for (const [area, own] of Map.groupBy(items.filter((i) => i.status !== "open"), (i): Area => i.area)) {
    const parts = Map.groupBy(own, (i) => (i.when && MOVABLE.includes(area) ? partOf(i.when) : null)), whole = own.filter((i) => !i.moved), enough = days(whole) >= AREA_MIN;
    const stuck: Stuck[] = [];
    for (const [part, xs] of parts) {
      // One bad day is one day, however many items it had, and anything done on it counts for it.
      const latest = [...Map.groupBy(xs, (i) => i.date)].sort(([a], [b]) => b.localeCompare(a)).slice(0, STUCK_RUN);
      if (latest.length < STUCK_RUN || latest.some(([, d]) => done(d) > 0) || daysBetween(latest[0]![0], today) > STUCK_FRESH) continue;
      stuck.push({ part, last: latest[0]![0], titles: [...new Set(latest.flatMap(([, d]) => d.map((i) => (i.note ? `${i.title}: ${i.note}` : i.title))))].slice(0, 3) });
    }
    const silent = items.filter((i) => i.area === area && i.status === "open" && !(area === "training" && trainedOn.has(i.date))).length;
    const pattern: AreaPattern = {
      area, stuck, total: enough ? { done: done(whole), not: whole.length - done(whole), silent } : null,
      parts: enough ? (["morning", "afternoon", "evening"] as const).flatMap((part) => { const xs = parts.get(part) ?? []; return days(xs) >= PART_MIN ? [{ part, done: done(xs), of: xs.length }] : []; }) : [],
    };
    if (pattern.total || stuck.length) out.push(pattern);
  }
  return out;
}

/** The same as short lines for the agents, or none when too little is known. */
export function planPatterns(past: PastItem[], today: string, trainedOn: ReadonlySet<string> = new Set(), since: Since = {}): string[] {
  const all = areaPatterns(past, today, trainedOn, since);
  const lines = all.flatMap(({ area, total: t, parts }) => (t ? [`${area}: ${t.done} done, ${t.not} marked as not done${t.silent ? `, ${t.silent} unknown` : ""}${parts.length ? `; ${parts.map((p) => `planned for the ${p.part} ${p.done} of ${p.of} done`).join(", ")}` : ""}`] : []));
  const stuck = all.flatMap(({ area, stuck }) => stuck.map((x) => ({ last: x.last, line: `KEEPS NOT HAPPENING: ${area}${x.part ? ` in the ${x.part}` : MOVABLE.includes(area) ? " without a set time" : ""}, the last ${STUCK_RUN} times (${x.titles.join("; ")})` })));
  return [...lines, ...stuck.sort((a, b) => b.last.localeCompare(a.last)).slice(0, MAX_STUCK).map((x) => x.line)];
}

/** When they really train, whatever was planned. One session a day counts, and only those whose time is known. */
export function trainingPart(workouts: EntryRow[], today: string, tz: string, since = ""): { part: Part; days: number; of: number } | null {
  // A workout mentioned without a time carries the moment it was said, which tells when they talk and not when they train.
  // Watches record plain walks as workouts too.
  const known = (w: EntryRow) => w.time !== null && !/^walk/i.test(w.data.type ?? "") && (w.source !== "chat" || !saidAt(w, tz));
  const perDay = new Map(workouts.filter((w) => w.date <= today && w.date >= addDays(today, -PATTERN_DAYS) && w.date >= since && known(w)).map((w) => [w.date, partOf(w.time!)]));
  if (perDay.size < TRAINED_MIN) return null;
  const top = [...Map.groupBy(perDay.values(), (p) => p)].sort(([, a], [, b]) => b.length - a.length)[0]!;
  return top[1].length / perDay.size >= TRAINED_SHARE ? { part: top[0], days: top[1].length, of: perDay.size } : null;
}
export function trainingTime(workouts: EntryRow[], today: string, tz: string, since = ""): string | null {
  const t = trainingPart(workouts, today, tz, since);
  return t && `They usually train in the ${t.part}: ${t.days} of ${t.of} days with a known time`;
}

function saidAt(w: EntryRow, tz: string) {
  const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const apart = Math.abs(minutes(localParts(tz, new Date(w.createdAt)).time) - minutes(w.time!));
  return Math.min(apart, 1440 - apart) <= 1;
}
