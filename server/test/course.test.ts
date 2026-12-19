import { beforeEach, describe, expect, it } from "vitest";
import { fit, heading, speaksAgainst, type Weigh } from "../src/core/course.ts";
import { ai, plus, resetAi, signIn, today, tool, type Api } from "./helpers.ts";

const T = "2026-12-19";
/** Weigh-ins every second day, `pct` of body weight a week, with a small repeatable wobble. */
const going = (pct: number, o: { kg?: number; wobble?: number; days?: number; until?: number; end?: string } = {}): Weigh[] => {
  const { kg = 84, wobble = 0.15, days = 27, until = 0, end = T } = o, out: Weigh[] = [];
  for (let ago = days; ago >= until; ago -= 2) out.push({ date: plus(end, -ago), kg: kg * (1 - (pct / 100) * (ago / 7)) + (out.length % 2 ? wobble : -wobble) });
  return out;
};
const state = (ws: Weigh[], target = 75) => heading(ws, target, T)?.state ?? null;

describe("where the weight is heading", () => {
  it("names the pace", () => {
    expect(state(going(-0.5))).toBe("on");
    expect(state(going(0))).toBe("slow");
    expect(state(going(0.4))).toBe("slow");
    expect(state(going(-1.3))).toBe("fast");
  });
  it("calls more than 1% a week too quick, also when the weigh-ins scatter", () => {
    expect(state(going(-1.3, { wobble: 1 }))).toBe("fast");
  });
  it("admits when it cannot tell", () => {
    expect(state(going(-0.15, { wobble: 1.2 }))).toBe("unsure");
    expect(state(going(-0.5).slice(0, 7), 75)).not.toBe("on");
    expect(state(going(-0.5, { days: 9 }))).toBe("learning");
  });
  it("goes quiet without a recent weigh-in, and draws no line then", () => {
    const old = heading(going(-0.5, { until: 11 }), 75, T)!;
    expect([old.state, old.fit]).toEqual(["stale", null]);
    expect(state([{ date: plus(T, -60), kg: 84 }])).toBe("stale");
    expect(state([])).toBe(null);
  });
  it("says so at the target, but a quick loss comes first there too", () => {
    expect(state(going(-0.2), 83.8)).toBe("there");
    expect(state(going(-1.4), 83.8)).toBe("fast");
  });
  it("stays out of it when they want to weigh more, unless weight drops quickly", () => {
    expect(state(going(0.2), 90)).toBe(null);
    expect(state(going(-1.4), 90)).toBe("fast");
  });
  it("leaves out one impossible weigh-in, in any order, and nothing from tomorrow", () => {
    const ws = going(-0.5), odd = [...ws.slice(0, 6), { ...ws[6]!, kg: 61 }, ...ws.slice(7)].reverse();
    const h = heading([...odd, { date: plus(T, 1), kg: 120 }], 75, T)!;
    expect([h.state, h.weighs.length]).toEqual(["on", ws.length - 1]);
  });
  it("keeps a real quick loss that was weighed rarely", () => {
    const days = [27, 26, 25, 24, 23, 22, 21, 6], ws = days.map((ago) => ({ date: plus(T, -ago), kg: 100 * (1 - 0.02 * ((27 - ago) / 7)) }));
    expect(state(ws, 80)).toBe("fast");
  });
  it("does not take a left-out slip for a fresh weigh-in", () => {
    expect(state([...going(-1.5, { until: 11 }), { date: T, kg: 120 }])).toBe("stale");
  });
  it("fits a plain line", () => {
    const f = fit(going(-0.7, { wobble: 0 }))!;
    expect((f.perDay * 7) / f.kgAtTo).toBeCloseTo(-0.007, 4);
  });
});

describe("words that make weight a doctor's matter", () => {
  it.each(["I'm pregnant", "breastfeeding my son", "history of anorexia", "used to binge and purge", "type 2 diabetes", "T1D", "on semaglutide", "chronic kidney disease", "trying to conceive",
    "\u0432\u0430\u0433\u0456\u0442\u043d\u0430", "\u044f \u043d\u0430 \u0433\u0432", "\u0440\u0445\u043f \u0443 \u043c\u0438\u043d\u0443\u043b\u043e\u043c\u0443", "\u0445\u0432\u043e\u0440\u043e\u0431\u0430 \u043d\u0438\u0440\u043e\u043a", "\u0440\u0430\u043a \u0433\u0440\u0443\u0434\u0435\u0439", "\u043f\u0440\u0438\u0439\u043c\u0430\u044e \u0441\u0435\u043c\u0430\u0433\u043b\u0443\u0442\u0438\u0434"])("%s", (w) => expect(speaksAgainst(w)).toBe(true));
  it.each(["kidney beans and rice", "adrenaline sports", "nursing a cold", "binge-watching on Sundays", "\u0441\u043c\u0430\u0447\u043d\u0456 \u0440\u0430\u043a\u0438", "\u043c\u0430\u043a\u0430\u0440\u043e\u043d\u0438"])("not: %s", (w) => expect(speaksAgainst(w)).toBe(false));
});

