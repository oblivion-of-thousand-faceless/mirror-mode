// "Why do I feel like this today?" Links last night and yesterday's choices to this morning's recovery,
// and finds the user's own patterns over the last month. Pure functions over journal rows.
import type { Energy } from "./insights.ts";

export type Night = {
  date: string; // the morning the sleep ended on
  sleepMin: number | null;
  sleepNeedMin: number | null;
  recovery: number | null;
  hrv: number | null;
  rhr: number | null;
  strain: number | null; // strain of that calendar day
  bedtime: string | null; // HH:MM
  wake: string | null;
  performance: number | null;
  consistency: number | null;
};

export type DayFood = { date: string; kcal: number; lastMealTime: string | null; lastMealName: string | null; lastMealKcal: number | null };
export type DayWorkout = { date: string; kind: string | null; sets: number };

export type Cause = { key: string; icon: string; tone: "bad" | "good" | "neutral"; text: string };

export type Today = {
  food: { eaten: number; target: number; left: number; proteinG: number; proteinTarget: number };
  train: Energy["train"];
  sleep: { minutes: number | null; needMin: number | null; performance: number | null; bedtime: string | null; wake: string | null; usualBedtime: string | null } | null;
  body: { recovery: number | null; usualRecovery: number | null; hrv: number | null; usualHrv: number | null; rhr: number | null; usualRhr: number | null; strainYesterday: number | null } | null;
  headline: string;
  causes: Cause[];
  pattern: string | null;
};

// True median, rounded: the web app's "vs usual" chips use the same number.
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const g = (n: number) => Math.round(n).toLocaleString("en-US").replace(/,/g, " ");

