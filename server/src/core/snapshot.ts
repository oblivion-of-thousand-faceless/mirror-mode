// Everything the screens and the agents' facts are computed from, loaded once and merged by source.
import type { Row, Store } from "../store.ts";
import type { Area, Source } from "./types.ts";
import { readLimit, type Limits } from "./limits.ts";
import type { Gear, Region } from "./moves.ts";
import type { ExerciseLog } from "./muscles.ts";
import { addDays, journalDate, journalInstant, localParts } from "./time.ts";

export const KINDS = ["meal", "workout", "weight", "sleep", "mood", "habit", "focus", "note"] as const;
export type Kind = (typeof KINDS)[number];

export type MealData = { name: string; items?: string[]; kcal?: number; proteinG?: number; carbsG?: number; fatG?: number; estimate?: boolean };
export type WorkoutData = { title: string; type?: string; minutes?: number; kcal?: number; effort?: number; notes?: string; exercises: ExerciseLog[] };
export type WeightData = { kg: number };
export type SleepData = { minutes?: number; bedtime?: string; wake?: string; quality?: number; approximate?: boolean; notes?: string };
export type MoodData = { mood?: string; moodScore?: number; energy?: number; notes?: string };
export type HabitData = { habitId: string; done: boolean; notes?: string };
export type FocusData = { title: string; minutes?: number; done?: boolean; notes?: string };
export type NoteData = { text: string };

export type EntryRow = {
  id: string; area: Area; kind: Kind; date: string; time: string | null; data: any; source: Source; photoKey: string | null; createdAt: string; rev: number; externalId: string | null;
};
export const toEntry = (r: Row): EntryRow => ({
  id: r.id, area: r.area, kind: r.kind, date: r.date, time: r.time, data: JSON.parse(r.data), source: r.source, photoKey: r.photo_key, createdAt: r.created_at, rev: r.rev, externalId: r.external_id,
});

export type Profile = {
  name?: string; sex?: "female" | "male" | "other"; age?: number; ageSaidOn?: string; birthDate?: string; birthYear?: number; heightCm?: number;
  aim?: string; trainingLikes?: string; trainingDislikes?: string; trainingLevel?: string; foodLikes?: string; foodDislikes?: string; foodStyle?: string;
  limits?: string; usualDay?: string; mainFocus?: string; equipment?: (Gear | "full_gym" | "none")[]; limitRegions?: Region[]; okRegions?: Region[]; wakeTime?: string; bedTime?: string; sleepNeedMinutes?: number; kcalTarget?: number; proteinTarget?: number; other?: string;
};
export const PROFILE_AREAS = {
  training: ["trainingLikes", "trainingDislikes", "trainingLevel", "equipment"], food: ["foodStyle", "foodLikes", "foodDislikes", "kcalTarget", "proteinTarget"], sleep: ["wakeTime", "bedTime", "sleepNeedMinutes"],
  focus: ["aim", "mainFocus", "usualDay"], body: ["name", "sex", "age", "ageSaidOn", "birthDate", "birthYear", "heightCm", "limits", "limitRegions", "okRegions", "other"],
} as const satisfies Record<string, readonly (keyof Profile)[]>;
export type ProfileArea = keyof typeof PROFILE_AREAS;

/** One document per area, so that each receipt can be undone on its own. The plain "profile" is what came first (a name from Apple, older data). */
export function readProfile(store: Store): Profile {
  const all: Record<string, unknown> = { ...store.doc<Profile>("profile") };
  for (const a of Object.keys(PROFILE_AREAS)) Object.assign(all, store.doc<object>(`profile.${a}`));
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null && v !== undefined)) as Profile;
}

