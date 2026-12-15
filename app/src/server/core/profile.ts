// Everything the "Me" tab shows, computed straight from the journal. No model calls, so it is instant.
import type { Db } from "./db.ts";
import type { Settings } from "./settings.ts";
import { journalDate, localParts } from "./time.ts";
import { bodyFatFromBmi, energy, project, type HealthDay } from "./insights.ts";
import { explainToday, type Night } from "./today.ts";

export const MUSCLES = [
  "chest", "shoulders", "biceps", "triceps", "forearms", "traps", "upper_back", "lats",
  "lower_back", "abs", "obliques", "glutes", "quads", "hamstrings", "adductors", "calves",
] as const;
type Muscle = (typeof MUSCLES)[number];

// Loose names coaches might write → canonical group.
const ALIASES: Record<string, Muscle> = {
  pecs: "chest", delts: "shoulders", "front delts": "shoulders", "rear delts": "shoulders", "side delts": "shoulders",
  back: "upper_back", "upper back": "upper_back", rhomboids: "upper_back", "lower back": "lower_back", erectors: "lower_back",
  core: "abs", abdominals: "abs", legs: "quads", quadriceps: "quads", hams: "hamstrings", glute: "glutes", calf: "calves",
  trapezius: "traps", latissimus: "lats", arms: "biceps",
};

function canonical(m: string | null): Muscle | null {
  if (!m) return null;
  const k = m.toLowerCase().trim().replace(/-/g, "_");
  if ((MUSCLES as readonly string[]).includes(k)) return k as Muscle;
  return ALIASES[k.replace(/_/g, " ")] ?? null;
}

export type MuscleState = {
  id: Muscle;
  load: number; // 0..1, how much fatigue is left from recent sets
  recovery: number; // 0..100
  weeklySets: number;
  lastTrained: string | null; // ISO date
  hoursSince: number | null;
  state: "fresh" | "recovering" | "ready";
  focus: boolean; // emphasised by the goal
  trend: "up" | "flat" | "down" | "none"; // getting stronger, holding, getting weaker
  trendPct: number | null; // change in estimated 1-rep max over the window
  trendNote: string;
};

type Row = Record<string, any>;

/** What the profile needs that doesn't live in journal tables: the goal, coach headlines and media links. */
export type ProfileContext = {
  goal: { target_kg?: number; look?: string; focus?: string[]; photo?: string; set_on?: string } | null;
  summary: { text: string; at: string } | null;
  gymNext: string[];
  foodNext: string[];
  mediaUrl: (key: string | null | undefined) => string | null;
};

const lines = (text: string | null | undefined, max: number) =>
  (text ?? "").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).slice(0, max);
export const headlines = { lines };

