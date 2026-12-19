// Workouts in plans: what is stored (ids and numbers only), what is allowed, what the app is sent, and which logged lift was which move.
import { z } from "zod";
import { ToolError } from "../agents/run.ts";
import { repsLeft, say, type Lang } from "../i18n.ts";
import type { Store } from "../store.ts";
import type { Limits } from "./limits.ts";
import { MOVE_IDS, moveById, MOVES, type Gear, type Move, type MoveId } from "./moves.ts";
import type { ExerciseLog, SetLog } from "./muscles.ts";
import { daysBetween } from "./time.ts";
import type { Workout } from "./types.ts";
import { happenedWords } from "./wording.ts";

const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const opt = <T extends z.ZodType>(s: T) => s.nullish();

/** What an agent may say about a workout. No words: names and technique come from the catalogue, in the user's language. */
export const WorkoutInput = z.object({
  minutes: opt(whole(10, 150)).describe("Time they have for it, warm-up included"),
  warmupMinutes: opt(whole(3, 15)).describe("Easy movement first; leave out for a very short session"),
  exercises: z.array(z.object({
    move: z.enum(MOVE_IDS).describe("Id from the catalogue of moves"), sets: whole(1, 6),
    repsLow: opt(whole(1, 30)), repsHigh: opt(whole(1, 30)).describe("Same as repsLow for a fixed number"), seconds: opt(whole(10, 120)).describe("Only for moves done for time, instead of reps"),
    restSec: whole(30, 300).describe("Rest between sets"),
    weightKg: opt(z.number().min(1).max(400)).describe("Only for a move under 'Logged lifts', at most the weight given there. Otherwise leave it out"),
    repsInReserve: opt(whole(1, 5)).describe("How many good reps should still be possible: 3 for beginners and new moves, else 1 to 3. Not for moves done for time"),
  })).min(1).max(6),
});
export type WorkoutInput = z.output<typeof WorkoutInput>;

export const StoredWorkout = z.object({
  minutes: z.number().nullable(), warmupMinutes: z.number().nullable(),
  exercises: z.array(z.object({
    move: z.string(), sets: z.number(), repsLow: z.number().nullable(), repsHigh: z.number().nullable(), seconds: z.number().nullable(), restSec: z.number(), weightKg: z.number().nullable(), repsInReserve: z.number().nullable(),
  })),
});
export type StoredWorkout = z.output<typeof StoredWorkout>;

// ---------------------------------------------------------------- what a title promises

// gym, strength, upper/lower/full body, push/pull/leg session; then the same in Ukrainian.
const STRENGTH = /\bgym\b|strength|weights?\b|\blift(?:s|ing)?\b|(?:upper|lower|full)[- ]body|\b(?:push|pull|legs?) (?:day|session|workout)|dumbbell|barbell|\u0442\u0440\u0435\u043d\u0430\u0436\u0435\u0440|\u0441\u0438\u043b\u043e\u0432|(?<!\p{L})\u0437\u0430\u043b(?:\u0456|\u0443|\u044c\u043d\p{L}*)?(?!\p{L})|\u0433\u0430\u043d\u0442\u0435\u043b|\u0448\u0442\u0430\u043d\u0433|(?:\u0432\u0435\u0440\u0445|\u043d\u0438\u0437|\u0432\u0441\u0435) \u0442\u0456\u043b/iu;
// run, walk, swim, ride, climb, yoga, stretching, games, rest; then the same in Ukrainian.
const OTHER = /\b(?:run|running|jog|walk|walking|stroll|hike|hiking|swim|swimming|ride|cycl\w*|bike|biking|row(?:ing)? machine|climb\w*|boulder\w*|yoga|pilates|stretch\w*|mobility|danc\w*|football|soccer|tennis|basketball|rest)\b|\u0431\u0456\u0433(?!\p{L})|\u043f\u0440\u043e\u0431\u0456\u0436|\u043f\u0440\u043e\u0433\u0443\u043b\u044f\u043d|\u0445\u043e\u0434\u044c\u0431|\u043f\u043b\u0430\u0432\u0430\u043d|\u0431\u0430\u0441\u0435\u0439\u043d|\u0432\u0435\u043b\u043e\u0441\u0438\u043f\u0435\u0434|\u0441\u043a\u0435\u043b\u0435\u043b\u0430\u0437|\u0431\u043e\u043b\u0434\u0435\u0440|\u0439\u043e\u0433|\u0440\u043e\u0437\u0442\u044f\u0436|\u0432\u0456\u0434\u043f\u043e\u0447\u0438\u043d|\u0442\u0430\u043d\u0446|\u0444\u0443\u0442\u0431\u043e\u043b|\u0442\u0435\u043d\u0456\u0441/iu;
export const isStrength = (title: string) => STRENGTH.test(title);
export const isOtherSport = (title: string) => OTHER.test(title) && !STRENGTH.test(title);

