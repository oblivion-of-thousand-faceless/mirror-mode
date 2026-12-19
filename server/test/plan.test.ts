import { runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { localParts } from "../src/core/time.ts";
import { ai, gate, inside, okPlan, onboard, plus, resetAi, signIn, today, tool, until } from "./helpers.ts";

beforeEach(resetAi);

/** A zone where it is now about the given hour, so tests of mornings and evenings do not depend on the clock. */
function zoneAt(hour: number) {
  const zones = Array.from({ length: 24 }, (_, i) => (i - 11 === 0 ? "UTC" : `Etc/GMT${i - 11 > 0 ? "+" : ""}${i - 11}`));
  return zones.find((z) => Number(localParts(z).time.slice(0, 2)) === hour)!;
}
const dayIn = (tz: string) => localParts(tz).date;
/** Puts the day back to "this morning has not been planned and yesterday's plan for today exists". */
const asYesterday = (u: any, date: string) => inside(u, (_, s) => {
  s.storage.sql.exec("DELETE FROM meta WHERE key = 'morning'");
  s.storage.sql.exec("UPDATE plans SET created_at = ? WHERE id = ?", new Date(Date.now() - 864e5).toISOString(), date);
  s.storage.sql.exec("DELETE FROM usage WHERE what = 'plan'");
});

describe("onboarding", () => {
  it("starts with a greeting, then plans tomorrow, and today only before 14:00", async () => {
    for (const [hour, both] of [[9, true], [18, false]] as const) {
      const tz = zoneAt(hour), u = await signIn(undefined, { timezone: tz });
      expect((await u.get("/v1/messages")).messages).toMatchObject([{ role: "mirror", status: "done", replyTo: null }]);
      expect(ai.prompts.length).toBe(0); // the greeting costs no model run
      expect((await u.get("/v1/today")).planState).toBe("onboarding");
      ai.mirror.push(tool("save_profile", { aim: "More energy", trainingLikes: "Climbing", trainingDislikes: "Running" }), { text: "What does your day look like?" });
      await u.say("energy, love climbing, hate running");
      await onboard(u);
      const t = await u.get("/v1/today"), date = dayIn(tz);
      expect(t.planState).toBe(both ? "ready" : "waiting");
      expect(t.next).toMatchObject({ date: plus(date, 1), headline: "One good session and one finished page" });
      expect(t.next.items.filter((i: any) => i.isMain).length).toBe(1);
      expect(ai.prompts.find((p) => p.who === "planner")!.text).toContain("trainingDislikes: Running");
      expect((await u.get("/v1/me")).onboarded).toBe(true);
      resetAi();
    }
  });
});

describe("planning", () => {
  it("keeps constraints and finished items through a replan, and refuses a blocked area", async () => {
    const tz = zoneAt(10), u = await signIn(undefined, { timezone: tz }), date = dayIn(tz);
    await onboard(u);
    const before = await u.get("/v1/today");
    const id = (title: string) => before.items.find((i: any) => i.title === title).id;
    ai.mirror.push(tool("change_plan", {
      set_status: [{ id: id("Finish the draft"), status: "done", note: "sent at 10" }], update: [{ id: id("Easy climbing"), title: "Seated upper body", target: "30 min", workout: { do: "replace", new: { exercises: [{ move: "seated_row", sets: 3, repsLow: 8, repsHigh: 10, restSec: 90 }, { move: "lat_pulldown", sets: 3, repsLow: 8, repsHigh: 10, restSec: 90 }] } } }], headline: "A lighter day around your knee",
      constraint: { text: "Knee hurts: no loaded knee bending", area: "training", until: plus(date, 2) },
    }), { text: "Swapped it." });
    const r = await u.say("draft is sent. my knee hurts, what about today?");
    expect(r.reply.receipts).toMatchObject([{ kind: "plan", area: "training", undoable: true }]);
    let t = await u.get("/v1/today");
    expect(t.headline).toBe("A lighter day around your knee");
    expect(t.items.map((i: any) => [i.title, i.status]).sort()).toEqual([["Finish the draft", "done"], ["Seated upper body", "open"]]);
    expect(t.causes[0].text).toContain("Knee hurts");
    await u.planned();
    const ahead = ai.prompts.filter((p) => p.who === "planner" && p.text.includes(`Plan ${t.next && new Date(`${plus(date, 1)}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })} ${plus(date, 1)}`));
    expect(ahead.at(-1)!.text).toContain("Knee hurts: no loaded knee bending"); // tomorrow was made again around it

    // Now nothing at all in training, and a fresh morning: the planner tries to plan training anyway.
    ai.mirror.push(tool("change_plan", { constraint: { text: "No training", area: "training", blocksArea: true, until: plus(date, 1) } }), { text: "ok" });
    await u.say("actually no training at all until tomorrow");
    t = await u.get("/v1/today");
    expect(t.items.find((i: any) => i.title === "Seated upper body").status).toBe("skipped");
    expect(t.next.items.find((i: any) => i.area === "training").status).toBe("skipped"); // tomorrow's plan follows at once too
    await until(async () => (await u.jobs()) === 0);
    await asYesterday(u, date);
    await inside(u, (p, s) => { s.storage.sql.exec("INSERT OR REPLACE INTO meta VALUES (?, ?)", `published:${date}`, String(s.storage.sql.exec("SELECT version FROM plans WHERE id = ?", date).one().version)); void p; });
    ai.planner.push(okPlan(), okPlan([{ area: "sleep", title: "Early night", isMain: false }, { area: "food", title: "Proper lunch", isMain: false }]), { text: "done" });
    ai.prompts = [];
    await runDurableObjectAlarm(u.stub() as any);
    t = await u.planned();
    const planner = ai.prompts.filter((p) => p.who === "planner");
    expect(planner[0]!.text).toContain("Knee hurts: no loaded knee bending");
    expect(planner[1]!.results).toContain("is not allowed: No training");
    expect(t.items.map((i: any) => [i.title, i.status]).sort()).toEqual([["Early night", "open"], ["Finish the draft", "done"], ["Proper lunch", "open"], ["Seated upper body", "skipped"]]);
    expect(t.items.filter((i: any) => i.isMain).length).toBe(1);
    expect(t.causes.length).toBeGreaterThan(0);
  });

  it("does not publish a draft made before the user changed something", async () => {
    const tz = zoneAt(17), u = await signIn(undefined, { timezone: tz }), date = dayIn(tz), g = gate();
    ai.mirror.push(tool("finish_onboarding", {}), { text: "ok" });
    ai.planner.push(async () => { await g.wait(); return okPlan(); }, okPlan([{ area: "sleep", title: "Rest well", isMain: true }]));
    await u.say("start");
    await until(async () => g.reached);
    ai.mirror.push(tool("change_plan", { date: plus(date, 1), constraint: { text: "Sick, rest only", area: "training", blocksArea: true, until: plus(date, 2) } }), { text: "Rest then." });
    await u.say("I feel sick");
    g.open = true;
    const t = await u.planned();
    expect(t.next.items.map((i: any) => i.title)).toEqual(["Rest well"]);
    expect(ai.prompts.filter((p) => p.who === "planner")[1]!.results).toContain("Something changed while you were planning");
  });

  it("plans once in the morning, not again, not over a plan the user shaped, and gives up after three failures", async () => {
    const tz = zoneAt(11), u = await signIn(undefined, { timezone: tz }), date = dayIn(tz);
    await onboard(u);
    const runs = () => ai.prompts.filter((p) => p.who === "planner" && p.results === "[]").length;
    const tick = async () => { await runDurableObjectAlarm(u.stub() as any); await until(async () => (await u.jobs()) === 0); };
    const n = runs();
    await tick();
    expect(runs()).toBe(n); // made this morning already
    await asYesterday(u, date);
    await tick(); await tick();
    expect(runs()).toBe(n + 1);

    const item = (await u.get("/v1/today")).items[1];
    ai.mirror.push(tool("change_plan", { update: [{ id: item.id, title: "Walk with Sam" }] }), { text: "ok" });
    await u.say("walk with Sam instead");
    await asYesterday(u, date);
    await tick();
    expect(runs()).toBe(n + 1);
    expect((await u.get("/v1/today")).items.some((i: any) => i.title === "Walk with Sam")).toBe(true);

    await inside(u, (_, s) => { s.storage.sql.exec("DELETE FROM plans"); s.storage.sql.exec("DELETE FROM plan_items"); });
    await asYesterday(u, date);
    for (let i = 0; i < 5; i++) {
      ai.planner.push({ text: "I forgot to publish" });
      await inside(u, (_, s) => { s.storage.sql.exec("UPDATE jobs SET run_at = 0"); });
      await tick();
    }
    expect(runs()).toBe(n + 4);
    expect((await u.get("/v1/today")).planState).toBe("waiting");
  });

  it("replans once, quietly, when last night arrives late, and only with the health switch on", async () => {
    for (const healthToAi of [true, false]) {
      resetAi();
      const tz = zoneAt(10), u = await signIn(undefined, { timezone: tz }), date = dayIn(tz);
      await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi });
      await onboard(u);
      const messages = (await u.get("/v1/messages")).messages.length;
      ai.prompts = [];
      const day = { date, sleepMinutes: 290, bedtime: "01:40", wake: "06:30", hrvSdnnMs: null, restingHr: null, steps: 10, activeKcal: null, weightKg: null };
      for (let i = 0; i < 2; i++) { await u.req("POST", "/v1/health", { days: [day], workouts: [], deletedIds: [] }); await u.planned(); }
      const planner = ai.prompts.filter((p) => p.who === "planner" && p.results === "[]");
      expect(planner.length).toBe(healthToAi ? 1 : 0);
      if (healthToAi) expect(planner[0]!.text).toContain("Sleep: 4 h 50 min");
      expect((await u.get("/v1/messages")).messages.length).toBe(messages);
      expect((await u.get("/v1/today")).sleep.minutes).toBe(290); // the screen shows it either way
      await u.say("how did I sleep?");
      expect(ai.prompts.at(-1)!.text.includes("4 h 50 min")).toBe(healthToAi);
    }
  });

  it("consults a specialist with the same facts and no way to write", async () => {
    const u = await signIn();
    ai.mirror.push(tool("ask_specialist", { area: "training", question: "Knee pain, what instead of squats?" }), { text: "Try seated rows." });
    ai.specialist.push(tool("log_weight", { kg: 1 }), { text: "Seated rows." });
    const r = await u.say("knee hurts");
    expect(r.reply).toMatchObject({ text: "Try seated rows.", receipts: [] });
    expect(ai.prompts.find((p) => p.who === "specialist")!.text).toContain("Knee pain, what instead of squats?");
  });
});

it("gives a calendar that never calls a day failed", async () => {
  const u = await signIn();
  await onboard(u);
  const d = today(), c = await u.get(`/v1/calendar?from=${plus(d, -3)}&to=${plus(d, 2)}`);
  expect(c.days.length).toBe(6);
  expect(c.days[0]).toEqual({ date: plus(d, -3), done: 0, total: 0, state: "none" });
  expect(c.days[4]).toMatchObject({ total: 2, done: 0, state: "open" });
  for (const q of ["", `?from=${d}`, `?from=${d}&to=${plus(d, -1)}`, `?from=2020-01-01&to=${d}`, "?from=2026-02-31&to=2026-03-02"]) expect((await u.req("GET", `/v1/calendar${q}`)).status).toBe(400);
});
