import { runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { plannerTools } from "../src/agents/tools.ts";
import { readLimit } from "../src/core/limits.ts";
import { moveById, MOVES, REGIONS } from "../src/core/moves.ts";
import { MUSCLES } from "../src/core/muscles.ts";
import { localParts } from "../src/core/time.ts";
import { canonicalExercise, checkWorkout, isOtherSport, isStrength, matchMove, MOVE_TABLE, underLimits, weightCap, WorkoutInput, type Rules } from "../src/core/workout.ts";
import { ai, inside, okPlan, plus, resetAi, signIn, tool, until, type Api } from "./helpers.ts";

beforeEach(resetAi);
const zoneAt = (hour: number) => Array.from({ length: 24 }, (_, i) => (i === 11 ? "UTC" : `Etc/GMT${i > 11 ? "+" : ""}${i - 11}`)).find((z) => Number(localParts(z).time.slice(0, 2)) === hour)!;
const ex = (move: string, o: object = {}) => ({ move, sets: 3, restSec: 90, ...(move === "plank" ? { seconds: 40 } : { repsLow: 8, repsHigh: 10 }), ...o });
const wk = (...moves: (string | object)[]) => ({ exercises: moves.map((m) => (typeof m === "string" ? ex(m) : m)) });
const gym = (title: string, ...moves: (string | object)[]) => ({ area: "training", title, isMain: true, workout: wk(...moves) });
const moves = (i: any) => i?.workout?.exercises.map((e: any) => e.move) ?? null;
const open: Rules = { limits: { regions: new Map(), unclear: null }, gear: null, history: new Map(), today: "2026-12-19" };

describe("the catalogue", () => {
  it("is complete in both languages and names only known muscles and regions", () => {
    expect(MOVES.length).toBe(20);
    for (const m of MOVES) {
      const texts = [m.name, m.equipment, m.setup, ...m.steps, ...m.watch];
      for (const t of texts) {
        expect(t.en.trim().length * t.uk.trim().length).toBeGreaterThan(0);
        expect(t.en).not.toMatch(/\p{Script=Cyrillic}/u);
        expect(t.uk).toMatch(/\p{Script=Cyrillic}/u);
        expect(`${t.en}${t.uk}`).not.toMatch(/[\u2013\u2014]/);
      }
      expect([m.id, m.steps.length >= 2 && m.steps.length <= 4, m.watch.length >= 2 && m.watch.length <= 3, m.loads.length > 0]).toEqual([m.id, true, true, true]);
      expect([m.muscle, ...m.secondary].every((x) => (MUSCLES as readonly string[]).includes(x)) && m.loads.every((x) => (REGIONS as readonly string[]).includes(x))).toBe(true);
      expect(m.secondary).not.toContain(m.muscle);
      expect(MOVE_TABLE).toContain(`\n${m.id} |`);
    }
    const names = MOVES.flatMap((m) => m.aliases);
    expect(new Set(names).size).toBe(names.length);
    expect(Math.max(...MOVES.flatMap((m) => [m.setup, ...m.steps, ...m.watch]).map((t) => t.uk.length))).toBeLessThan(400);
  });
  it("leaves something to do under any single limit", () => {
    for (const r of REGIONS) expect([r, MOVES.filter((m) => !m.loads.includes(r)).length >= 3]).toEqual([r, true]);
  });
});

describe("limits", () => {
  it("reads the parts of the body from the words, in both languages", () => {
    const r = (t: string, always = true) => readLimit(t, always).regions;
    expect([r("Right knee: no squats"), r("Sore lower back"), r("my back hurts"), r("bad shoulder and elbow")]).toEqual([["knee"], ["lower_back"], ["lower_back"], ["shoulder", "elbow"]]);
    // "the knee hurts", "pulled my back", "sore shoulder", "the neck aches"
    expect([r("\u0431\u043e\u043b\u0438\u0442\u044c \u043a\u043e\u043b\u0456\u043d\u043e"), r("\u043f\u043e\u0442\u044f\u0433\u043d\u0443\u0432 \u0441\u043f\u0438\u043d\u0443"), r("\u0431\u043e\u043b\u0438\u0442\u044c \u043f\u043b\u0435\u0447\u0435"), r("\u0431\u043e\u043b\u0438\u0442\u044c \u0448\u0438\u044f")]).toEqual([["knee"], ["lower_back"], ["shoulder"], ["neck"]]);
    expect([r("leg pain"), r("hamstring strain"), r("Achilles tendinitis")]).toEqual([["knee", "hip", "ankle"], ["hip", "knee"], ["ankle"]]);
    expect([r("Back by 18:00"), r("coming back from holidays"), r("No time in the evening"), r("No injuries"), r("protein \u0431\u0456\u043b\u043e\u043a")]).toEqual([[], [], [], [], []]);
  });
  it("knows when an injury names no place, and when a pain is not one", () => {
    const u = (t: string) => readLimit(t, true).unclear;
    expect([u("Something hurts"), u("Old injury, careful"), u("\u0442\u0440\u0430\u0432\u043c\u0430")]).toEqual([true, true, true]);
    expect([u("Sore throat, rest"), u("sore muscles from yesterday"), u("only pain-free movement"), u("Evenings are tight"), u("knee injury")]).toEqual([false, false, false, false, false]);
  });
});

describe("checking a workout", () => {
  const check = (w: object, rules: Partial<Rules> = {}) => { const p = WorkoutInput.safeParse(w); if (!p.success) return "schema"; try { return checkWorkout(p.data, { ...open, ...rules }); } catch (e) { return (e as Error).message; } };
  it("refuses what cannot be done", () => {
    for (const bad of [wk(), wk("burpee"), wk(ex("goblet_squat", { sets: 0 })), wk(ex("goblet_squat", { sets: 9 })), wk(ex("goblet_squat", { repsHigh: 40 })), wk(ex("goblet_squat", { restSec: 10 })), wk(ex("plank", { seconds: 900 })), wk("push_up", "pull_up", "plank", "leg_press", "leg_curl", "seated_row", "bench_press")]) expect(check(bad)).toBe("schema");
    expect(check(wk(ex("goblet_squat", { repsLow: 10, repsHigh: 8 })))).toContain("repsLow is higher");
    expect(check(wk(ex("goblet_squat", { seconds: 30 })))).toContain("is counted");
    expect(check(wk({ move: "goblet_squat", sets: 3, restSec: 60 }))).toContain("is counted");
    expect(check(wk(ex("plank", { repsLow: 5 })))).toContain("done for time");
    expect(check(wk("plank", "plank"))).toContain("listed twice");
    expect(check({ ...wk("back_squat", "bench_press", "seated_row", "leg_press", "plank"), minutes: 15 })).toMatch(/takes about \d+ minutes/);
  });
  it("names the limited part and what is left", () => {
    const msg = check(wk("goblet_squat", "seated_row"), { limits: { regions: new Map([["knee", "Right knee hurts"]]), unclear: null } }) as string;
    expect(msg).toContain('goblet_squat loads the knee, which has a limit ("Right knee hurts")');
    expect(msg).not.toContain("seated_row loads");
    const left = /fit them now: (.*)\./.exec(msg)![1]!.split(", ");
    expect(left).toEqual(MOVES.filter((m) => !m.loads.includes("knee")).map((m) => m.id));
    expect(left).toContain("bench_press");
    expect(left).not.toContain("leg_press");
  });
  it("respects the equipment they have", () => {
    const msg = check(wk("back_squat", "push_up"), { gear: new Set(["dumbbells"]) }) as string;
    expect(msg).toContain("back_squat needs barbell");
    expect(/fit them now: (.*)\./.exec(msg)![1]).not.toMatch(/bench|cable|seated_row|pull_up/);
  });
  it("gives a weight only with a logged one, in small steps, and an effort without it", () => {
    const lift = (topKg: number, date = "2026-12-14") => new Map([["bench_press" as const, { date, topKg, sets: [{ reps: 8, weightKg: topKg }] }]]);
    const kg = (weightKg: number, history?: Rules["history"]) => { const w = check(wk(ex("bench_press", { weightKg })), { ...(history ? { history } : {}) }); return typeof w === "string" ? w : [w.exercises[0]!.weightKg, w.exercises[0]!.repsInReserve]; };
    expect(kg(60)).toEqual([null, 3]);
    expect(kg(42.5, lift(40))).toEqual([42.5, null]);
    expect(kg(50, lift(40))).toContain("at most 42.5 kg");
    expect(weightCap(moveById("bench_press")!, lift(40, "2026-08-01").get("bench_press"), "2026-12-19")).toBe(40);
    expect((check(wk(ex("push_up", { weightKg: 10 })), { history: lift(40) }) as any).exercises[0].weightKg).toBeNull();
  });
  it("tells strength work from the rest by its title", () => {
    expect(["Upper-body gym session", "Leg day", "\u0421\u0438\u043b\u043e\u0432\u0435 \u0442\u0440\u0435\u043d\u0443\u0432\u0430\u043d\u043d\u044f"].every(isStrength)).toBe(true);
    expect(["Easy run", "Long walk", "Swim", "Climbing with Sam", "\u041f\u0440\u043e\u0433\u0443\u043b\u044f\u043d\u043a\u0430"].every((t) => isOtherSport(t) && !isStrength(t))).toBe(true);
  });
});

describe("which move a lift was", () => {
  const is = (name: string, planned: string[] = [], guess?: string) => matchMove(name, planned, guess)?.id;
  it("trusts precise names, then the plan, then the guess", () => {
    expect([is("Barbell bench press"), is("Goblet squat"), is("leg press"), is("\u041f\u043b\u0430\u043d\u043a\u0430")]).toEqual(["bench_press", "goblet_squat", "leg_press", "plank"]);
    expect([is("bench", ["bench_press", "plank"]), is("Bench press", ["dumbbell_bench_press"]), is("\u0436\u0438\u043c \u043b\u0435\u0436\u0430\u0447\u0438", ["bench_press"])]).toEqual(["bench_press", "dumbbell_bench_press", "bench_press"]);
    expect([is("bench"), is("bench", [], "bench_press"), is("bench", ["dumbbell_bench_press"], "bench_press")]).toEqual([undefined, "bench_press", "dumbbell_bench_press"]);
  });
  it("never takes another exercise or other equipment for it", () => {
    expect(["Incline bench press", "Front squat", "Dumbbell romanian deadlift", "Kettlebell squat", "Hammer curl", "Deadlift", "Side plank", "Bulgarian split squat"].map((n) => is(n, ["bench_press", "back_squat", "romanian_deadlift", "goblet_squat", "biceps_curl", "plank", "split_squat"], "bench_press"))).toEqual(Array(8).fill(undefined));
    expect(is("dumbbell bench", ["bench_press"], "bench_press")).toBe("dumbbell_bench_press");
  });
  it("keeps total and per-hand weights apart", () => {
    const e = (name: string, weightPer?: "total" | "hand", kg = 40) => ({ name, muscle: "chest" as const, sets: [{ reps: 8, weightKg: kg }], ...(weightPer ? { weightPer } : {}) });
    expect(canonicalExercise(e("bench", "total"), ["bench_press"])).toMatchObject({ move: "bench_press", weightPer: "total", sets: [{ weightKg: 40 }] });
    expect(canonicalExercise(e("bench", "hand", 20), ["bench_press"])).toMatchObject({ move: "dumbbell_bench_press", weightPer: "hand", sets: [{ weightKg: 20 }] });
    expect(canonicalExercise(e("dumbbell bench press", "total"), [])).toMatchObject({ move: "dumbbell_bench_press", weightPer: "hand", sets: [{ weightKg: 20 }] });
    expect(() => canonicalExercise(e("dumbbell bench press"), [])).toThrow("weightPer");
    expect(canonicalExercise(e("leg press", "hand"), [])).not.toHaveProperty("move");
  });
});

/** A person at 10 in the morning whose plans for today and tomorrow are the given items. */
async function withPlans(today: object[], tomorrow: object[] = [gym("Leg day", "goblet_squat", "leg_press", "leg_curl")]) {
  const tz = zoneAt(10), u = await signIn(undefined, { timezone: tz }), date = localParts(tz).date;
  ai.planner.push(okPlan(today), { text: "x" }, okPlan(tomorrow), { text: "x" });
  ai.mirror.push(tool("finish_onboarding", {}), { text: "ok" });
  await u.say("start");
  const t = await u.planned();
  return { u, date, t, item: t.items[0] };
}
const say = async (u: Api, text: string, input: object, name = "change_plan") => { ai.mirror.push(tool(name, input), { text: "ok" }); const r = (await u.say(text)).reply; return { r, told: ai.prompts.filter((p) => p.who === "mirror").at(-1)!.results }; };
const undo = (u: Api, r: any) => u.req("POST", `/v1/receipts/${r.receipts[0].id}/undo`);
const FULL = gym("Full-body gym session", "goblet_squat", "bench_press", "seated_row", "plank");

describe("in a plan", () => {
  it("shows everything the app needs, in the language of the moment", async () => {
    const { u, item, t, date } = await withPlans([FULL, { area: "habits", title: "Long walk", isMain: false }]);
    expect(Object.keys(item.workout.exercises[0]).sort()).toEqual(["effort", "equipment", "last", "move", "muscle", "name", "perSide", "repsHigh", "repsLow", "restSec", "secondary", "seconds", "setup", "sets", "steps", "watch", "weightKg", "weightPer"].sort());
    expect(item.workout.exercises[0]).toMatchObject({ move: "goblet_squat", name: "Goblet squat", repsLow: 8, repsHigh: 10, seconds: null, weightKg: null, weightPer: null, effort: "Stop with about 3 good reps left", last: null });
    expect(item.workout.exercises[3]).toMatchObject({ seconds: 40, repsLow: null, effort: "Stop before your form slips" });
    expect(t.items[1].workout).toBeNull();
    expect(moves(t.next.items[0])).toEqual(["goblet_squat", "leg_press", "leg_curl"]);
    expect(moves((await u.get(`/v1/day?date=${date}`)).items[0])).toEqual(moves(item));
    await u.req("PATCH", "/v1/me", { language: "uk" });
    const uk = (await u.get("/v1/today")).items[0].workout.exercises[0];
    for (const x of [uk.name, uk.equipment, uk.setup, uk.steps[0], uk.watch[0], uk.effort]) expect(x).toMatch(/\p{Script=Cyrillic}/u);
    expect(JSON.stringify((await u.get("/v1/export")).planItems[0].workout)).not.toMatch(/Goblet|Feet/); // only ids and numbers are stored
    expect(ai.prompts.find((p) => p.who === "planner")!.text).toBeTruthy();
    await u.say("what's up today?", { about: { topic: "item", ref: item.id } });
    expect(ai.prompts.at(-1)!.text).toContain("exercises: goblet_squat 3x8-10 rest 90 s; bench_press");
  });

  it("makes the planner give exercises to a gym session, and none to a run", async () => {
    const tz = zoneAt(17), u = await signIn(undefined, { timezone: tz });
    ai.planner.push(okPlan([{ area: "training", title: "Gym session", isMain: true }]), okPlan([{ ...gym("Easy run", "push_up") }]), okPlan([gym("Gym session", ex("bench_press", { weightKg: 80 }), "back_squat")]), { text: "x" });
    ai.mirror.push(tool("finish_onboarding", {}), { text: "ok" });
    await u.say("start");
    const t = await u.planned(), seen = ai.prompts.filter((p) => p.who === "planner").map((p) => p.results);
    expect(seen[1]).toContain("needs its exercises");
    expect(seen[2]).toContain("takes no exercises");
    expect(t.next.items[0].workout.exercises[0]).toMatchObject({ move: "bench_press", weightKg: null });
  });

  it("knee: refuses loading moves with the alternatives, takes them out elsewhere, plans tomorrow again, and undo brings them back", async () => {
    const { u, item, date } = await withPlans([FULL]);
    const constraint = { text: "Right knee hurts: nothing that loads it", area: "training", until: plus(date, 2), regions: ["knee"] };
    const { told } = await say(u, "my knee hurts", { constraint, update: [{ id: item.id, title: "Upper-body gym session", workout: { do: "replace", new: wk("leg_press", "bench_press") } }] });
    expect(told).toContain("leg_press loads the knee");
    expect(told).toContain("bench_press");
    expect(moves((await u.get("/v1/today")).items[0])).toEqual(moves(item)); // nothing half done

    ai.planner.push(okPlan([gym("Upper-body gym session", "seated_row", "overhead_press")]), { text: "x" });
    const ok = await say(u, "my knee hurts, what now?", { constraint, update: [{ id: item.id, title: "Upper-body gym session", workout: { do: "replace", new: wk("bench_press", "seated_row", "plank") } }] });
    expect(ok.told).toContain("takenOut");
    const t = await u.planned();
    expect(moves(t.items[0])).toEqual(["bench_press", "seated_row", "plank"]);
    expect(moves(t.next.items[0])).toEqual(["seated_row", "overhead_press"]);
    expect(ai.prompts.filter((p) => p.who === "planner").at(-1)!.text).toContain("do not load: knee");
    ai.planner.push(okPlan([gym("Leg day", "goblet_squat", "leg_press")]), { text: "x" });
    expect((await undo(u, ok.r)).status).toBe(200);
    const back = await until(async () => { const x = await u.get("/v1/today"); return (await u.jobs()) === 0 && moves(x.next?.items[0])?.includes("leg_press") ? x : null; });
    expect([back.items[0].title, moves(back.items[0])]).toEqual(["Full-body gym session", moves(item)]);
  });

  it("checks what is open whenever a limit comes back, and clears a session with fewer than two moves left", async () => {
    const { u, item, date } = await withPlans([gym("Gym session", "goblet_squat", "leg_press", "bench_press")], [gym("Pull session", "seated_row", "lat_pulldown", "goblet_squat")]);
    ai.planner.push(okPlan([gym("Pull session", "lat_pulldown", "seated_row")]), { text: "x" }, okPlan([gym("Push session", "bench_press", "push_up")]), { text: "x" });
    const first = await say(u, "knee pain", { constraint: { text: "Knee pain", area: "training", until: plus(date, 3) } });
    expect(first.told).toMatch(/left\\*":0/); // one move left today, so the session is empty until it is planned again
    let t = await u.planned();
    expect([moves(t.items[0]), moves(t.next.items[0])].flat().some((m) => ["goblet_squat", "leg_press"].includes(m))).toBe(false);
    const c = /\[(c_\w+)\]/.exec(ai.prompts.at(-1)!.text)![1]!;
    ai.planner.push(okPlan([gym("Leg day", "back_squat", "leg_curl")]), { text: "x" });
    const ended = await say(u, "knee is fine again", { endConstraint: c });
    t = await u.planned();
    expect(moves(t.next.items[0])).toEqual(["back_squat", "leg_curl"]);
    ai.planner.push(okPlan([gym("Push session", "bench_press", "push_up")]), { text: "x" });
    await undo(u, ended.r); // the limit is back, and so is the check
    const strip = await u.get("/v1/today");
    expect(moves(strip.next.items[0]) ?? []).not.toContain("back_squat"); // empty, or already planned again
    expect(moves((await u.planned()).next.items[0])).toEqual(["bench_press", "push_up"]);
    expect(item.id).toBeTruthy();
  });

  it("gives no exercises while it is unclear what hurts, and asks", async () => {
    const { u, item, date } = await withPlans([FULL]);
    ai.prompts = [];
    const r = await say(u, "I got hurt", { constraint: { text: "Injury, be careful", area: "training", until: plus(date, 3) } });
    expect(r.told).toContain("Ask one short question about where it is");
    let t = await u.planned();
    expect([t.items[0].workout, t.next.items[0].workout]).toEqual([null, null]);
    expect(ai.prompts.some((p) => p.who === "planner")).toBe(false); // nothing to plan around yet
    expect((await say(u, "so?", { update: [{ id: item.id, workout: { do: "replace", new: wk("plank", "push_up") } }] })).told).toContain("not clear which part");
    const c = /\[(c_\w+)\]/.exec(ai.prompts.at(-1)!.text)![1]!;
    ai.planner.push(okPlan([gym("Upper-body gym session", "seated_row", "plank")]), { text: "x" }, okPlan([gym("Upper-body gym session", "seated_row", "plank")]), { text: "x" });
    await say(u, "the knee", { endConstraint: c, constraint: { text: "Knee injury", area: "training", until: plus(date, 3), regions: ["knee"] } });
    t = await u.planned();
    expect([moves(t.items[0]), moves(t.next.items[0])]).toEqual([["seated_row", "plank"], ["seated_row", "plank"]]);
  });

  it("treats a lasting injury like a limit until they say the part is fine", async () => {
    const { u, date } = await withPlans([FULL]);
    ai.planner.push(okPlan([gym("Upper-body gym session", "bench_press", "seated_row")]), { text: "x" }, okPlan([gym("Upper-body gym session", "bench_press", "seated_row")]), { text: "x" });
    await say(u, "I have an old knee injury", { limits: "Old knee injury", limitRegions: ["knee"] }, "save_profile");
    expect(moves((await u.planned()).items[0])).not.toContain("goblet_squat");
    const r = await say(u, "squats are fine with it", { okRegions: ["knee"] }, "save_profile");
    expect(r.r.receipts).toMatchObject([{ detail: "Fine to load: knee" }]);
    expect((await say(u, "add squats tomorrow", { date: plus(date, 1), add: [gym("Gym squats", "goblet_squat", "plank")] })).r.receipts.length).toBe(1);
  });

  it("does not take 'no injuries' as permission that outvotes a later one", async () => {
    const { u } = await withPlans([FULL]);
    const r = await say(u, "no injuries at all", { limits: "No injuries", okRegions: [...REGIONS] }, "save_profile");
    expect(r.r.receipts).toEqual([]);
    ai.planner.push(okPlan([gym("Upper-body gym session", "bench_press", "seated_row")]), { text: "x" }, okPlan([gym("Upper-body gym session", "bench_press", "seated_row")]), { text: "x" });
    await say(u, "my knee was operated on", { limitRegions: ["knee"] }, "save_profile");
    expect(moves((await u.planned()).items[0])).not.toContain("goblet_squat");
    // Named again after permission: the newer words win.
    await say(u, "squats are fine with it", { okRegions: ["knee"] }, "save_profile");
    ai.planner.push(okPlan([gym("Upper-body gym session", "bench_press", "seated_row")]), { text: "x" }, okPlan([gym("Upper-body gym session", "bench_press", "seated_row")]), { text: "x" });
    await say(u, "the knee is bad again", { limitRegions: ["knee"] }, "save_profile");
    expect((await say(u, "add squats tomorrow", { date: plus(localParts((await u.get("/v1/me")).timezone).date, 1), add: [gym("Gym squats", "goblet_squat", "plank")] })).told).toContain("knee");
  });

  it("changes exercises only on purpose", async () => {
    const { u, item } = await withPlans([FULL]);
    const now = async () => (await u.get("/v1/today")).items[0];
    expect((await say(u, "call it A", { update: [{ id: item.id, title: "Gym session A" }] })).told).toContain("keep them, replace them");
    await say(u, "call it A please", { update: [{ id: item.id, title: "Gym session A", workout: { do: "keep" } }] });
    expect([(await now()).title, moves(await now())]).toEqual(["Gym session A", moves(item)]);
    await say(u, "later", { update: [{ id: item.id, when: "19:00" }] });
    expect([(await now()).when, moves(await now())]).toEqual(["19:00", moves(item)]);
    const other = await say(u, "other moves", { update: [{ id: item.id, workout: { do: "replace", new: wk("push_up", "plank") } }] });
    expect(other.r.receipts[0].detail).toBe("Gym session A: new exercises");
    const walk = await say(u, "just a walk", { update: [{ id: item.id, title: "Long walk" }] });
    expect((await now()).workout).toBeNull();
    await undo(u, walk.r);
    expect(moves(await now())).toEqual(["push_up", "plank"]);
    await undo(u, other.r);
    expect(moves(await now())).toEqual(moves(item));
    const gone = await say(u, "drop it", { remove: [item.id], add: [{ area: "habits", title: "Reading" }] });
    await undo(u, gone.r);
    expect(moves(await now())).toEqual(moves(item));
  });

  it("finds the planned move in what was logged, and uses it next time", async () => {
    const { u, date, item } = await withPlans([FULL], [gym("Gym session", "bench_press", "plank")]);
    const set = { reps: 8, weightKg: 40 };
    ai.mirror.push({ tools: [{ name: "log_workout", input: { title: "Gym", exercises: [{ name: "bench", weightPer: "total", muscle: "chest", sets: [set, set, set] }, { name: "plank", muscle: "abs", sets: [{ seconds: 45 }, { seconds: 45 }] }] } }, { name: "change_plan", input: { set_status: [{ id: item.id, status: "done" }] } }] }, { text: "ok" });
    expect((await u.say("I did 3x8 at 40 on the bench and two planks of 45")).reply.receipts.map((r: any) => r.detail)).toEqual(["5 sets", null]);
    const t = await u.get("/v1/today");
    expect(moves(t.items[0])).toEqual(moves(item));
    expect(t.next.items[0].workout.exercises.map((e: any) => e.last)).toEqual(["3 x 8, 40 kg, today", "2 x 45 s, today"]);
    expect((await u.get("/v1/body")).muscles.find((m: any) => m.id === "chest").sets7d).toBe(3);
    await u.say("thanks");
    expect(ai.prompts.at(-1)!.text).toMatch(/bench_press: 3 x 8, 40 kg on \S+; at most 42\.5 kg now/);
    await say(u, "heavier tomorrow", { date: plus(date, 1), update: [{ id: t.next.items[0].id, workout: { do: "replace", new: wk(ex("bench_press", { weightKg: 42.5 }), "plank") } }] });
    expect((await u.get("/v1/today")).next.items[0].workout.exercises[0]).toMatchObject({ weightKg: 42.5, weightPer: "total", effort: null });
    ai.mirror.push((p) => tool("delete_entry", { id: /\[(e_\w+)\][^\n]*workout/.exec(p)![1] }), { text: "ok" });
    await u.say("undo the workout");
    expect((await u.get("/v1/today")).next.items[0].workout.exercises[0].last).toBeNull(); // deleted history does not count
  });

  it("keeps old plans without exercises valid and the specialist in the know", async () => {
    const { u, item } = await withPlans([FULL]);
    await inside(u, (_, s) => { s.storage.sql.exec("UPDATE plan_items SET workout = NULL"); });
    const t = await u.get("/v1/today");
    expect([t.planState, t.items[0].title, t.items[0].workout]).toEqual(["ready", item.title, null]);
    await runDurableObjectAlarm(u.stub() as any);
    expect((await say(u, "done", { set_status: [{ id: item.id, status: "done" }] })).r.receipts.length).toBe(1);
    const { TRAINING_MOVES, PLANNER, MIRROR } = await import("../src/agents/prompts.ts");
    for (const p of [TRAINING_MOVES, PLANNER, MIRROR]) expect(p).toContain(MOVE_TABLE);
    expect(typeof plannerTools).toBe("function");
  });
});

// One test for every finding of the two reviews of this feature, in their order.
describe("code review", () => {
  const limited = (...regions: any[]): Rules => ({ ...open, limits: { regions: new Map(regions.map((r) => [r, "hurts"])), unclear: null } });
  const log = (name: string, { planned = [], ...o }: any) => canonicalExercise({ name, muscle: "chest", sets: [{ reps: 8, weightKg: 40 }], ...o }, planned);

  it("1: a region without words is still a limit", async () => {
    const { u } = await withPlans([FULL]);
    await say(u, "careful with my knee", { limitRegions: ["knee"] }, "save_profile");
    expect(moves((await u.planned()).items[0]) ?? []).not.toContain("goblet_squat");
    expect(ai.prompts.at(-1)!.text).toContain("not to load");
  });

  it("2: every part named next to pain counts", () => {
    const r = (t: string) => readLimit(t, true).regions.sort();
    expect([r("My shoulder and calf hurt"), r("knee pain and calf strain")]).toEqual([["ankle", "knee", "shoulder"], ["ankle", "knee"]]);
    // "the knee and the hand hurt"
    expect(r("\u0431\u043e\u043b\u0438\u0442\u044c \u043a\u043e\u043b\u0456\u043d\u043e \u0456 \u043a\u0438\u0441\u0442\u044c")).toEqual(["knee", "wrist"]);
  });

  it("3: a sore wrist rules out every loaded grip, and weighted split squats only with the weight", () => {
    for (const id of ["lateral_raise", "lat_pulldown", "pull_up", "seated_row", "dumbbell_row", "biceps_curl"]) expect(() => checkWorkout(WorkoutInput.parse(wk(id)), limited("wrist"))).toThrow("loads the wrist");
    const history = new Map([["split_squat" as const, { date: "2026-12-14", topKg: 10, sets: [{ reps: 8, weightKg: 10 }] }]]);
    expect(() => checkWorkout(WorkoutInput.parse(wk(ex("split_squat", { weightKg: 10 }))), { ...limited("wrist"), history })).toThrow("without weightKg");
    expect(checkWorkout(WorkoutInput.parse(wk("split_squat")), { ...limited("wrist"), history }).exercises.length).toBe(1);
    const planned = checkWorkout(WorkoutInput.parse(wk(ex("split_squat", { weightKg: 10 }), "plank", "seated_row")), { ...open, history });
    expect(underLimits(planned, limited("wrist").limits)).toMatchObject({ out: ["seated_row"], left: { exercises: [{ move: "split_squat", weightKg: null, repsInReserve: 3 }, { move: "plank" }] } });
    expect(underLimits(planned, open.limits)).toBeNull();
  });

  /** A plan made while sensor data was visible, which is then hidden. */
  async function hiddenPlan() {
    const p = await withPlans([gym("Gym session after 291 minutes", "goblet_squat", "bench_press", "seated_row")]);
    await inside(p.u, (_, s) => { s.storage.sql.exec("UPDATE plan_items SET sensor = 1"); });
    await p.u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: false });
    ai.prompts = [];
    return p;
  }
  const told = () => ai.prompts.map((p) => p.text + p.results).join("\n");

  it("4: what a limit took out is not told when it came from hidden data", async () => {
    const { u, date, item } = await hiddenPlan();
    const r = await say(u, "knee hurts", { constraint: { text: "Knee hurts", area: "training", until: plus(date, 1), regions: ["knee"] }, set_status: [{ id: item.id, status: "done" }] });
    expect(r.told).toContain("takenOut");
    await u.planned();
    expect(told()).not.toMatch(/291|Leg day|leg_press/);
  });

  it("5: kept exercises stay hidden under a new title", async () => {
    const { u, item } = await hiddenPlan();
    await say(u, "rename it", { update: [{ id: item.id, title: "Gym session A", target: "45 min", why: "You asked", workout: { do: "keep" } }] });
    ai.prompts = [];
    await u.say("and now?");
    expect(told()).toContain("text withheld");
    expect(told()).not.toContain("exercises: goblet_squat");
    await say(u, "new one", { update: [{ id: item.id, title: "Gym session B", target: "45 min", why: "You asked", workout: { do: "replace", new: wk("push_up", "plank") } }] });
    ai.prompts = [];
    await u.say("and now?");
    expect(told()).toContain("exercises: push_up");
  });

  it("6: a limit can be undone before and after the plan was made again", async () => {
    for (const replanned of [false, true]) {
      resetAi();
      const { u, date, item } = await withPlans([FULL]);
      const upper = okPlan([gym("Upper-body gym session", "bench_press", "seated_row")]), legs = okPlan([gym("Gym session", "goblet_squat", "plank")]), settled = async () => { await until(async () => (await u.jobs()) === 0); return u.get("/v1/today"); };
      ai.planner.push(...(replanned ? [upper, { text: "x" }, upper, { text: "x" }] : [{ text: "no plan" }, { text: "no plan" }]));
      const r = await say(u, "knee hurts", { constraint: { text: "Knee hurts", area: "training", until: plus(date, 1), regions: ["knee"] } });
      expect(moves((await settled()).items[0])).toEqual(replanned ? ["bench_press", "seated_row"] : ["bench_press", "seated_row", "plank"]);
      ai.planner = [legs, { text: "x" }, legs, { text: "x" }];
      const first = await undo(u, r.r);
      expect([first.status, first.body.receipt?.undone]).toEqual([200, true]);
      expect((await undo(u, r.r)).status).toBe(200);
      const t = await settled();
      expect(t.causes).toEqual([]);
      expect(moves(t.items[0])).toEqual(replanned ? ["goblet_squat", "plank"] : moves(item));
      expect(await inside(u, (_, s) => s.storage.sql.exec("SELECT COUNT(*) AS n FROM constraints WHERE deleted = 0").one().n)).toBe(0);
    }
  });

  it("6: an earlier change can still be undone after a limit touched the item", async () => {
    const { u, date, item } = await withPlans([FULL]);
    ai.planner.push({ text: "no plan" }, { text: "no plan" });
    const moved = await say(u, "gym at seven", { update: [{ id: item.id, when: "19:00" }] });
    const knee = await say(u, "knee hurts", { constraint: { text: "Knee hurts", area: "training", until: date, regions: ["knee"] } });
    expect([(await undo(u, knee.r)).status, (await undo(u, moved.r)).status]).toEqual([200, 200]);
    expect(moves((await u.get("/v1/today")).items[0])).toEqual(moves(item));
  });

  it("7: two dumbbells given together never become a barbell", () => {
    expect(log("dumbbell bench today", { weightPer: "total", planned: ["dumbbell_bench_press"] })).toMatchObject({ move: "dumbbell_bench_press", weightPer: "hand", sets: [{ weightKg: 20 }] });
    expect(log("bench", { weightPer: "total", planned: ["dumbbell_bench_press"] })).toMatchObject({ move: "bench_press", sets: [{ weightKg: 40 }] });
  });

  it("8: a pair of dumbbells is halved also when the legs take turns, a single one is not", () => {
    expect(log("split squat", { weightPer: "total" })).toMatchObject({ move: "split_squat", weightPer: "hand", sets: [{ weightKg: 20 }] });
    expect(log("dumbbell row", { weightPer: "total" })).toMatchObject({ move: "dumbbell_row", sets: [{ weightKg: 40 }] });
  });

  it("9: a set is counted or timed, the way the move is done", async () => {
    expect(() => log("barbell bench press", { weightPer: "total", sets: [{ seconds: 30 }] })).toThrow("give reps");
    expect(() => log("plank", { sets: [{ reps: 10 }] })).toThrow("give seconds");
    // Sets that were only counted are saved without a made-up number.
    expect(log("barbell bench press", { weightPer: "total", sets: [{}, {}] })).toMatchObject({ move: "bench_press", sets: [{}, {}] });
    const u = await signIn();
    const r = await say(u, "bench", { title: "Gym", exercises: [{ name: "Incline bench", muscle: "chest", sets: [{ reps: 8, seconds: 30 }] }] }, "log_workout");
    expect([r.r.receipts, r.told.includes("either reps or seconds")]).toEqual([[], true]);
  });

  it("10: a walk cannot become a gym session by keeping nothing", async () => {
    const { u, item } = await withPlans([{ area: "training", title: "Long walk", isMain: true }]);
    const r = await say(u, "gym instead", { update: [{ id: item.id, title: "Gym session", workout: { do: "keep" } }] });
    expect([r.r.receipts, r.told.includes("needs its exercises")]).toEqual([[], true]);
    expect((await u.get("/v1/today")).items[0].title).toBe("Long walk");
  });
});