// ---------------------------------------------------------------- history

const KG_FRESH_DAYS = 60;
export type Lift = { date: string; sets: SetLog[]; topKg: number | null };

/** The latest logged session of every move before a day. Only what the user said counts, and only weights whose meaning is known. */
export function lifts(store: Store, before: string): Map<MoveId, Lift> {
  const out = new Map<MoveId, Lift>();
  for (const r of store.all("SELECT date, data FROM entries WHERE kind = 'workout' AND source = 'chat' AND deleted = 0 AND date < ? ORDER BY date DESC, created_at DESC LIMIT 400", before)) {
    for (const ex of ((JSON.parse(r.data).exercises ?? []) as ExerciseLog[])) {
      const move = ex.move ? moveById(ex.move) : byExactName(ex.name);
      if (!move || out.has(move.id) || !ex.sets.length) continue;
      if (!ex.sets.some((s) => s.reps != null || s.seconds != null || s.weightKg)) continue; // only counted: says nothing about the next weight
      // Entries from before moves had ids do not say whether a weight was for one hand.
      const known = Boolean(ex.move) || move.weightPer === "total";
      const sets: SetLog[] = known && move.weightPer ? ex.sets : ex.sets.map(({ weightKg: _, ...s }) => s);
      const kg = sets.map((s) => s.weightKg ?? 0).filter((x) => x > 0);
      out.set(move.id, { date: r.date, sets, topKg: kg.length ? Math.max(...kg) : null });
    }
  }
  return out;
}
/**
 * The next step up: about a tenth, in steps that exist. Dumbbells go up by 1 to 2.5 kg a hand, by 1 in the small lifts of a single
 * joint; a bar or a stack by at least 2.5 kg, because there is nothing smaller.
 */
function stepUp(m: Move, kg: number) {
  const tenth = Math.round(kg * 0.1 * 2) / 2;
  if (SMALL.includes(m.id)) return 1;
  return m.needs.includes("dumbbells") || m.weightPer === "hand" ? Math.min(2.5, Math.max(1, tenth)) : Math.max(2.5, Math.round(kg * 0.05 * 2) / 2);
}
const SMALL: readonly string[] = ["lateral_raise", "biceps_curl"];
/** The most a plan may ask for: one step above last time, and no step at all after a long break. */
export function weightCap(m: Move, l: Lift | undefined, today: string): number | null {
  if (!l?.topKg) return null;
  return daysBetween(l.date, today) > KG_FRESH_DAYS ? l.topKg : l.topKg + stepUp(m, l.topKg);
}

const num = (x: number) => String(Math.round(x * 10) / 10);
const loadWords = (m: Move, kg: number, lang: Lang) => (m.weightPer === "hand" ? say(lang, "w.perHand", num(kg)) : say(lang, "kg", num(kg)));