export function buildProfile(db: Db, cfg: Settings, ctx: ProfileContext) {
  const mediaUrl = ctx.mediaUrl;
  {
    const today = journalDate(cfg.timezone);
    const now = Date.now();
    const plan = { kcal: cfg.plan.kcal, proteinG: cfg.plan.proteinG };
    const goal = ctx.goal;
    const focus = new Set<string>((goal?.focus ?? []).map((m: string) => canonical(m)).filter((m): m is Muscle => m !== null));

    // Muscles: fatigue decays with a ~36 h time constant; 6 hard sets just now ≈ fully loaded.
    const sets = db
      .prepare(`SELECT s.date, s.muscle, COALESCE(w.start_time, '18:00') AS t FROM sets s LEFT JOIN workouts w ON w.id = s.workout_id WHERE s.date >= date(?, '-10 day')`)
      .all(today) as Row[];
    const acc = new Map<Muscle, { fatigue: number; week: number; last: number }>();
    for (const s of sets) {
      const m = canonical(s.muscle);
      if (!m) continue;
      // Times before 04:00 belong to the journal day but happened on the next calendar day.
      const t = String(s.t).slice(0, 5);
      const at = new Date(`${s.date}T${t}:00`).getTime() + (t < "04:00" ? 86_400_000 : 0);
      const hours = Math.max(0, (now - at) / 3_600_000);
      const a = acc.get(m) ?? { fatigue: 0, week: 0, last: 0 };
      a.fatigue += Math.exp(-hours / 36);
      if (hours <= 7 * 24) a.week += 1;
      a.last = Math.max(a.last, at);
      acc.set(m, a);
    }
    // Strength trend per muscle: estimated 1-rep max (Epley) of each exercise, first vs latest session in 5 weeks.
    const e1 = db
      .prepare(`SELECT date, exercise, muscle, weight_kg AS w, reps AS r, MAX(CASE WHEN weight_kg > 0 THEN weight_kg * (1 + reps / 30.0) ELSE reps END) AS v
                FROM sets WHERE date > date(?, '-35 day') GROUP BY date, exercise ORDER BY date`)
      .all(today) as Row[];
    // SQLite returns weight and reps from the row that holds the MAX, so each session keeps its top set.
    const setOf = (r: Row) => (r.w > 0 ? `${r.w} kg×${r.r}` : `${r.r} reps`);
    type Ex = { name: string; muscle: Muscle; first: number; last: number; firstSet: string; lastSet: string; firstDate: string; lastDate: string; n: number };
    const byEx = new Map<string, Ex>();
    for (const r of e1) {
      const m = canonical(r.muscle);
      if (!m) continue;
      if (!(r.v > 0)) continue;
      const key = `${r.exercise}|${r.w > 0 ? "kg" : "bw"}`;
      const e = byEx.get(key);
      if (!e) byEx.set(key, { name: r.exercise, muscle: m, first: r.v, last: r.v, firstSet: setOf(r), lastSet: setOf(r), firstDate: r.date, lastDate: r.date, n: 1 });
      else { e.last = r.v; e.lastSet = setOf(r); e.lastDate = r.date; e.n += 1; }
    }
    // "none" = no recent sets, so no measured change; only a measured drop counts as "down".
    const trendOf = (id: Muscle) => {
      const ex = [...byEx.values()].filter((e) => e.muscle === id);
      if (!ex.length)
        return { trend: "none" as const, trendPct: null, trendNote: "No sets in the last 5 weeks: no stimulus, no measured change" };
      const lastDate = ex.map((e) => e.lastDate).sort().at(-1) as string;
      if ((Date.parse(today) - Date.parse(lastDate)) / 86_400_000 > 21)
        return { trend: "none" as const, trendPct: null, trendNote: "Not trained for 3+ weeks: strength starts to slip" };
      const rep = ex.filter((e) => e.n >= 2);
      if (!rep.length) return { trend: "flat" as const, trendPct: null, trendNote: `Trained once lately (${ex[0].name} ${ex[0].lastSet}): too early to tell` };
      const pct = (rep.reduce((sum, e) => sum + (e.last - e.first) / e.first, 0) / rep.length) * 100;
      const main = rep.reduce((a, b) => (Math.abs(b.last / b.first - 1) > Math.abs(a.last / a.first - 1) ? b : a));
      const days = Math.max(1, Math.round((Date.parse(main.lastDate) - Date.parse(main.firstDate)) / 86_400_000));
      const span = days >= 14 ? `${Math.round(days / 7)} weeks` : `early read, ${days} days`;
      // The percent averages every exercise for the muscle; the note shows the one that moved most.
      const lift = `${rep.length > 1 ? `Average of ${rep.length} lifts, e.g. ${main.name}` : main.name.replace(/^./, (c) => c.toUpperCase())} ${main.firstSet} → ${main.lastSet} · ${span}`;
      const r1 = Math.round(pct * 10) / 10;
      if (pct > 2) return { trend: "up" as const, trendPct: r1, trendNote: lift };
      if (pct < -2) return { trend: "down" as const, trendPct: r1, trendNote: lift };
      return { trend: "flat" as const, trendPct: r1, trendNote: lift };
    };

    const muscles: MuscleState[] = MUSCLES.map((id) => {
      const a = acc.get(id);
      const load = a ? Math.min(1, a.fatigue / 6) : 0;
      const hoursSince = a ? Math.max(0, Math.round((now - a.last) / 3_600_000)) : null;
      const state = hoursSince === null ? "ready" : hoursSince < 24 ? "fresh" : hoursSince < 72 ? "recovering" : "ready";
      return {
        id, load: Math.round(load * 100) / 100, recovery: Math.round((1 - load) * 100), weeklySets: a?.week ?? 0,
        lastTrained: a ? new Date(a.last).toISOString() : null, hoursSince, state, focus: focus.has(id),
        ...trendOf(id),
      };
    });

    // Food today and the week vs plan.
    const meals = db.prepare("SELECT time, name, kcal, protein_g, source, photo_path FROM meals WHERE date = ? ORDER BY time").all(today) as Row[];
    const kcalToday = meals.reduce((s, m) => s + (m.kcal ?? 0), 0);
    const proteinToday = meals.reduce((s, m) => s + (m.protein_g ?? 0), 0);
    const days = db
      .prepare("SELECT date, SUM(kcal) AS kcal FROM meals WHERE date > date(?, '-7 day') GROUP BY date ORDER BY date")
      .all(today) as Row[];
    const week = days.map((d) => ({ date: d.date as string, kcal: Math.round(d.kcal ?? 0), vsPlan: Math.round((d.kcal ?? 0) - plan.kcal) }));
    const weekBalance = week.reduce((s, d) => s + d.vsPlan, 0);

    // Weight: daily last value, exponentially smoothed trend.
    const weights = db
      .prepare("SELECT date, kg FROM weights WHERE id IN (SELECT MAX(id) FROM weights GROUP BY date) AND date > date(?, '-120 day') ORDER BY date")
      .all(today) as Row[];
    let trend: number | null = null;
    const series = weights.map((w) => {
      trend = trend === null ? w.kg : trend + 0.25 * (w.kg - trend);
      return { date: w.date as string, kg: w.kg as number, trend: Math.round((trend as number) * 10) / 10 };
    });
    const first = series[0];
    const last = series.at(-1);
    const baseline = cfg.startWeight ?? first ?? null;

    // Today, hour by hour.
    const timeline: any[] = [];
    for (const m of meals) timeline.push({ time: m.time ?? "", kind: "meal", title: m.name, detail: `${Math.round(m.kcal ?? 0)} kcal · ${Math.round(m.protein_g ?? 0)} g protein`, source: m.source, photo: mediaUrl(m.photo_path) });
    for (const w of db.prepare("SELECT w.id, COALESCE(w.start_time, strftime('%H:%M', w.created_at, 'localtime')) AS start_time, w.kind, w.duration_min, COUNT(s.id) AS n, GROUP_CONCAT(DISTINCT s.muscle) AS muscles FROM workouts w LEFT JOIN sets s ON s.workout_id = w.id WHERE w.date = ? GROUP BY w.id").all(today) as Row[])
      timeline.push({ time: w.start_time ?? "", kind: "workout", title: `${(w.kind ?? "Workout").replace(/^./, (c: string) => c.toUpperCase())} day`, detail: `${w.n} sets${w.muscles ? ` · ${String(w.muscles).replace(/_/g, " ").replace(/,/g, ", ")}` : ""}` });
    for (const w of db.prepare("SELECT time, kg FROM weights WHERE date = ?").all(today) as Row[])
      timeline.push({ time: w.time ?? "", kind: "weight", title: `${w.kg} kg`, detail: "Weigh-in" });
    for (const d of db.prepare("SELECT time, mood, text FROM diary WHERE date = ?").all(today) as Row[])
      timeline.push({ time: d.time ?? "", kind: "mind", title: d.mood ?? "Note", detail: String(d.text ?? "").slice(0, 90) });
    const dayKey = (t: string) => (t && t < "04:00" ? "1" : "0") + t;
    timeline.sort((a, b) => dayKey(String(a.time)).localeCompare(dayKey(String(b.time))));

    const mood = (db.prepare("SELECT mood FROM diary WHERE mood IS NOT NULL ORDER BY date DESC, id DESC LIMIT 1").get() as Row | undefined)?.mood ?? null;
    const summary = ctx.summary?.text ?? null;
    const gymNext = ctx.gymNext;
    const foodNext = ctx.foodNext;
    const local = localParts(cfg.timezone);

    // Health: merge sources per day, WHOOP first, then Apple Health, then what was said in chat.
    const healthRows = db
      .prepare("SELECT * FROM health_daily WHERE date > date(?, '-31 day') ORDER BY date, CASE source WHEN 'whoop' THEN 0 WHEN 'apple_health' THEN 1 ELSE 2 END")
      .all(today) as Row[];
    const byDate = new Map<string, HealthDay>();
    for (const r of healthRows) {
      const d = byDate.get(r.date) ?? { date: r.date, sleepMin: null, sleepNeedMin: null, recovery: null, hrv: null, rhr: null, steps: null };
      d.sleepMin ??= r.sleep_min; d.sleepNeedMin ??= r.sleep_need_min; d.recovery ??= r.recovery;
      d.hrv ??= r.hrv_ms; d.rhr ??= r.rhr; d.steps ??= r.steps;
      byDate.set(r.date, d);
    }
    const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
    const hDays = [...byDate.values()];
    const healthToday = byDate.get(today) ?? null;
    const nights: Night[] = [];
    {
      const m = new Map<string, Night>();
      for (const r of healthRows) {
        const n = m.get(r.date) ?? { date: r.date, sleepMin: null, sleepNeedMin: null, recovery: null, hrv: null, rhr: null, strain: null, bedtime: null, wake: null, performance: null, consistency: null };
        n.sleepMin ??= r.sleep_min; n.sleepNeedMin ??= r.sleep_need_min; n.recovery ??= r.recovery; n.hrv ??= r.hrv_ms; n.rhr ??= r.rhr;
        n.strain ??= r.strain; n.bedtime ??= r.bedtime ?? null; n.wake ??= r.wake_time ?? null; n.performance ??= r.sleep_performance ?? null; n.consistency ??= r.sleep_consistency ?? null;
        m.set(r.date, n);
      }
      nights.push(...[...m.values()].sort((a, b) => a.date.localeCompare(b.date)));
    }
    const hBase = { hrv: median(hDays.map((d) => d.hrv).filter((x): x is number => x != null)), rhr: median(hDays.map((d) => d.rhr).filter((x): x is number => x != null)) };

    const topLoads = muscles.map((m) => m.load).sort((a, b) => b - a).slice(0, 3);
    const muscleFatigue = topLoads.reduce((s, x) => s + x, 0) / 3;
    const yRow = db.prepare("SELECT SUM(kcal) AS k FROM meals WHERE date = date(?, '-1 day')").get(today) as Row | undefined;
    const yesterdayKcal = yRow?.k ? Math.round(yRow.k) : null;
    const selfRow = db.prepare("SELECT energy FROM diary WHERE energy IS NOT NULL ORDER BY date DESC, id DESC LIMIT 1").get() as Row | undefined;
    const last2 = week.slice(-2).reduce((s, d) => s + Math.max(0, d.vsPlan), 0);
    const energyToday = energy({ today: healthToday, baseline: hBase, muscleFatigue, yesterdayKcal, planKcal: plan.kcal, selfEnergy: selfRow?.energy ?? null }, { overPlanLast2Days: last2 });

    const foods = (db.prepare(`SELECT m.date, SUM(m.kcal) AS kcal,
        (SELECT time FROM meals x WHERE x.date = m.date AND x.time IS NOT NULL ORDER BY (x.time < '04:00') DESC, x.time DESC LIMIT 1) AS lt,
        (SELECT name FROM meals x WHERE x.date = m.date AND x.time IS NOT NULL ORDER BY (x.time < '04:00') DESC, x.time DESC LIMIT 1) AS ln,
        (SELECT kcal FROM meals x WHERE x.date = m.date AND x.time IS NOT NULL ORDER BY (x.time < '04:00') DESC, x.time DESC LIMIT 1) AS lk
      FROM meals m WHERE m.date > date(?, '-31 day') GROUP BY m.date`).all(today) as Row[])
      .map((r) => ({ date: r.date as string, kcal: Math.round(r.kcal ?? 0), lastMealTime: r.lt ?? null, lastMealName: r.ln ?? null, lastMealKcal: r.lk ?? null }));
    const dayWorkouts = (db.prepare("SELECT w.date, w.kind, COUNT(s.id) AS n FROM workouts w LEFT JOIN sets s ON s.workout_id = w.id WHERE w.date > date(?, '-31 day') GROUP BY w.id").all(today) as Row[])
      .map((r) => ({ date: r.date as string, kind: r.kind ?? null, sets: r.n as number }));
    const todayBlock = explainToday({ today, nights, foods, workouts: dayWorkouts, energy: energyToday, plan, eatenToday: kcalToday, proteinToday });

    // Body now: the latest photo estimate, or a BMI-based guess until the first body photo.
    const est = db.prepare("SELECT * FROM body_estimates ORDER BY date DESC, id DESC LIMIT 1").get() as Row | undefined;
    const currentKg = (last?.trend ?? est?.weight_kg ?? cfg.startWeight ?? 90) as number;
    const heightCm = (est?.height_cm ?? cfg.heightCm) as number;
    const bodyNow = {
      weightKg: currentKg,
      heightCm,
      bodyFatPct: (est?.body_fat_pct ?? bodyFatFromBmi(currentKg, heightCm, cfg.age)) as number,
      muscleLevel: (est?.muscle_level ?? 0.4) as number,
    };

    // Training frequency over the logged span (up to 14 days), so 10 days of 3 a week reads as 3, not 2.
    const span = Math.min(14, Math.max(7, (db.prepare("SELECT COUNT(DISTINCT date) AS n FROM (SELECT date FROM meals UNION SELECT date FROM weights) WHERE date > date(?, '-14 day')").get(today) as Row).n as number));
    const sessions = Math.round(((db.prepare("SELECT COUNT(*) AS n FROM workouts WHERE date > date(?, '-14 day')").get(today) as Row).n * 7 / span) * 10) / 10;

    // Deficit: expenditure (Mifflin-St Jeor × light activity + training) minus the average logged intake of full days.
    // With 3+ weeks of weigh-ins, blend in what the scale says (kg/day × 7700), which catches logging errors.
    const full = foods.filter((f) => f.date < today).slice(-14);
    const bmr = 10 * currentKg + 6.25 * heightCm - 5 * cfg.age + 5;
    const tdee = bmr * 1.35 + (sessions * 300) / 7;
    const intakeKcal = full.length >= 5 ? Math.round(full.reduce((s, f) => s + f.kcal, 0) / full.length) : null;
    let deficit = intakeKcal != null ? Math.round(tdee - intakeKcal) : 500;
    const recent = series.slice(-21);
    if (recent.length >= 21) {
      const t0 = new Date(recent[0].date).getTime(), t1 = new Date(recent.at(-1)!.date).getTime();
      const perDay = (recent[0].trend - recent.at(-1)!.trend) / Math.max(1, (t1 - t0) / 86_400_000);
      deficit = Math.round((deficit + perDay * 7700) / 2);
    }
    // Full days only: today's half-eaten protein would drag the average down every morning.
    const p7 = db.prepare("SELECT SUM(protein_g) AS p, COUNT(DISTINCT date) AS d FROM meals WHERE date > date(?, '-8 day') AND date < ?").get(today, today) as Row;
    const proteinPerKg = p7.d ? p7.p / p7.d / currentKg : 1.2;
    const dataDays = (db.prepare("SELECT COUNT(*) AS n FROM (SELECT date FROM weights UNION SELECT date FROM meals)").get() as Row).n as number;
    const horizons = project({ body: bodyNow, dailyDeficitKcal: deficit, trainingSessionsPerWeek: sessions, proteinGPerKg: proteinPerKg });

    return {
      date: today,
      weekday: new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }), // the journal day, which runs past midnight
      generatedAt: new Date().toISOString(),
      summary,
      summaryAt: ctx.summary?.at ?? null,
      food: { kcal: Math.round(kcalToday), proteinG: Math.round(proteinToday), plan, meals: meals.length },
      week: { days: week, balance: weekBalance },
      weight: { series, current: last?.trend ?? null, latest: last?.kg ?? null, start: baseline ? (typeof baseline === "number" ? baseline : baseline.kg) : null, target: goal?.target_kg ?? cfg.targetWeight ?? null },
      muscles,
      timeline,
      mood,
      goal: goal ? { targetKg: goal.target_kg ?? null, look: goal.look ?? null, focus: [...focus], photo: mediaUrl(goal.photo), setOn: goal.set_on ?? null } : null,
      next: { gym: gymNext, food: foodNext },
      energy: energyToday,
      today: todayBlock,
      // Last 30 nights/days from wearables, for "your usual" bands and sparklines.
      vitals: nights.map((n) => ({ date: n.date, recovery: n.recovery, hrv: n.hrv != null ? Math.round(n.hrv) : null, rhr: n.rhr != null ? Math.round(n.rhr) : null, sleepMin: n.sleepMin, sleepNeedMin: n.sleepNeedMin, strain: n.strain != null ? Math.round(n.strain * 10) / 10 : null, bedtime: n.bedtime })),
      health: healthToday,
      body: { now: bodyNow, fromPhoto: Boolean(est), estimatedOn: est?.date ?? null },
      projection: {
        unlocked: dataDays >= 10,
        daysOfData: dataDays,
        unlockAt: 10,
        dailyDeficitKcal: deficit,
        intakeKcal,
        sessionsPerWeek: sessions,
        proteinPerKg: Math.round(proteinPerKg * 100) / 100,
        // Honest band: a 14-day trend can be off by ~±400 kcal/day, ≈ ±3.5 kg by six months.
        points: horizons.map((h) => ({ ...h, rangeKg: Math.round((0.6 + (h.days / 180) * 2.9) * 10) / 10 })),
      },
      /** The coaches' decision for the day, set each morning (see Home.planDay). */
      dayline: null as string | null,
      daylineWhy: null as string | null,
      wearables: { whoop: false, appleHealth: false },
    };
  }
}
