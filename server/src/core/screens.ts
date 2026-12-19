// What the app's screens show, computed from the snapshot. No model calls.
import { energyOn } from "./energy.ts";
import { quality, say, setsWord, type Lang, type Word } from "../i18n.ts";
import { muscleStates } from "./muscles.ts";
import {
  foodOn, median, ofKind, usual, workoutLogs, workoutMinutesOn,
  type EntryRow, type FocusData, type HabitData, type HealthDay, type MealData, type MoodData, type NoteData, type SleepData, type Snapshot, type WeightData, type WorkoutData,
} from "./snapshot.ts";
import { addDays, dayKey, fmtMinutes } from "./time.ts";
import type { Cause, Entry, Habit, Series, Today } from "./types.ts";

const round1 = (x: number) => Math.round(x * 10) / 10;
const trim = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** One line about an entry, used for Entry rows, receipts and the agents' facts, so all three always say the same. */
export function describeEntry(e: Pick<EntryRow, "kind" | "data">, habits: { id: string; title: string }[] = [], lang: Lang = "en"): { title: string; detail: string | null } {
  const join = (xs: (string | null | undefined | false)[]) => xs.filter(Boolean).join(", ") || null;
  const t = (key: Word, ...args: (string | number)[]) => say(lang, key, ...args);
  switch (e.kind) {
    case "meal": {
      const m = e.data as MealData;
      const numbers = join([m.kcal != null && t("kcal", Math.round(m.kcal)), m.proteinG != null && t("protein", Math.round(m.proteinG))]);
      return { title: m.name, detail: numbers && m.estimate ? t("estimate", numbers) : numbers };
    }
    case "workout": {
      const w = e.data as WorkoutData;
      const sets = (w.exercises ?? []).reduce((n, x) => n + x.sets.length, 0);
      return { title: w.title, detail: join([w.minutes != null && t("min", Math.round(w.minutes)), sets > 0 && setsWord(lang, sets), w.kcal != null && t("kcal", Math.round(w.kcal))]) };
    }
    case "weight": return { title: t("kg", round1((e.data as WeightData).kg)), detail: null };
    case "sleep": {
      const s = e.data as SleepData;
      const range = s.bedtime && s.wake ? t("range", s.bedtime, s.wake) : s.bedtime ? t("bed", s.bedtime) : s.wake ? t("up", s.wake) : null;
      const length = s.minutes != null ? t("sleepOf", fmtMinutes(s.minutes, lang)) : null;
      return { title: length ? (s.approximate ? t("about", length) : length) : t("sleep"), detail: join([range, s.quality != null && quality(lang, s.quality)]) };
    }
    case "mood": {
      const m = e.data as MoodData;
      const word = m.mood ? m.mood.charAt(0).toUpperCase() + m.mood.slice(1) : null;
      return { title: word ?? (m.energy != null ? t("EnergyOf", m.energy) : t("mood")), detail: join([word && m.energy != null && t("energyOf", m.energy), m.moodScore != null && t("moodOf", m.moodScore), m.notes && trim(m.notes, 90)]) };
    }
    case "habit": {
      const h = e.data as HabitData;
      return { title: habits.find((x) => x.id === h.habitId)?.title ?? t("habit"), detail: join([t(h.done ? "habitDone" : "habitNot"), h.notes && trim(h.notes, 90)]) };
    }
    case "focus": {
      const f = e.data as FocusData;
      return { title: f.title, detail: join([f.minutes != null && fmtMinutes(f.minutes, lang), f.done === true && t("finished"), f.notes && trim(f.notes, 90)]) };
    }
    case "note": return { title: trim((e.data as NoteData).text, 80), detail: null };
  }
}

export function habitsToday(s: Snapshot): Habit[] {
  const logs = ofKind(s, "habit");
  return s.habits.map((h) => {
    const on = (date: string): boolean | null => {
      const own = logs.filter((l) => (l.data as HabitData).habitId === h.id && l.date === date);
      // Null means nothing was said about that day. Only "I did not" is false, so silence never looks like failure.
      return own.length ? own.some((l) => (l.data as HabitData).done) : null;
    };
    const last7 = Array.from({ length: 7 }, (_, i) => on(addDays(s.today, i - 6)));
    return { id: h.id, title: h.title, icon: h.icon, last7, doneToday: last7[6] === true, perWeek: h.perWeek };
  });
}