/** "3 x 8, 40 kg": equal sets in short, others one by one with the top weight. */
export function setsText(m: Move, l: Lift, lang: Lang): string {
  const amount = (s: SetLog) => (s.seconds != null ? say(lang, "w.sec", s.seconds) : String(s.reps ?? "?")), all = l.sets.map(amount), same = new Set(all).size === 1;
  return [same ? `${all.length} x ${all[0]}` : l.sets.some((s) => s.seconds != null) ? all.join(", ") : say(lang, "w.reps", all.join(", ")), l.topKg ? loadWords(m, l.topKg, lang) : null].filter(Boolean).join(", ");
}

// ---------------------------------------------------------------- checking and storing

/** The limited parts a move would load, with or without a weight in the hands. */
const hits = (m: Move, limits: Limits, weighted: boolean) => [...m.loads, ...(weighted ? (m.loadsWithWeight ?? []) : [])].filter((r) => limits.regions.has(r));
export const fits = (m: Move, limits: Limits, weighted = false) => !limits.unclear && !hits(m, limits, weighted).length;

/** What is left under the limits, or null when nothing has to change. An exercise that only its weight rules out stays, without it. */
export function underLimits(w: StoredWorkout, limits: Limits): { left: StoredWorkout | null; out: string[] } | null {
  const exercises = w.exercises.flatMap((e) => {
    const m = moveById(e.move);
    if (!m || !fits(m, limits)) return [];
    return fits(m, limits, e.weightKg !== null) ? [e] : [{ ...e, weightKg: null, repsInReserve: e.repsInReserve ?? 3 }];
  });
  if (exercises.length === w.exercises.length && exercises.every((e, i) => e === w.exercises[i])) return null;
  const left = { ...w, exercises };
  return { left: exercises.length >= 2 ? { ...left, minutes: Math.min(w.minutes ?? 999, estimateMinutes(left)) } : null, out: w.exercises.filter((e) => !exercises.some((x) => x.move === e.move)).map((e) => e.move) };
}
const within = (m: Move, gear: ReadonlySet<Gear> | null) => !gear || m.needs.every((n) => gear.has(n));
export type Rules = { limits: Limits; gear: ReadonlySet<Gear> | null; history: Map<MoveId, Lift>; today: string };

const seconds = (e: StoredWorkout["exercises"][number]) => {
  const m = moveById(e.move), work = e.seconds ?? ((e.repsLow ?? 8) + (e.repsHigh ?? 8)) / 2 * 4;
  return e.sets * (work * (m?.perSide ? 2 : 1) + e.restSec);
};
export const estimateMinutes = (w: Pick<StoredWorkout, "exercises" | "warmupMinutes">) => Math.max(5, Math.round(((w.warmupMinutes ?? 0) + w.exercises.reduce((t, e) => t + seconds(e) + 60, 0) / 60) / 5) * 5);

