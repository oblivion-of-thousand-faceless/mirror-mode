// Muscle load and strength trend from logged sets. Pure functions.
import { daysBetween, journalInstant } from "./time.ts";
import type { MuscleState } from "./types.ts";

export const MUSCLES = [
  "chest", "shoulders", "biceps", "triceps", "forearms", "traps", "upper_back", "lats",
  "lower_back", "abs", "obliques", "glutes", "quads", "hamstrings", "adductors", "calves",
] as const;
export type Muscle = (typeof MUSCLES)[number];

export type SetLog = { reps?: number; seconds?: number; weightKg?: number | null };
/** `move` is the catalogue id when it was one of ours; `weightPer` says whether a weight is everything lifted or one hand's share. */
export type ExerciseLog = { name: string; move?: string; muscle: Muscle; secondary?: Muscle[]; weightPer?: "total" | "hand"; sets: SetLog[] };
export type WorkoutLog = { date: string; time: string | null; loggedAt: string | null; exercises: ExerciseLog[] };

/** When a workout happened. Without a stated time the moment it was logged is used if it was the same day, else the evening. */
function instantOf(w: WorkoutLog, tz: string) {
  if (w.time) return journalInstant(w.date, w.time, tz).getTime();
  const evening = journalInstant(w.date, "18:00", tz).getTime();
  const logged = w.loggedAt ? Date.parse(w.loggedAt) : NaN;
  return Math.abs(logged - evening) < 12 * 3_600_000 ? Math.min(logged, evening) : evening;
}

/** Fatigue fades with a time constant of about 36 h; six hard sets just now count as fully loaded. Helpers count half. */
export function muscleStates(workouts: WorkoutLog[], today: string, now: Date, tz: string): MuscleState[] {
  const acc = new Map<Muscle, { fatigue: number; week: number; last: number }>();
  for (const w of workouts) {
    const at = instantOf(w, tz);
    const hours = Math.max(0, (now.getTime() - at) / 3_600_000);
    if (hours > 35 * 24) continue;
    for (const ex of w.exercises) {
      for (const [m, share] of [[ex.muscle, 1], ...(ex.secondary ?? []).filter((s) => s !== ex.muscle).map((s) => [s, 0.5])] as [Muscle, number][]) {
        const a = acc.get(m) ?? { fatigue: 0, week: 0, last: 0 };
        a.fatigue += ex.sets.length * share * Math.exp(-hours / 36);
        if (hours <= 7 * 24) a.week += ex.sets.length * share;
        if (share === 1) a.last = Math.max(a.last, at);
        acc.set(m, a);
      }
    }
  }
  const lifts = collectLifts(workouts, today);
  return MUSCLES.map((id) => {
    const a = acc.get(id);
    return {
      id, load: a ? Math.round(Math.min(1, a.fatigue / 6) * 100) / 100 : 0, sets7d: a ? Math.round(a.week * 2) / 2 : 0,
      lastTrained: a?.last ? new Date(a.last).toISOString() : null, hoursSince: a?.last ? Math.max(0, Math.round((now.getTime() - a.last) / 3_600_000)) : null,
      ...trendOf(lifts.filter((l) => l.muscle === id), today, Boolean(a)),
    };
  });
}

type Lift = { name: string; muscle: Muscle; first: number; last: number; firstSet: string; lastSet: string; firstDate: string; lastDate: string; sessions: number };

/** First and latest session of each exercise in five weeks, by estimated one-rep max (Epley); bodyweight moves by reps. */
function collectLifts(workouts: WorkoutLog[], today: string): Lift[] {
  const best = new Map<string, { name: string; muscle: Muscle; date: string; v: number; set: string }>();
  for (const w of workouts) {
    const age = daysBetween(w.date, today);
    if (age < 0 || age >= 35) continue;
    for (const ex of w.exercises) for (const s of ex.sets) {
      // Held for time, with a weight, or by repetitions: three things that are never compared with each other.
      const kg = s.reps ? (s.weightKg ?? 0) : 0, v = s.reps ? (kg > 0 ? kg * (1 + s.reps / 30) : s.reps) : (s.seconds ?? 0);
      if (!(v > 0)) continue;
      const key = `${ex.move ?? ex.name.toLowerCase().trim()}|${kg > 0 ? `kg ${ex.weightPer ?? ""}` : s.reps ? "bw" : "s"}|${w.date}`;
      if (v > (best.get(key)?.v ?? 0)) best.set(key, { name: ex.name, muscle: ex.muscle, date: w.date, v, set: kg > 0 ? `${kg} kg × ${s.reps}` : s.reps ? `${s.reps} reps` : `${s.seconds} s` });
    }
  }
  const lifts = new Map<string, Lift>();
  for (const [key, b] of [...best].sort((x, y) => x[1].date.localeCompare(y[1].date))) {
    const k = key.slice(0, key.lastIndexOf("|"));
    const l = lifts.get(k);
    if (!l) lifts.set(k, { name: b.name, muscle: b.muscle, first: b.v, last: b.v, firstSet: b.set, lastSet: b.set, firstDate: b.date, lastDate: b.date, sessions: 1 });
    else Object.assign(l, { last: b.v, lastSet: b.set, lastDate: b.date, sessions: l.sessions + 1 });
  }
  return [...lifts.values()];
}

/** "none" means nothing was measured; only a measured drop is "down". */
function trendOf(lifts: Lift[], today: string, helped: boolean): Pick<MuscleState, "trend" | "trendPct" | "note"> {
  const none = (note: string) => ({ trend: "none" as const, trendPct: null, note });
  if (!lifts.length) return none(helped ? "Only worked as a helper lately" : "No sets logged in the last 5 weeks");
  const lastDate = lifts.map((l) => l.lastDate).sort().at(-1)!;
  if (daysBetween(lastDate, today) > 21) return none("Last trained more than 3 weeks ago");
  const repeated = lifts.filter((l) => l.sessions >= 2);
  if (!repeated.length) return none(`One session so far: ${lifts[0]!.name} ${lifts[0]!.lastSet}`);
  const pct = (repeated.reduce((s, l) => s + (l.last - l.first) / l.first, 0) / repeated.length) * 100;
  const main = repeated.reduce((a, b) => (Math.abs(b.last / b.first - 1) > Math.abs(a.last / a.first - 1) ? b : a));
  const days = Math.max(1, daysBetween(main.firstDate, main.lastDate));
  const span = days >= 14 ? `${Math.round(days / 7)} weeks` : `${days} days, early read`;
  const note = `${main.name} ${main.firstSet} to ${main.lastSet} in ${span}`;
  return { trend: pct > 2 ? "up" : pct < -2 ? "down" : "flat", trendPct: Math.round(pct * 10) / 10, note };
}

/** 0..1, the mean of the three most loaded muscles. */
export const overallLoad = (m: MuscleState[]) => m.map((x) => x.load).sort((a, b) => b - a).slice(0, 3).reduce((s, x) => s + x, 0) / 3;