/** Up to three plain reasons behind the day. Only facts, most useful first. */
export function causesToday(s: Snapshot, constraints: { text: string; area: string }[]): Cause[] {
  const out: Cause[] = constraints.slice(0, 1).map((c) => ({ tone: "neutral" as const, text: `Planned around: ${c.text}` }));
  const d = s.health.get(s.today);
  const slept = d?.sleep?.minutes ?? null, usualSleep = usual(s, s.today, 5, (x) => x.sleep?.minutes);
  if (slept != null) {
    if (slept < 360) out.push({ tone: "bad", text: `Short night: ${fmtMinutes(slept)}` });
    else if (usualSleep && slept - usualSleep >= 45) out.push({ tone: "good", text: `${fmtMinutes(slept - usualSleep)} more sleep than usual` });
    else if (usualSleep && usualSleep - slept >= 45) out.push({ tone: "bad", text: `${fmtMinutes(usualSleep - slept)} less sleep than usual` });
    else if (slept >= 420) out.push({ tone: "good", text: `A solid night: ${fmtMinutes(slept)}` });
  }
  if (d?.hrv) {
    const base = usual(s, s.today, 7, (x) => (x.hrv?.source === d.hrv!.source ? x.hrv.value : null));
    const r = base ? d.hrv.value / base : 1;
    if (r <= 0.88) out.push({ tone: "bad", text: "Heart rate variability is below your usual" });
    if (r >= 1.12) out.push({ tone: "good", text: "Heart rate variability is above your usual" });
  }
  const yesterday = ofKind(s, "workout", addDays(s.today, -1))[0];
  if (yesterday) out.push({ tone: "neutral", text: `Yesterday: ${(yesterday.data as WorkoutData).title}` });
  return out.slice(0, 3);
}

/** The computed part of Today. Plan, state and connection are added by the Person. */
export function todayNumbers(s: Snapshot): Pick<Today, "energy" | "sleep" | "food" | "movement" | "habits"> {
  const d = s.health.get(s.today);
  const usualSleep = usual(s, s.today, 5, (x) => x.sleep?.minutes), usualSteps = usual(s, s.today, 5, (x) => x.steps);
  const minutes = workoutMinutesOn(s, s.today);
  return {
    energy: energyOn(s, s.today),
    sleep: d?.sleep?.minutes != null
      ? { minutes: d.sleep.minutes, usualMinutes: usualSleep && Math.round(usualSleep), bedtime: d.sleep.bedtime, wake: d.sleep.wake, source: d.sleep.source } : null,
    food: { ...foodOn(s, s.today), kcalTarget: s.profile.kcalTarget ?? null, proteinTarget: s.profile.proteinTarget ?? null },
    movement: d?.steps != null || minutes != null ? { steps: d?.steps ?? null, usualSteps: usualSteps && Math.round(usualSteps), workoutMinutes: minutes } : null,
    habits: habitsToday(s),
  };
}

export function entriesOn(s: Snapshot, date: string, lang: Lang = "en"): Entry[] {
  const out: Entry[] = s.entries.filter((e) => e.date === date).map((e) => ({ id: e.id, area: e.area, kind: e.kind, time: e.time, ...describeEntry(e, s.habits, lang), photoKey: e.photoKey, source: e.source }));
  const d = s.health.get(date);
  const measured = (kind: string, area: Entry["area"], time: string | null, title: string, detail: string | null, source: Entry["source"]) =>
    out.push({ id: `health:${date}:${kind}`, area, kind, time, title, detail, photoKey: null, source });
  if (d?.sleep?.minutes != null && d.sleep.source !== "chat") measured("sleep", "sleep", d.sleep.wake, say(lang, "sleepOf", fmtMinutes(d.sleep.minutes, lang)), d.sleep.bedtime && d.sleep.wake ? say(lang, "range", d.sleep.bedtime, d.sleep.wake) : null, d.sleep.source);
  if (d?.weight && d.weight.source !== "chat") measured("weight", "body", null, say(lang, "kg", round1(d.weight.kg)), null, d.weight.source);
  if (d?.steps != null) measured("steps", "body", null, say(lang, "steps", d.steps), null, d.stepsSource ?? "apple_health");
  // After midnight is still the same evening; entries without a time go last.
  return out.sort((a, b) => dayKey(a.time).localeCompare(dayKey(b.time)));
}

const byDate = (s: Snapshot) => [...s.health.values()].sort((a, b) => a.date.localeCompare(b.date));

export function bodyScreen(s: Snapshot) {
  let trend: number | null = null;
  const points = byDate(s).filter((d) => d.weight).map((d) => {
    const kg = d.weight!.kg;
    trend = trend === null ? kg : trend + 0.25 * (kg - trend);
    return { date: d.date, kg: round1(kg), trend: round1(trend) };
  });
  const last = points.at(-1);
  return {
    // Two weigh-ins are noise, so there is no trend weight before the third.
    weight: { points, latestKg: last?.kg ?? null, trendKg: points.length >= 3 ? last!.trend : null, goalKg: s.goal?.targetKg ?? null },
    muscles: muscleStates(workoutLogs(s), s.today, s.now, s.tz),
    goal: s.goal ? { text: s.goal.text ?? null, targetKg: s.goal.targetKg ?? null, photoKey: s.goal.photoKey ?? null } : null,
  };
}

