// Energy for a day, 0 to 100. It needs at least two real inputs, one of them about that very day; otherwise there is no score.
import { muscleStates, overallLoad } from "./muscles.ts";
import { foodOn, ofKind, usual, workoutLogs, type MoodData, type Snapshot } from "./snapshot.ts";
import { addDays, fmtMinutes, journalInstant } from "./time.ts";
import type { Energy } from "./types.ts";

const clamp = (x: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
const BASELINE_DAYS = 7; // fewer days say more about chance than about the person

export function energyOn(s: Snapshot, date: string): Energy | null {
  const d = s.health.get(date);
  const parts: (Energy["parts"][number] & { weight: number })[] = [];
  const add = (id: string, label: string, weight: number, value: number, text: string) => parts.push({ id, label, weight, value: Math.round(clamp(value)), text });

  const slept = d?.sleep?.minutes ?? null;
  if (slept != null) {
    const usualMin = usual(s, date, 5, (x) => x.sleep?.minutes);
    // Being used to short nights does not make them enough, so the yardstick never drops under 7 hours.
    const need = s.profile.sleepNeedMinutes ?? Math.max(420, usualMin ?? 450);
    const against = s.profile.sleepNeedMinutes ? `you need about ${fmtMinutes(need)}` : usualMin ? `your usual is ${fmtMinutes(usualMin)}` : "7 to 9 h suits most adults";
    add("sleep", "Sleep", 0.3, (slept / need) * 100, `${fmtMinutes(slept)}, ${against}`);
  }
  if (d?.hrv) {
    const { source, value } = d.hrv;
    const base = usual(s, date, BASELINE_DAYS, (x) => (x.hrv?.source === source ? x.hrv.value : null));
    if (base) add("hrv", "Heart rate variability", 0.3, 65 + (value / base - 1) * 175, `${Math.round(value)} ms, your usual is ${Math.round(base)}`);
  }
  if (d?.rhr) {
    const { source, value } = d.rhr;
    const base = usual(s, date, BASELINE_DAYS, (x) => (x.rhr?.source === source ? x.rhr.value : null));
    if (base) add("restingHr", "Resting heart rate", 0.1, 75 - (value - base) * 5, `${Math.round(value)} bpm, your usual is ${Math.round(base)}`);
  }
  const said = ofKind(s, "mood", date).map((e) => (e.data as MoodData).energy).filter((x): x is number => x != null).at(-1);
  if (said != null) add("self", "How you feel", 0.25, ((said - 1) / 4) * 100, `You said ${said} out of 5`);

  // Everything above describes the day itself. What follows only adds context.
  const aboutToday = parts.length;
  const recent = workoutLogs(s).filter((w) => w.exercises.length && w.date < date && w.date >= addDays(date, -3));
  if (recent.length) {
    const load = overallLoad(muscleStates(recent, date, journalInstant(date, "08:00", s.tz), s.tz));
    add("load", "Muscles", 0.15, (1 - load) * 100, load > 0.5 ? "Still loaded from recent sets" : load > 0.2 ? "Partly recovered" : "Recovered");
  }
  const target = s.profile.kcalTarget, yesterday = foodOn(s, addDays(date, -1));
  if (target && yesterday.meals >= 2) {
    const short = target - yesterday.kcal;
    add("fuel", "Food yesterday", 0.1, 100 - (Math.max(0, short - 400) / 600) * 60, short > 400 ? `About ${Math.round(short / 50) * 50} kcal under your target` : "Enough");
  }
  if (aboutToday === 0 || parts.length < 2) return null;

  const weight = parts.reduce((t, p) => t + p.weight, 0);
  let score = Math.round(parts.reduce((t, p) => t + p.value * p.weight, 0) / weight);
  if (slept != null && slept < 300) score = Math.min(score, 50); // one good signal does not cancel a very short night
  const has = (id: string) => parts.some((p) => p.id === id);
  return {
    score, label: score >= 80 ? "High" : score >= 60 ? "Good" : score >= 40 ? "Moderate" : "Low",
    confidence: parts.length >= 4 && has("sleep") && has("hrv") ? "high" : parts.length >= 3 ? "medium" : "low",
    parts: parts.map(({ weight: _, ...p }) => p),
  };
}