/** Turns what an agent asked for into what is stored, or explains what is wrong and what is left to choose from. */
export function checkWorkout(w: WorkoutInput, rules: Rules): StoredWorkout {
  if (rules.limits.unclear) throw new ToolError(`No exercises can be given: it is not clear which part of the body "${rules.limits.unclear}" is about. Leave the workout out; Mirror asks the user.`);
  const left = () => MOVES.filter((m) => fits(m, rules.limits) && within(m, rules.gear)).map((m) => m.id).join(", ") || "none, plan something without exercises";
  const seen = new Set<string>(), problems: string[] = [];
  const exercises = w.exercises.map((e) => {
    const m = moveById(e.move)!;
    if (seen.has(m.id)) problems.push(`${m.id} is listed twice`);
    seen.add(m.id);
    const hit = hits(m, rules.limits, false);
    if (hit.length) problems.push(`${m.id} loads the ${hit.join(" and the ").replaceAll("_", " ")}, which has a limit ("${rules.limits.regions.get(hit[0]!)}")`);
    if (!within(m, rules.gear)) problems.push(`${m.id} needs ${m.needs.filter((n) => !rules.gear!.has(n)).join(" and ").replaceAll("_", " ")}, which they do not have`);
    const timed = m.measure === "seconds", low = e.repsLow ?? e.repsHigh, high = e.repsHigh ?? e.repsLow;
    if (timed ? e.seconds == null || low != null : low == null || e.seconds != null) problems.push(timed ? `${m.id} is done for time: give seconds and no reps` : `${m.id} is counted: give repsLow and repsHigh and no seconds`);
    else if (!timed && low! > high!) problems.push(`${m.id}: repsLow is higher than repsHigh`);
    // Without a logged weight there is none to give; the effort tells them how to find it.
    const cap = m.weightPer ? weightCap(m, rules.history.get(m.id), rules.today) : null;
    const weightKg = cap && e.weightKg ? Math.round(e.weightKg * 4) / 4 : null;
    if (weightKg && !hit.length && !fits(m, rules.limits, true)) problems.push(`${m.id} with a weight loads the ${hits(m, rules.limits, true).join(" and the ").replaceAll("_", " ")}, which has a limit: give it without weightKg`);
    if (weightKg && weightKg > cap!) problems.push(`${m.id}: ${weightKg} kg is too big a step, at most ${cap} kg`);
    return {
      move: m.id, sets: e.sets, repsLow: timed ? null : (low ?? null), repsHigh: timed ? null : (high ?? null), seconds: timed ? (e.seconds ?? null) : null, restSec: Math.round(e.restSec / 5) * 5, weightKg,
      repsInReserve: timed ? null : (e.repsInReserve ?? (weightKg ? null : 3)),
    };
  });
  if (problems.length) throw new ToolError(`${problems.join(". ")}. Moves that fit them now: ${left()}.`);
  const spec = { warmupMinutes: w.warmupMinutes ?? null, exercises }, takes = estimateMinutes(spec);
  if (w.minutes && takes > w.minutes + 10) throw new ToolError(`This takes about ${takes} minutes, not ${w.minutes}. Use fewer exercises or sets.`);
  return { minutes: w.minutes ?? takes, ...spec };
}

/** Everything the app shows, in the language of this moment. */
export function showWorkout(w: StoredWorkout, lang: Lang, history: Map<MoveId, Lift>, today: string): Workout | null {
  const exercises = w.exercises.flatMap((e): Workout["exercises"] => {
    const m = moveById(e.move);
    if (!m) return [];
    const last = history.get(m.id);
    return [{
      move: m.id, name: m.name[lang], muscle: m.muscle, secondary: [...m.secondary], equipment: m.equipment[lang], sets: e.sets, repsLow: e.repsLow, repsHigh: e.repsHigh, seconds: e.seconds, perSide: m.perSide, restSec: e.restSec,
      weightKg: e.weightKg, weightPer: e.weightKg ? m.weightPer : null, effort: e.seconds ? say(lang, "w.hold") : e.repsInReserve ? repsLeft(lang, e.repsInReserve) : null,
      last: last ? `${setsText(m, last, lang)}, ${happenedWords(last.date, today, lang)}` : null, setup: m.setup[lang], steps: m.steps.map((s) => s[lang]), watch: m.watch.map((s) => s[lang]),
    }];
  });
  return exercises.length ? { minutes: w.minutes, warmup: w.warmupMinutes ? say(lang, "w.warmup", w.warmupMinutes) : null, exercises } : null;
}

/** One line for the agents: "goblet_squat 3x8-10 rest 90 s 20 kg total; plank 3x40 s rest 45 s". */
export const briefWorkout = (w: Workout) => w.exercises.map((e) => [
  `${e.move} ${e.sets}x${e.seconds ? `${e.seconds} s` : e.repsLow === e.repsHigh ? e.repsLow : `${e.repsLow}-${e.repsHigh}`}`, e.perSide && "per side", `rest ${e.restSec} s`, e.weightKg && `${e.weightKg} kg ${e.weightPer === "hand" ? "per hand" : "total"}`,
].filter(Boolean).join(" ")).join("; ");