export const SERIES_IDS = ["sleep", "energy", "mood", "weight", "protein", "steps", "hrv", "restingHr", "focus"] as const;

const quantile = (xs: number[], q: number) => {
  const a = [...xs].sort((x, y) => x - y), i = (a.length - 1) * q, lo = Math.floor(i);
  return a[lo]! + ((a[lo + 1] ?? a[lo]!) - a[lo]!) * (i - lo);
};

/** `start` is the first day shown; the snapshot must reach further back, because usual values need earlier days. */
export function trends(s: Snapshot, start: string): Series[] {
  const days = byDate(s).filter((d) => d.date >= start && d.date <= s.today);
  const pick = (f: (d: HealthDay) => number | null | undefined) => days.flatMap((d) => { const v = f(d); return v == null ? [] : [{ date: d.date, value: v }]; });
  const dates: string[] = [];
  for (let d = start; d <= s.today; d = addDays(d, 1)) dates.push(d);
  const perDay = (f: (date: string) => number | null) => dates.flatMap((date) => { const v = f(date); return v === null ? [] : [{ date, value: v }]; });
  // One chart shows one method of measuring HRV: the source with the most days.
  const hrvDays = days.filter((d) => d.hrv), whoop = hrvDays.filter((d) => d.hrv!.source === "whoop").length;
  const hrvSource = whoop * 2 > hrvDays.length ? "whoop" : "apple_health";

  const make = (id: string, title: string, unit: string, area: Series["area"], points: { date: string; value: number }[], round = 0): Series | null => {
    if (points.length < 3) return null;
    const r = (x: number) => Math.round(x * 10 ** round) / 10 ** round;
    const xs = points.map((p) => p.value), enough = xs.length >= 7;
    return {
      id, title, unit, area, points: points.map((p) => ({ date: p.date, value: r(p.value) })),
      usualLow: enough ? r(quantile(xs, 0.25)) : null, usualHigh: enough ? r(quantile(xs, 0.75)) : null, summary: summarise(points, s.today, unit, r, id),
    };
  };
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return [
    make("sleep", "Sleep", "h", "sleep", pick((d) => (d.sleep?.minutes != null ? d.sleep.minutes / 60 : null)), 1),
    make("energy", "Energy", "", "mind", perDay((d) => energyOn(s, d)?.score ?? null)),
    make("mood", "Mood", "of 5", "mind", perDay((d) => mean(ofKind(s, "mood", d).map((e) => (e.data as MoodData).moodScore).filter((x): x is number => x != null))), 1),
    make("weight", "Weight", "kg", "body", pick((d) => d.weight?.kg), 1),
    // A day is over before its protein is compared, so today is left out.
    make("protein", "Protein", "g", "food", perDay((d) => (d < s.today && ofKind(s, "meal", d).some((m) => (m.data as MealData).proteinG != null) ? foodOn(s, d).proteinG : null))),
    make("steps", "Steps", "", "body", pick((d) => (d.date < s.today ? d.steps : null))),
    make("hrv", "Heart rate variability", "ms", "body", pick((d) => (d.hrv?.source === hrvSource ? d.hrv.value : null))),
    make("restingHr", "Resting heart rate", "bpm", "body", pick((d) => d.rhr?.value)),
    make("focus", "Focus time", "min", "focus", perDay((d) => { const m = ofKind(s, "focus", d).map((e) => (e.data as FocusData).minutes ?? 0).reduce((a, b) => a + b, 0); return m || null; })),
  ].filter((x): x is Series => x !== null);
}

function summarise(points: { date: string; value: number }[], today: string, unit: string, r: (x: number) => number, id: string) {
  const u = unit && unit !== "of 5" ? ` ${unit}` : unit === "of 5" ? " of 5" : "";
  if (id === "weight") {
    const change = r(points.at(-1)!.value - points[0]!.value);
    return change === 0 ? `Steady at ${r(points.at(-1)!.value)}${u}.` : `${change > 0 ? "Up" : "Down"} ${Math.abs(change)}${u} since ${shortDate(points[0]!.date)}.`;
  }
  const typical = `Usually around ${r(median(points.map((p) => p.value))!)}${u}.`;
  const week = addDays(today, -7), before = addDays(today, -14);
  const a = points.filter((p) => p.date > week).map((p) => p.value), b = points.filter((p) => p.date > before && p.date <= week).map((p) => p.value);
  if (a.length < 3 || b.length < 3) return typical;
  const ma = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length;
  if (Math.abs(ma - mb) < Math.abs(mb) * 0.04) return `${typical} This week is like the last.`;
  return `${typical} This week ${r(ma)}${u}, the week before ${r(mb)}${u}.`;
}
const shortDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