describe("coach review", () => {
  const loads = (id: string) => moveById(id)!.loads;
  it("1: lists the holding parts too", () => {
    for (const [id, regions] of Object.entries({ lat_pulldown: ["wrist", "neck"], pull_up: ["wrist", "neck"], seated_row: ["wrist"], romanian_deadlift: ["elbow", "shoulder"], lateral_raise: ["elbow", "wrist"], leg_curl: ["hip"], dumbbell_row: ["hip"] })) expect(loads(id)).toEqual(expect.arrayContaining(regions));
  });
  it("2: knows more injuries and where they are", () => {
    const r = (t: string) => readLimit(t, true);
    expect([r("plantar fasciitis").regions, r("pec tear").regions.sort(), r("upper back pain").regions.sort(), r("tennis elbow").regions, r("shoulder impingement").regions]).toEqual([["ankle"], ["elbow", "shoulder"], ["lower_back", "neck", "shoulder"], ["elbow"], ["shoulder"]]);
    expect([r("muscle tear").unclear, r("bursitis").unclear, r("gastritis").unclear, r("bronchitis").unclear]).toEqual([true, true, false, false]);
  });
  it("3: needs a rack for the bar and says how to be safe", () => {
    for (const id of ["bench_press", "back_squat"]) { expect(moveById(id)!.needs).toContain("rack"); expect(moveById(id)!.setup.en).toContain("safety bars"); }
    expect(() => checkWorkout(WorkoutInput.parse(wk("bench_press")), { ...open, gear: new Set(["barbell", "bench"] as const) })).toThrow("needs rack");
  });
  it("4: tells when to breathe out in every counted move", () => {
    for (const m of MOVES.filter((x) => x.measure === "reps")) expect([m.id, m.steps.some((s) => s.en.includes("Breathe out")), m.steps.some((s) => s.uk.includes("\u0412\u0438\u0434\u0438\u0445\u0430\u0439"))]).toEqual([m.id, true, true]);
  });
  it("6: steps up by about a tenth, and by one kilogram in small lifts", () => {
    const next = (id: string, kg: number) => weightCap(moveById(id)!, { date: "2026-12-14", topKg: kg, sets: [] }, "2026-12-19");
    expect([next("lateral_raise", 4), next("biceps_curl", 16), next("overhead_press", 8), next("dumbbell_bench_press", 20), next("dumbbell_bench_press", 40), next("goblet_squat", 20), next("bench_press", 40), next("leg_press", 120)]).toEqual([5, 17, 9, 22, 42.5, 22, 42.5, 126]);
  });
});