/** What a lasting injury or condition rules out. A part the user says is fine to load is not ruled out. */
export function lastingLimits(p: Profile): Limits {
  // Named regions count on their own, also when no words came with them.
  const words = p.limits ?? "an injury they mentioned", read = p.limits ? readLimit(p.limits, true) : { regions: [], unclear: false }, regions = new Set([...(p.limitRegions ?? []), ...read.regions]);
  for (const r of p.okRegions ?? []) regions.delete(r);
  return { regions: new Map([...regions].map((r) => [r, words])), unclear: read.unclear && !p.limitRegions?.length && !p.okRegions?.length ? words : null };
}
/** Null when they never said what they can train with; then nothing is ruled out. */
export const gearOf = (p: Profile): Set<Gear> | null => (!p.equipment?.length || p.equipment.includes("full_gym") ? null : new Set(p.equipment.filter((g): g is Gear => g !== "none" && g !== "full_gym")));

/** Age today. A stated age grows with the years since it was said; a birth year is never made up from it. */
export function ageOf(p: Profile, today: string): number | null {
  const years = (from: string) => Number(today.slice(0, 4)) - Number(from.slice(0, 4)) - (today.slice(5) < from.slice(5) ? 1 : 0);
  if (p.birthDate) return years(p.birthDate);
  if (p.age != null) return p.age + (p.ageSaidOn ? Math.max(0, years(p.ageSaidOn)) : 0);
  return p.birthYear != null ? Number(today.slice(0, 4)) - p.birthYear : null;
}

export type Goal = { text?: string; targetKg?: number; photoKey?: string };
export type Settings = { timezone: string; language?: string; theme?: string };

/** One day after merging sources. Each value remembers where it came from, because HRV baselines must not mix methods. */
export type HealthDay = {
  date: string;
  sleep: { minutes: number | null; bedtime: string | null; wake: string | null; quality: number | null; source: Source } | null;
  hrv: { value: number; source: Source } | null;
  rhr: { value: number; source: Source } | null;
  steps: number | null; stepsSource: Source | null;
  weight: { kg: number; source: Source } | null;
};

export type HabitRow = { id: string; title: string; icon: string; perWeek: number | null; createdOn: string };

export type Snapshot = {
  now: Date; tz: string; today: string; time: string; from: string;
  entries: EntryRow[]; // ascending by date and time, without imported duplicates of something the user described
  health: Map<string, HealthDay>;
  habits: HabitRow[]; profile: Profile; goal: Goal | null;
};

const PRIORITY: Source[] = ["whoop", "apple_health", "chat"]; // a sensor beats what was said for sleep, steps and weight; the said value is kept

export function loadSnapshot(store: Store, tz: string, opts: { days: number; sources: Source[]; now?: Date }): Snapshot {
  const now = opts.now ?? new Date();
  const today = journalDate(tz, now);
  const from = addDays(today, -opts.days);
  const ok = new Set(opts.sources);
  const rows = store.all("SELECT * FROM entries WHERE deleted = 0 AND date >= ? ORDER BY date, time IS NULL, (time < '04:00'), time, created_at", from).map(toEntry).filter((e) => ok.has(e.source));
  const entries = dropImportedDuplicates(rows, tz);

  const health = new Map<string, HealthDay>();
  const day = (date: string) => {
    let d = health.get(date);
    if (!d) health.set(date, (d = { date, sleep: null, hrv: null, rhr: null, steps: null, stepsSource: null, weight: null }));
    return d;
  };
  const sensors = store.all("SELECT * FROM health_days WHERE date >= ?", from).filter((r) => ok.has(r.source));
  sensors.sort((a, b) => PRIORITY.indexOf(a.source) - PRIORITY.indexOf(b.source));
  for (const r of sensors) {
    const d = day(r.date), source = r.source as Source;
    if (r.sleep_min != null) d.sleep ??= { minutes: r.sleep_min, bedtime: r.bedtime, wake: r.wake, quality: null, source };
    const hrv = r.hrv_rmssd ?? r.hrv_sdnn;
    if (hrv != null) d.hrv ??= { value: hrv, source };
    if (r.rhr != null) d.rhr ??= { value: r.rhr, source };
    if (r.steps != null && d.steps === null) { d.steps = r.steps; d.stepsSource = source; }
    if (r.weight_kg != null) d.weight ??= { kg: r.weight_kg, source };
  }
  for (const e of entries) {
    if (e.kind === "sleep") {
      const s = e.data as SleepData, d = day(e.date);
      // What the user felt stays useful next to a measured night.
      if (d.sleep && d.sleep.source !== "chat") d.sleep.quality = s.quality ?? null;
      else d.sleep = { minutes: s.minutes ?? null, bedtime: s.bedtime ?? null, wake: s.wake ?? null, quality: s.quality ?? null, source: "chat" };
    }
    if (e.kind === "weight") {
      const d = day(e.date);
      if (!d.weight || d.weight.source === "chat") d.weight = { kg: (e.data as WeightData).kg, source: "chat" };
    }
  }
  const habits = store.all("SELECT * FROM habits WHERE deleted = 0 ORDER BY created_on, id").map((r) => ({ id: r.id, title: r.title, icon: r.icon, perWeek: r.per_week, createdOn: r.created_on }));
  return { now, tz, today, time: localParts(tz, now).time, from, entries, health, habits, profile: readProfile(store), goal: store.doc<Goal>("goal") };
}

