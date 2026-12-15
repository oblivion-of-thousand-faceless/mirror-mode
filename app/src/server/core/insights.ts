// Deterministic models behind the Me tab: energy for today, the day's verdict, and the body projection.
// Pure functions over plain numbers so they are easy to test and tune.

export type HealthDay = {
  date: string;
  sleepMin: number | null;
  sleepNeedMin: number | null;
  recovery: number | null;
  hrv: number | null;
  rhr: number | null;
  steps: number | null;
};

export type EnergyInput = {
  today: HealthDay | null;
  baseline: { hrv: number | null; rhr: number | null }; // 30-day medians
  muscleFatigue: number; // 0..1, mean of the three most loaded muscles
  yesterdayKcal: number | null;
  planKcal: number;
  selfEnergy: number | null; // 1..5 from the latest diary entry
};

export type Energy = {
  score: number; // 0..100
  parts: { key: string; label: string; value: number; weight: number; detail: string }[];
  train: { level: "harder" | "as_planned" | "lighter" | "rest"; text: string };
  eat: { delta: number; text: string };
  why: string;
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/**
 * Energy left for today, 0..100. A weighted mean of whatever signals exist, renormalised
 * over the available ones, so it still works before WHOOP or Apple Health are connected.
 */
export function energy(i: EnergyInput, verdictHints: { overPlanLast2Days: number }): Energy {
  const parts: Energy["parts"] = [];
  const t = i.today;

  if (t?.recovery != null) {
    parts.push({ key: "recovery", label: "Recovery", value: Math.round(clamp(t.recovery, 0, 100)), weight: 0.45, detail: `${Math.round(t.recovery)}%` });
  } else if (t?.hrv != null && i.baseline.hrv) {
    // HRV vs personal baseline: ±20% maps to 30..100.
    const r = t.hrv / i.baseline.hrv;
    let v = clamp(65 + (r - 1) * 175, 0, 100);
    if (t.rhr != null && i.baseline.rhr) v = clamp(v - Math.max(0, t.rhr - i.baseline.rhr) * 4, 0, 100);
    parts.push({ key: "recovery", label: "HRV vs normal", value: Math.round(v), weight: 0.45, detail: `${Math.round(t.hrv)} ms vs ${Math.round(i.baseline.hrv)}` });
  }
  if (t?.sleepMin != null) {
    const need = t.sleepNeedMin ?? 480;
    const v = clamp((t.sleepMin / need) * 100, 0, 100);
    parts.push({ key: "sleep", label: "Sleep", value: Math.round(v), weight: 0.2, detail: `${fmtHm(t.sleepMin)} of ${fmtHm(need)}` });
  }
  parts.push({ key: "muscles", label: "Muscles", value: Math.round((1 - i.muscleFatigue) * 100), weight: 0.15, detail: i.muscleFatigue > 0.5 ? "still loaded" : "mostly fresh" });
  if (i.yesterdayKcal != null) {
    const deficit = i.planKcal - i.yesterdayKcal; // ≤500 under plan is fine; 1 000+ under drains energy
    const v = clamp(100 - (Math.max(0, deficit - 500) / 500) * 60, 40, 100);
    parts.push({ key: "fuel", label: "Fuel", value: Math.round(v), weight: 0.1, detail: `${i.yesterdayKcal} kcal yesterday` });
  }
  if (i.selfEnergy != null) {
    parts.push({ key: "self", label: "You said", value: Math.round(((i.selfEnergy - 1) / 4) * 100), weight: 0.1, detail: `${i.selfEnergy}/5` });
  }

  const w = parts.reduce((s, p) => s + p.weight, 0);
  let score = Math.round(parts.reduce((s, p) => s + p.value * p.weight, 0) / w);
  const sleepShort = t?.sleepMin != null && t.sleepMin < 6 * 60;
  const sleepVeryShort = t?.sleepMin != null && t.sleepMin < 5 * 60;
  const red = t?.recovery != null && t.recovery < 34;
  if (sleepVeryShort) score = Math.min(score, 50);
  if (red) score = Math.min(score, 45);
  const rec = parts.find((p) => p.key === "recovery")?.value ?? 70;
  const musc = parts.find((p) => p.key === "muscles")?.value ?? 70;

  const train: Energy["train"] =
    score >= 75 && rec >= 67 && musc >= 60 && !sleepVeryShort ? { level: "harder", text: "Train harder: +1 set or +2.5 kg on the main lift" }
    : score >= 55 && rec >= 50 ? { level: "as_planned", text: "Train as planned" }
    : score >= 35 ? { level: "lighter", text: "Go lighter: one set less, RPE 7 max" } // recovery under 50 never gets a full session
    : { level: "rest", text: "Rest day: an easy walk and mobility" };

  // Calories move between days inside the weekly budget: never more than ±250 a day, never under 1 600.
  const floor = Math.max(1600, i.planKcal - 250);
  let eat: Energy["eat"] = { delta: 0, text: `Eat as planned: ${i.planKcal} kcal` };
  const underYesterday = i.yesterdayKcal != null && i.planKcal - i.yesterdayKcal > 900;
  if (sleepShort || score < 35) eat = { delta: 200, text: `Short night: ${i.planKcal + 200} kcal today, extra from protein and carbs early; repaid over 3 days` };
  else if (underYesterday) eat = { delta: 200, text: `Yesterday was far under plan: ${i.planKcal + 200} kcal today, don't stack deficits` };
  else if (train.level === "harder") eat = { delta: 150, text: `Training day: ${i.planKcal + 150} kcal, the extra as carbs around the session` };
  else if (verdictHints.overPlanLast2Days > 600) eat = { delta: -150, text: `A bit less: ${Math.max(floor, i.planKcal - 150)} kcal, protein unchanged` };

  const weakest = [...parts].sort((a, b) => (100 - b.value) * b.weight - (100 - a.value) * a.weight)[0];
  const why = weakest ? `Limiter: ${weakest.label.toLowerCase()}, ${weakest.detail}` : "";
  return { score, parts, train, eat, why };
}

function fmtHm(min: number) {
  return `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, "0")}`;
}

// ---------------------------------------------------------------- projection

export type BodyNow = { weightKg: number; bodyFatPct: number; muscleLevel: number; heightCm: number };

export type ProjectionPoint = {
  days: number;
  label: string;
  weightKg: number;
  bodyFatPct: number;
  fatKg: number;
  leanKg: number;
  muscleLevel: number;
};

export type ProjectionInput = {
  body: BodyNow;
  dailyDeficitKcal: number; // positive = eating less than burning, estimated from the weight trend
  trainingSessionsPerWeek: number;
  proteinGPerKg: number;
};

/**
 * Weight follows an exponential approach to a new equilibrium (energy expenditure falls ~22 kcal/day
 * per kg lost, Hall's rule of thumb), so loss slows over time. Fat vs lean split follows Forbes:
 * lean share = 10.4 / (10.4 + fat kg), reduced when lifting 3+ times a week with enough protein.
 */
export function project(i: ProjectionInput, horizons = [30, 90, 180]): ProjectionPoint[] {
  const k = 22; // kcal/day per kg
  const rho = 7700; // kcal per kg of tissue lost
  const tau = rho / k; // days
  const w0 = i.body.weightKg;
  const weq = w0 - i.dailyDeficitKcal / k;
  // Both levers act gradually, so a hair under a target never flips the forecast (no cliffs at a threshold).
  // Training: 0 sessions → 0, 2.5+ a week → 1. Protein: 0.8 g/kg (baseline need) → 0, target → 1;
  // the target is 1.6 g/kg for lean people and ~1.4 g per kg of total weight at higher body fat.
  const trains = clamp(i.trainingSessionsPerWeek / 2.5, 0, 1);
  const proteinTarget = i.body.bodyFatPct > 25 ? 1.4 : 1.6;
  const protein = clamp((i.proteinGPerKg - 0.8) / (proteinTarget - 0.8), 0, 1);
  // Lifting with enough protein keeps nearly all lean mass in a deficit (1 → 0.12); beginners even gain some (recomposition).
  const leanProtect = 1 - 0.44 * (trains + protein);
  const novice = i.body.muscleLevel < 0.55;
  // More sessions build more, with diminishing returns: 3 a week is the reference, capped at 1.5x (about 5 a week).
  const volume = clamp(i.trainingSessionsPerWeek / 3, 0, 1.5);
  const gainPerMonth = (novice ? 0.2 + 0.25 * protein : 0.08 + 0.12 * protein) * volume; // kg lean

  return horizons.map((days) => {
    let fat = (w0 * i.body.bodyFatPct) / 100;
    let lean = w0 - fat;
    // Integrate daily so the Forbes split follows the shrinking fat mass.
    let w = w0;
    for (let d = 1; d <= days; d++) {
      const target = weq + (w0 - weq) * Math.exp(-d / tau);
      let dw = target - w; // negative when losing
      // Below ~10% body fat the body defends what is left; the forecast never shows more loss than that.
      if (dw < 0 && fat / w <= 0.1) dw = 0;
      const leanShare = (10.4 / (10.4 + fat)) * (dw < 0 ? leanProtect : 1);
      fat += dw * (1 - leanShare);
      lean += dw * leanShare + gainPerMonth / 30;
      w = fat + lean;
    }
    const bf = (fat / w) * 100;
    // Visible muscle: lean mass gained plus what training does to size and shape, which grows fastest early on.
    const months = days / 30;
    const stimulus = (0.015 + 0.01 * protein) * volume * months * (1 - i.body.muscleLevel);
    const muscleLevel = clamp(i.body.muscleLevel + stimulus + (lean - (w0 - (w0 * i.body.bodyFatPct) / 100)) / 20, 0, 1);
    return {
      days, label: days === 30 ? "1 month" : days === 90 ? "3 months" : "6 months",
      weightKg: round1(w), bodyFatPct: round1(bf), fatKg: round1(fat), leanKg: round1(lean), muscleLevel: Math.round(muscleLevel * 100) / 100,
    };
  });
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** Rough body fat from BMI (Deurenberg) when no photo estimate exists yet. */
export function bodyFatFromBmi(weightKg: number, heightCm: number, age: number, male = true) {
  const bmi = weightKg / (heightCm / 100) ** 2;
  return round1(1.2 * bmi + 0.23 * age - 10.8 * (male ? 1 : 0) - 5.4);
}

/** Did the 6-month outlook move enough to tell the user? Better = less fat or more muscle, whatever the scale says. */
export function projectionShift(prev: ProjectionPoint | null, next: ProjectionPoint) {
  if (!prev) return null;
  const dw = round1(next.weightKg - prev.weightKg);
  const dbf = round1(next.bodyFatPct - prev.bodyFatPct);
  const dLean = round1(next.leanKg - prev.leanKg);
  const dFat = round1(next.fatKg - prev.fatKg);
  if (Math.abs(dw) < 1.0 && Math.abs(dbf) < 0.7 && Math.abs(dLean) < 0.5) return null;
  const gain = -dFat + dLean; // kg of body change in the right direction
  if (gain === 0) return null;
  return { dw, dbf, dLean, dFat, better: gain > 0 };
}