/** Minutes after 18:00, so 23:30 < 00:40 < 02:00. */
export function nightMin(hm: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hm ?? "");
  if (!m) return null;
  return (Number(m[1]) * 60 + Number(m[2]) - 18 * 60 + 1440) % 1440;
}
const fromNightMin = (n: number) => {
  const t = (Math.round(n) + 18 * 60) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
const dur = (min: number) => {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? (m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`) : `${m} min`;
};
const prevDate = (iso: string) => new Date(Date.parse(`${iso}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Gap between a day's last meal and the bedtime that followed it, in minutes. */
function mealGap(food: DayFood | undefined, bed: string | null): number | null {
  const m = nightMin(food?.lastMealTime ?? null), b = nightMin(bed);
  if (m == null || b == null) return null;
  // A meal before 18:00 wraps past midnight on this scale; shift it back to the same evening.
  return b - (m > 12 * 60 ? m - 1440 : m);
}

export function explainToday(i: {
  today: string;
  nights: Night[]; // last ~30 mornings, any order
  foods: DayFood[]; // last ~30 days
  workouts: DayWorkout[];
  energy: Energy;
  plan: { kcal: number; proteinG: number };
  eatenToday: number;
  proteinToday: number;
}): Today {
  const byDate = new Map(i.nights.map((n) => [n.date, n]));
  const foodBy = new Map(i.foods.map((f) => [f.date, f]));
  const yesterday = prevDate(i.today);
  const night = byDate.get(i.today) ?? null;
  const past = i.nights.filter((n) => n.date < i.today).slice(-14);

  const usualBed = median(past.map((n) => nightMin(n.bedtime)).filter((x): x is number => x != null));
  const usualRec = median(past.map((n) => n.recovery).filter((x): x is number => x != null));
  const usualHrv = median(past.map((n) => (n.hrv == null ? null : Math.round(n.hrv))).filter((x): x is number => x != null));
  const usualRhr = median(past.map((n) => n.rhr).filter((x): x is number => x != null));

  const target = i.plan.kcal + i.energy.eat.delta;
  const causes: Cause[] = [];

  // Last night.
  const bed = nightMin(night?.bedtime ?? null);
  if (bed != null && usualBed != null) {
    const late = bed - usualBed;
    if (late >= 45) causes.push({ key: "late_bed", icon: "moon.zzz", tone: "bad", text: `Bed at ${night!.bedtime}, ${dur(late)} later than usual (${fromNightMin(usualBed)})` });
    else if (Math.abs(late) <= 20 && (night?.recovery ?? 0) >= (usualRec ?? 100) && (night?.sleepNeedMin ?? 480) - (night?.sleepMin ?? 0) < 45) causes.push({ key: "on_time", icon: "moon", tone: "good", text: `Bed on time (${night!.bedtime}), recovery above usual` });
  }
  if (night?.sleepMin != null) {
    const need = night.sleepNeedMin ?? 480;
    if (need - night.sleepMin >= 45) causes.push({ key: "short_sleep", icon: "bed.double", tone: "bad", text: `Slept ${dur(night.sleepMin)} of ${dur(need)} needed` });
  }

  // Yesterday.
  const yFood = foodBy.get(yesterday);
  const gap = mealGap(yFood, night?.bedtime ?? null);
  if (gap != null && gap < 150 && (yFood?.lastMealKcal ?? 0) >= 300)
    causes.push({ key: "late_meal", icon: "fork.knife", tone: "bad", text: `Last meal at ${yFood!.lastMealTime} (${g(yFood!.lastMealKcal!)} kcal), ${dur(Math.max(0, gap))} before bed` });
  if (yFood && yFood.kcal - i.plan.kcal > 300)
    causes.push({ key: "overate", icon: "flame", tone: "bad", text: `Yesterday ${g(yFood.kcal)} kcal, ${g(yFood.kcal - i.plan.kcal)} over plan` });
  const yWork = i.workouts.find((w) => w.date === yesterday);
  if (yWork && yWork.sets >= 12) causes.push({ key: "session", icon: "dumbbell", tone: "neutral", text: `${(yWork.kind ?? "Hard").replace(/^./, (c) => c.toUpperCase())} day yesterday, ${yWork.sets} sets` });

  // What it did to the body this morning.
  if (night?.recovery != null && usualRec != null) {
    const d = night.recovery - usualRec;
    const hrv = night.hrv != null && usualHrv != null ? ` · HRV ${Math.round(night.hrv)} vs ${Math.round(usualHrv)} ms` : "";
    if (d <= -8) causes.push({ key: "recovery", icon: "heart", tone: "bad", text: `Recovery ${night.recovery}%, usually ${usualRec}%${hrv}` });
    else if (d >= 8) causes.push({ key: "recovery", icon: "heart", tone: "good", text: `Recovery ${night.recovery}%, above your usual ${usualRec}%${hrv}` });
  }

  const bad = causes.filter((c) => c.tone === "bad" && c.key !== "recovery");
  const name: Record<string, string> = { late_bed: "the late bedtime", short_sleep: "short sleep", late_meal: "the late meal", overate: "yesterday's extra food" };
  const headline =
    night?.recovery != null && usualRec != null && night.recovery <= usualRec - 8 && bad.length
      ? `Less energy today, mostly from ${bad.slice(0, 2).map((c) => name[c.key] ?? c.key).join(" and ")}.`
      : night?.recovery != null && usualRec != null && night.recovery >= usualRec + 8
        ? bad.some((c) => c.key === "short_sleep")
          ? "Recovery is high, but sleep was short: aim for an earlier night."
          : "Good night: more energy than usual today."
        : bad.length ? `Watch ${name[bad[0].key] ?? "this"}; energy is about usual.` : "A normal day: energy about usual.";

  return {
    food: { eaten: Math.round(i.eatenToday), target, left: Math.round(target - i.eatenToday), proteinG: Math.round(i.proteinToday), proteinTarget: i.plan.proteinG },
    train: i.energy.train,
    sleep: night ? { minutes: night.sleepMin, needMin: night.sleepNeedMin, performance: night.performance, bedtime: night.bedtime, wake: night.wake, usualBedtime: usualBed != null ? fromNightMin(usualBed) : null } : null,
    body: night ? { recovery: night.recovery, usualRecovery: usualRec, hrv: night.hrv, usualHrv: usualHrv != null ? Math.round(usualHrv) : null, rhr: night.rhr, usualRhr, strainYesterday: byDate.get(yesterday)?.strain ?? null } : null,
    headline,
    causes,
    pattern: findPattern(i.nights, foodBy),
  };
}

/** The user's own pattern over the last month: what late nights and late meals do to recovery. */
export function findPattern(nights: Night[], foodBy: Map<string, DayFood>): string | null {
  const withRec = nights.filter((n) => n.recovery != null);
  const beds = withRec.map((n) => nightMin(n.bedtime)).filter((x): x is number => x != null);
  const usual = median(beds);
  const candidates: { diff: number; text: string }[] = [];
  if (usual != null) {
    const cut = Math.round((usual + 45) / 15) * 15; // a round clock time reads better: 00:15, not 00:13
    const late = withRec.filter((n) => (nightMin(n.bedtime) ?? -1) >= cut).map((n) => n.recovery!);
    const rest = withRec.filter((n) => { const b = nightMin(n.bedtime); return b != null && b < cut; }).map((n) => n.recovery!);
    if (late.length >= 2 && rest.length >= 3) {
      const a = mean(late)!, b = mean(rest)!;
      candidates.push({ diff: b - a, text: `Your pattern: after bed past ${fromNightMin(cut)}, recovery averages ${Math.round(a)}% vs ${Math.round(b)}% (${late.length} of ${late.length + rest.length} nights).` });
    }
  }
  const lateMeal: number[] = [], earlyMeal: number[] = [];
  for (const n of withRec) {
    const gap = mealGap(foodBy.get(prevDate(n.date)), n.bedtime);
    if (gap == null) continue;
    (gap < 150 ? lateMeal : earlyMeal).push(n.recovery!);
  }
  if (lateMeal.length >= 2 && earlyMeal.length >= 3) {
    const a = mean(lateMeal)!, b = mean(earlyMeal)!;
    candidates.push({ diff: b - a, text: `Your pattern: eating within 2.5 h of bed, recovery averages ${Math.round(a)}% vs ${Math.round(b)}%.` });
  }
  const best = candidates.filter((c) => c.diff >= 8).sort((x, y) => y.diff - x.diff)[0];
  return best?.text ?? null;
}