/** A watch and the user often report the same session. The described one wins, because it has the sets, and takes the measured minutes. */
function dropImportedDuplicates(rows: EntryRow[], tz: string): EntryRow[] {
  const drop = new Set<string>(), workouts = rows.filter((r) => r.kind === "workout");
  const at = new Map(workouts.map((w) => [w.id, w.time ? journalInstant(w.date, w.time, tz).getTime() : null])); // real instants, so 23:50 and 00:10 are close
  const byDate = Map.groupBy(workouts, (w) => w.date);
  for (const e of workouts) {
    if (e.source === "chat") continue;
    const near = (x: EntryRow) => { const a = at.get(x.id)!, b = at.get(e.id)!; return a === null || b === null || Math.abs(a - b) <= 90 * 60_000; };
    const twin = byDate.get(e.date)!.find((x) => x !== e && !drop.has(x.id) && near(x) && (x.source === "chat" || (x.source !== e.source && x.source === "whoop")));
    if (!twin) continue;
    drop.add(e.id);
    if (twin.source === "chat" && twin.data.minutes == null) twin.data.minutes = e.data.minutes;
  }
  return rows.filter((r) => !drop.has(r.id));
}

export const ofKind = (s: Snapshot, kind: Kind, date?: string) => s.entries.filter((e) => e.kind === kind && (date === undefined || e.date === date));

export function foodOn(s: Snapshot, date: string) {
  const meals = ofKind(s, "meal", date);
  const sum = (k: "kcal" | "proteinG") => Math.round(meals.reduce((t, m) => t + ((m.data as MealData)[k] ?? 0), 0));
  return { kcal: sum("kcal"), proteinG: sum("proteinG"), meals: meals.length };
}

export function workoutMinutesOn(s: Snapshot, date: string): number | null {
  const mins = ofKind(s, "workout", date).map((w) => (w.data as WorkoutData).minutes).filter((m): m is number => m != null);
  return mins.length ? mins.reduce((a, b) => a + b, 0) : null;
}

export const workoutLogs = (s: Snapshot) => ofKind(s, "workout").map((e) => ({ date: e.date, time: e.time, loggedAt: e.createdAt, exercises: (e.data as WorkoutData).exercises ?? [] }));

/** Middle value; the mean of the two middle ones for an even count. */
export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** The person's usual value over up to 30 days before `date`, or null when there is too little to call it usual. */
export function usual(s: Snapshot, date: string, min: number, pick: (d: HealthDay) => number | null | undefined): number | null {
  const start = addDays(date, -30);
  const xs = [...s.health.values()].filter((d) => d.date < date && d.date >= start).map(pick).filter((x): x is number => x != null);
  return xs.length >= min ? median(xs) : null;
}