/** The catalogue as the agents see it. */
export const MOVE_TABLE = `id | main muscle, helpers | needs | loads | done for\n${MOVES.map((m) => `${m.id} | ${[m.muscle, ...m.secondary].join(", ")} | ${m.needs.join(" + ") || "nothing"} | ${m.loads.join(", ")}${m.loadsWithWeight ? `, with a weight also ${m.loadsWithWeight.join(", ")}` : ""} | ${m.measure}${m.perSide ? " per side" : ""}${m.weightPer ? `, weight ${m.weightPer === "hand" ? "per hand" : "total"}` : ", no weight"}`).join("\n")}`;

// ---------------------------------------------------------------- which move was it

const norm = (s: string) => s.toLowerCase().replace(/\u02bc|\u2019/g, "'").replace(/[^\p{L}\p{N}' -]+/gu, " ").replace(/\s+/g, " ").trim();
const byExactName = (name: string) => { const n = norm(name); return MOVES.find((m) => m.aliases.includes(n)); };
// Equipment named in what they said; a move with other equipment is never meant. The Ukrainian words say dumbbell, barbell, cable, machine.
const KIT: [RegExp, (m: Move) => boolean][] = [
  [/dumbbells?|\bdbs?\b|\u0433\u0430\u043d\u0442\u0435\u043b/iu, (m) => m.needs.includes("dumbbells") || m.id === "split_squat"],
  [/barbell|\u0448\u0442\u0430\u043d\u0433|\u0433\u0440\u0438\u0444/iu, (m) => m.needs.includes("barbell")],
  [/\bcables?\b|\u0431\u043b\u043e\u043a|\u0431\u043b\u043e\u0446|\u043a\u0440\u043e\u0441\u043e\u0432\u0435\u0440/iu, (m) => m.needs.includes("cable")],
  [/\bmachines?\b|\u0442\u0440\u0435\u043d\u0430\u0436\u0435\u0440/iu, (m) => m.needs.includes("machines") || m.needs.includes("cable")],
  [/smith|kettlebell|\bbands?\b|\btrx\b|(?<!\p{L})\u0433\u0438\u0440|\u0433\u0443\u043c\u043a|\u0441\u043c\u0456\u0442/iu, () => false],
];
const sameKit = (name: string, m: Move) => KIT.every(([word, ok]) => !word.test(name) || ok(m));
/** Done with a single dumbbell, so its whole weight is also what one hand holds. */
const ONE_DUMBBELL: readonly string[] = ["goblet_squat", "dumbbell_row"];
// Other exercises that are close to one of ours: the plain deadlift, incline, front, hammer, side, walking and so on.
const VARIANT = /(?<!romanian )deadlift|\u0441\u0442\u0430\u043d\u043e\u0432|incline|decline|close[- ]grip|\bfront\b|\bhack\b|sumo|bulgarian|single[- ]leg|one[- ]leg|walking|\bjump|upright|\bt-?bar\b|reverse|preacher|hammer|lying|\bside\b|arnold|\bseated (?:press|curl|overhead)|\bchest[- ]supported|\u043f\u043e\u0445\u0438\u043b|\u0444\u0440\u043e\u043d\u0442\u0430\u043b|\u0431\u043e\u043b\u0433\u0430\u0440|\u0432\u0443\u0437\u044c\u043a|\u0437\u0432\u043e\u0440\u043e\u0442\u043d|\u043c\u043e\u043b\u043e\u0442|(?<!\p{L})\u0431\u043e\u043a\u043e\u0432\u0430/iu;
// What people call a whole family: squat, bench, overhead press, row, curl, pushdown. Only the plan or the agent can say which one.
const FAMILY: [RegExp, string][] = [
  [/\bsquats?\b|\u043f\u0440\u0438\u0441\u0456\u0434/iu, "squat"], [/\bbench\b|chest press|\u0436\u0438\u043c \u043b\u0435\u0436\u0430\u0447\u0438|(?<!\p{L})\u043b\u0430\u0432\u043a|(?<!\p{L})\u043b\u0430\u0432\u0446/iu, "bench"],
  [/overhead|shoulder press|military press|\bohp\b|\u0436\u0438\u043c \u0441\u0442\u043e\u044f\u0447\u0438|\u0436\u0438\u043c \u043d\u0430\u0434 \u0433\u043e\u043b\u043e\u0432\u043e\u044e|\u0436\u0438\u043c \u043d\u0430 \u043f\u043b\u0435\u0447\u0456/iu, "overhead"], [/\brows?\b|\u0442\u044f\u0433\u0430 (?:\u0441\u0438\u0434\u044f\u0447\u0438|\u0432 \u043d\u0430\u0445\u0438\u043b\u0456|\u0434\u043e \u043f\u043e\u044f\u0441\u0430)/iu, "row"],
  [/(?<!leg |hamstring )\bcurls?\b|\u0431\u0456\u0446\u0435\u043f\u0441/iu, "curl"], [/triceps?|\u0442\u0440\u0438\u0446\u0435\u043f\u0441/iu, "pushdown"], [/romanian|\brdls?\b|\u0440\u0443\u043c\u0443\u043d\u0441\u044c\u043a/iu, "deadlift"],
];

/**
 * The catalogue move a logged exercise was, or undefined when it was something else. A precise name decides first; a loose one
 * ("the bench") means what was planned that day, and only then what the agent took it for.
 */
export function matchMove(name: string, planned: readonly string[], guess: string | undefined): Move | undefined {
  const n = norm(name), can = (m: Move | undefined) => (m && sameKit(n, m) ? m : undefined);
  const exact = can(byExactName(name));
  if (exact) return exact;
  if (VARIANT.test(n)) return undefined;
  const families = FAMILY.filter(([word]) => word.test(n)).map(([, f]) => f);
  const family = MOVES.filter((m) => families.includes(m.family) && can(m)), meant = family.filter((m) => planned.includes(m.id));
  if (meant.length === 1) return meant[0];
  const g = guess ? can(moveById(guess)) : undefined;
  return g && (!family.length || family.includes(g)) ? g : undefined;
}

/** Gives a logged exercise its move and one meaning of weight, so that barbell and dumbbell loads can never be compared. */
export function canonicalExercise(e: ExerciseLog, planned: readonly string[]): ExerciseLog {
  let m = matchMove(e.name, planned, e.move), sets = e.sets;
  const weighted = e.sets.some((s) => s.weightKg), precise = byExactName(e.name)?.id === m?.id;
  if (m && weighted && e.weightPer && m.weightPer && e.weightPer !== m.weightPer && m.id !== "goblet_squat") {
    const other = precise ? undefined : MOVES.find((x) => x.family === m!.family && x.weightPer === e.weightPer && sameKit(norm(e.name), x));
    if (other) m = other;
    else if (e.weightPer === "total") sets = ONE_DUMBBELL.includes(m.id) ? sets : sets.map((s) => ({ ...s, ...(s.weightKg ? { weightKg: s.weightKg / 2 } : {}) }));
    else m = undefined; // per hand on a barbell or machine: another exercise
  }
  const { move: _, ...rest } = e;
  if (!m) return rest;
  const timed = m.measure === "seconds";
  if (e.sets.some((s) => (timed ? s.reps : s.seconds) != null)) throw new ToolError(`${e.name} is ${timed ? "held for time: give seconds" : "counted: give reps"}, or leave the number out if they did not say it.`);
  if (weighted && m.weightPer === "hand" && !e.weightPer) throw new ToolError(`${e.name}: say with weightPer whether ${e.sets.find((s) => s.weightKg)!.weightKg} kg is one dumbbell (hand) or both together (total). People usually name the number written on one dumbbell.`);
  return { ...rest, move: m.id, muscle: m.muscle, secondary: [...m.secondary], sets, ...(m.weightPer ? { weightPer: m.weightPer } : {}) };
}