describe("the card on Today", () => {
  beforeEach(resetAi);
  const D = today();
  const upload = (u: Api, ws: Weigh[]) => u.req("POST", "/v1/health", { days: ws.map((w) => ({ date: w.date, sleepMinutes: null, bedtime: null, wake: null, hrvSdnnMs: null, restingHr: null, steps: null, activeKcal: null, weightKg: Math.round(w.kg * 10) / 10 })), workouts: [], deletedIds: [] });
  async function person(o: { profile?: object; target?: number; pct?: number } = {}) {
    const u = await signIn();
    ai.mirror.push({ tools: [{ name: "save_profile", input: { heightCm: 180, age: 35, ...o.profile } }, { name: "set_goal", input: { targetKg: o.target ?? 75 } }] }, { text: "Good." });
    await u.say("I'm 35, 180 cm, and want to weigh 75");
    const r = await upload(u, going(o.pct ?? -0.5, { end: D }));
    expect(r.status).toBeLessThan(300);
    return u;
  }
  const card = async (u: Api) => (await u.get("/v1/today")).course;

  it("shows the line and the corridor, and no calories", async () => {
    const c = await card(await person());
    expect([c.state, c.title]).toEqual(["on", "On course"]);
    expect(c.points.length).toBe(14);
    expect(c.corridor.startKg).toBe(c.line.fromKg);
    expect(c.corridor.lowKg).toBeLessThan(c.corridor.highKg);
    expect(c.corridor.highKg).toBeLessThan(c.corridor.startKg);
    expect(JSON.stringify(c)).not.toMatch(/kcal|calor/i);
  });
  it("is not there without a target or without weigh-ins", async () => {
    expect(await card(await signIn())).toBe(null);
  });
  it("uses no sensor weight while health sharing is off, neither on the card nor for the agents", async () => {
    const u = await person({ pct: 0 });
    await u.say("hello");
    expect(ai.prompts.at(-1)!.text).toContain("Slower than planned");
    await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: false });
    expect(await card(u)).toBe(null);
    for (const extra of [{}, { about: { topic: "course" } }]) {
      await u.say("and now?", extra);
      expect(ai.prompts.at(-1)!.text).not.toMatch(/Slower than planned|84\.\d|83\.\d/);
    }
  });
  it("hears a reason that no agent saved", async () => {
    const u = await person();
    await u.say("By the way, I'm pregnant");
    expect(await card(u)).toBe(null);
    await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: false });
    ai.mirror.push(tool("log_weight", { kg: 84 }), { text: "Ok." });
    await u.say("84 today");
    expect(await card(u)).toBe(null);
  });
  it("takes the careful end of a birth year", async () => {
    const year = Number(D.slice(0, 4));
    for (const [y, there] of [[year - 18, false], [year - 19, true], [year - 64, true], [year - 65, false]] as const) {
      const u = await signIn();
      ai.mirror.push({ tools: [{ name: "save_profile", input: { heightCm: 180, birthYear: y } }, { name: "set_goal", input: { targetKg: 75 } }] }, { text: "Good." });
      await u.say(`born in ${y}, 180 cm, want 75`);
      await upload(u, going(-0.5, { end: D }));
      expect([y, (await card(u)) !== null]).toEqual([y, there]);
    }
  });
  it("is silent for card and agents alike when the newest weight is already light", async () => {
    const u = await person({ target: 66 });
    await upload(u, going(-0.2, { kg: 68.6, wobble: -0.8, end: D }));
    expect(await card(u)).toBe(null);
    await u.say("hello");
    expect(ai.prompts.at(-1)!.text).toContain("Off limits");
  });
  it("asks for age and height first, but warns about a quick loss without them", async () => {
    const bare = { heightCm: undefined, age: undefined };
    const c = await card(await person({ profile: { ...bare, foodLikes: "soup" } }));
    expect([c.state, c.points, c.line]).toEqual(["needs", [], null]);
    expect((await card(await person({ profile: { ...bare, foodLikes: "soup" }, pct: -1.5 }))).state).toBe("fast");
  });
  it.each([["an illness", { limits: "type 2 diabetes" }], ["under 18", { age: 17 }], ["65 and over", { age: 66 }]])("is off with %s, and the agents are told", async (_, profile) => {
    const u = await person({ profile });
    expect(await card(u)).toBe(null);
    await u.say("hello");
    expect(ai.prompts.at(-1)!.text).toContain("Off limits");
  });
  it("comes back when the age was a slip", async () => {
    const u = await person({ profile: { age: 17 } });
    expect(await card(u)).toBe(null);
    ai.mirror.push(tool("save_profile", { age: 37 }), { text: "Got it." });
    await u.say("sorry, 37, and I am 180 cm");
    expect((await card(u)).state).toBe("needs"); // the height was lost with the refused message
  });
  it("stays off when the reason is remembered but hidden from the agents", async () => {
    const u = await person();
    ai.mirror.push(tool("save_memory", { text: "Had bulimia a few years ago" }), { text: "Thank you for telling me." });
    await u.say("I had bulimia a few years ago");
    expect(await card(u)).toBe(null);
    await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: false });
    ai.mirror.push(tool("log_weight", { kg: 84 }), { text: "Ok." });
    await u.say("84 today");
    expect(await card(u)).toBe(null);
  });
  it("can be asked about, and the agent gets the same words", async () => {
    const u = await person({ pct: 0 });
    expect((await card(u)).state).toBe("slow");
    await u.say("Why?", { about: { topic: "course" } });
    expect(ai.prompts.at(-1)!.text).toContain("Slower than planned");
    expect(ai.prompts.at(-1)!.text).toContain("Never a stricter plan");
    expect(ai.prompts.at(-1)!.text).toMatch(/Read from 14 weigh-ins in the last 28 days, the line through them goes from 8\d(\.\d)? kg on/);
  });
});
