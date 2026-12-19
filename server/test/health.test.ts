import { beforeEach, describe, expect, it } from "vitest";
import { ai, call, env, inside, plus, resetAi, signIn, today, tool, until } from "./helpers.ts";

beforeEach(resetAi);
const D = today();
const day = (date: string, o: object = {}) => ({ date, sleepMinutes: null, bedtime: null, wake: null, hrvSdnnMs: null, restingHr: null, steps: null, activeKcal: null, weightKg: null, ...o });
const post = (u: any, o: object) => u.req("POST", "/v1/health", { days: [], workouts: [], deletedIds: [], ...o });

describe("a user with nothing", () => {
  it("gets honest empty answers everywhere", async () => {
    const u = await signIn(undefined, { consent: false });
    expect(await u.get("/v1/me")).toMatchObject({ name: null, onboarded: false, timezone: "UTC", language: null, theme: null, limits: { messagesLeft: 60 }, features: { whoop: false }, aiProvider: "Anthropic (Claude)",
      processors: [{ name: "Anthropic (Claude)", purpose: "replies" }, { name: "Cloudflare (Workers AI)", purpose: "voice" }] });
    expect(await u.get("/v1/today")).toMatchObject({
      date: D, planState: "onboarding", headline: null, reason: null, items: [], next: null, energy: null, sleep: null, movement: null, habits: [], causes: [],
      food: { kcal: 0, kcalTarget: null, proteinG: 0, proteinTarget: null, meals: 0 }, health: { connected: false, lastSync: null },
    });
    const body = await u.get("/v1/body");
    expect(body.weight).toEqual({ points: [], latestKg: null, trendKg: null, goalKg: null });
    expect(body.goal).toBeNull();
    expect(body.muscles.length).toBe(16);
    expect(body.muscles.every((m: any) => m.load === 0 && m.lastTrained === null && m.trend === "none" && m.trendPct === null)).toBe(true);
    expect(await u.get("/v1/trends?days=30")).toEqual({ series: [] });
    expect(await u.get(`/v1/day?date=${D}`)).toEqual({ date: D, headline: null, items: [], entries: [] });
    expect(await u.get(`/v1/calendar?from=${D}&to=${D}`)).toEqual({ firstDate: null, days: [{ date: D, done: 0, total: 0, state: "none" }] });
    expect((await u.get("/v1/export")).entries).toEqual([]);
    expect((await u.req("GET", "/v1/nope")).status).toBe(404);
    expect(JSON.stringify([await u.get("/v1/today"), body])).not.toMatch(/NaN|Infinity|undefined/);
  });
});

describe("health data", () => {
  it("replaces days, updates and deletes workouts by id", async () => {
    const u = await signIn();
    const w = { id: "hk-1", date: D, start: `${D}T07:00:00.000Z`, type: "running", minutes: 30, kcal: 300 };
    expect((await post(u, { days: [day(D, { sleepMinutes: 400, steps: 5000 })], workouts: [w] })).body).toEqual({ accepted: 2 });
    await post(u, { days: [day(D, { steps: 6000 })], workouts: [{ ...w, minutes: 35 }] });
    let t = await u.get("/v1/today");
    expect(t).toMatchObject({ sleep: null, movement: { steps: 6000, usualSteps: null, workoutMinutes: 35 }, health: { connected: true } });
    expect((await u.get(`/v1/day?date=${D}`)).entries.map((e: any) => [e.kind, e.source])).toEqual([["workout", "apple_health"], ["steps", "apple_health"]]);
    await post(u, { deletedIds: ["hk-1", "unknown"] });
    t = await u.get("/v1/today");
    expect(t.movement).toEqual({ steps: 6000, usualSteps: null, workoutMinutes: null });
    await post(u, { workouts: [w] }); // recorded again after a deletion
    expect((await u.get("/v1/today")).movement.workoutMinutes).toBe(30);
    expect((await post(u, { days: [day("2026-13-01")] })).status).toBe(400);
    expect((await post(u, { days: [day(D, { sleepMinutes: 5000 })] })).status).toBe(400);
  });

  it("prefers sensors, keeps what was said, and counts one session once", async () => {
    const u = await signIn();
    ai.mirror.push({ tools: [
      { name: "log_sleep", input: { minutes: 300, quality: 2, approximate: true } }, { name: "log_weight", input: { kg: 82 } },
      { name: "log_workout", input: { title: "Pull", time: "07:10", date: plus(D, -1), exercises: [{ name: "Row", muscle: "upper_back", secondary: ["biceps"], sets: [{ reps: 8, weightKg: 60 }] }] } },
    ] }, { text: "ok" });
    await u.say("slept badly, about 5 hours, 82 kg, did a pull session yesterday");
    expect((await u.get("/v1/today")).sleep).toMatchObject({ minutes: 300, source: "chat" });
    await post(u, { days: [day(D, { sleepMinutes: 330, weightKg: 81.4 })], workouts: [{ id: "s1", date: plus(D, -1), start: `${plus(D, -1)}T07:00:00.000Z`, type: "strength", minutes: 50, kcal: null }] });
    expect((await u.get("/v1/today")).sleep).toMatchObject({ minutes: 330, source: "apple_health" });
    expect((await u.get("/v1/body")).weight.latestKg).toBe(81.4);
    const y = await u.get(`/v1/day?date=${plus(D, -1)}`);
    expect(y.entries).toMatchObject([{ title: "Pull", source: "chat", detail: "50 min, 1 set" }]);
    await post(u, { days: [day(D)] }); // the sensor value disappears, the said one is still there
    expect((await u.get("/v1/today")).sleep).toMatchObject({ minutes: 300, source: "chat" });
    const back = (await u.get("/v1/body")).muscles;
    expect(back.find((m: any) => m.id === "upper_back")).toMatchObject({ sets7d: 1, trend: "none" });
    expect(back.find((m: any) => m.id === "biceps")).toMatchObject({ sets7d: 0.5, lastTrained: null });
  });

  it("scores energy only from two real inputs and explains it", async () => {
    const u = await signIn();
    await post(u, { days: [day(D, { sleepMinutes: 290 })] });
    expect((await u.get("/v1/today")).energy).toBeNull();
    ai.mirror.push(tool("log_mood_energy", { energy: 2, mood: "tired" }), { text: "ok" });
    await u.say("tired");
    const e = (await u.get("/v1/today")).energy;
    expect(e).toMatchObject({ confidence: "low", parts: [{ id: "sleep" }, { id: "self", text: "You said 2 out of 5" }] });
    expect(e.score).toBeLessThanOrEqual(50);
    // Ten earlier days give a baseline for heart values and for trends.
    await post(u, { days: Array.from({ length: 11 }, (_, i) => day(plus(D, i - 10), { sleepMinutes: i === 10 ? 290 : 450, hrvSdnnMs: i === 10 ? 30 : 50, restingHr: 55 })) });
    const t = await u.get("/v1/today");
    expect(t.energy).toMatchObject({ confidence: "high" });
    expect(t.energy.parts.map((p: any) => p.id)).toEqual(["sleep", "hrv", "restingHr", "self"]);
    expect(t.sleep.usualMinutes).toBe(450);
    expect(t.causes.map((c: any) => c.tone)).toEqual(["bad", "bad"]);
    const s = (await u.get("/v1/trends?days=30")).series;
    expect(s.map((x: any) => x.id)).toEqual(["sleep", "energy", "hrv", "restingHr"]);
    expect(s[0]).toMatchObject({ unit: "h", area: "sleep", usualLow: 7.5, usualHigh: 7.5 });
    expect((await u.req("GET", "/v1/trends?days=2")).status).toBe(400);
  });
});

describe("habits", () => {
  it("keeps silence apart from no", async () => {
    const u = await signIn();
    ai.mirror.push({ tools: [{ name: "log_habit", input: { habit: "Read 10 pages", perWeek: 5, icon: "book.fill" } }, { name: "log_habit", input: { habit: "read 10 pages", done: true } }, { name: "log_habit", input: { habit: "Read 10 pages", done: false, date: plus(D, -1) } }] }, { text: "ok" });
    const r = await u.say("want to read 10 pages a day, did it today, not yesterday");
    expect(r.reply.receipts.map((x: any) => x.title)).toEqual(["New habit: Read 10 pages", "Read 10 pages", "Read 10 pages"]);
    expect((await u.get("/v1/today")).habits).toMatchObject([{ title: "Read 10 pages", icon: "book.fill", perWeek: 5, doneToday: true, last7: [null, null, null, null, null, false, true] }]);
  });
});

describe("WHOOP", () => {
  it("does not exist while the flag is off, even with old rows", async () => {
    const u = await signIn();
    for (const [m, p] of [["GET", "/v1/connections"], ["POST", "/v1/connections/whoop/start"], ["DELETE", "/v1/connections/whoop"]] as const) expect((await u.req(m, p, m === "POST" ? {} : undefined)).body.error.code).toBe("not_found");
    expect((await call(null, "GET", "/v1/connections/whoop/callback?state=a&code=b")).status).toBe(404);
    await inside(u, (_, s) => { s.storage.sql.exec("INSERT INTO health_days (date, source, sleep_min, updated_at) VALUES (?, 'whoop', 400, 'x')", D); });
    expect((await u.get("/v1/today"))).toMatchObject({ sleep: null, health: { connected: false } });
    expect(JSON.stringify(await u.get("/v1/export"))).not.toMatch(/"source":"whoop"/);
  });

  it("connects, syncs recorded-shape data, ranks first and is deleted on disconnect when the flag is on", async () => {
    const u = await signIn(), on = { ...env, FEATURE_WHOOP: "1" };
    await inside(u, (p) => { p.env = { ...p.env, FEATURE_WHOOP: "1", WHOOP_CLIENT_ID: "id", WHOOP_CLIENT_SECRET: "secret" }; });
    const real = globalThis.fetch, calls: string[] = [];
    globalThis.fetch = (async (input: any, init?: RequestInit) => {
      const url = String(input); calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      if (url.includes("/oauth2/token")) return Response.json({ access_token: "a", refresh_token: `r${calls.length}` });
      if (url.includes("/activity/sleep")) return Response.json({ records: [{ id: "s1", nap: false, score_state: "SCORED", start: `${plus(D, -1)}T22:30:00.000Z`, end: `${D}T06:00:00.000Z`, timezone_offset: "+00:00", score: { stage_summary: { total_in_bed_time_milli: 27_000_000, total_awake_time_milli: 1_800_000 } } }] });
      if (url.includes("/recovery")) return Response.json({ records: [{ sleep_id: "s1", score_state: "SCORED", created_at: `${D}T06:00:00.000Z`, score: { hrv_rmssd_milli: 61.2, resting_heart_rate: 51 } }] });
      return Response.json({ records: [] });
    }) as typeof fetch;
    try {
      const start = await call(u.token, "POST", "/v1/connections/whoop/start", {}, { env: on });
      const state = new URL(start.body.url).searchParams.get("state")!;
      const back = await call(null, "GET", `/v1/connections/whoop/callback?state=${state}&code=c`, undefined, { env: on });
      expect(back.headers.get("location")).toBe("mirrormode://whoop?ok=1");
      expect((await call(null, "GET", `/v1/connections/whoop/callback?state=${state}&code=c`, undefined, { env: on })).headers.get("location")).toBe("mirrormode://whoop?ok=0");
      await until(async () => (await call(u.token, "GET", "/v1/connections", undefined, { env: on })).body.connections[0].lastSync);
      await post(u, { days: [day(D, { sleepMinutes: 300 })] });
      expect((await u.get("/v1/today")).sleep).toMatchObject({ minutes: 420, source: "whoop", bedtime: "22:30" });
      expect(JSON.stringify(await u.get("/v1/export"))).not.toMatch(/"r\d+"/); // no tokens in an export
      expect((await call(u.token, "DELETE", "/v1/connections/whoop", undefined, { env: on })).status).toBe(204);
      expect(calls.at(-1)).toBe("DELETE /developer/v2/user/access");
      expect((await u.get("/v1/today")).sleep).toMatchObject({ minutes: 300, source: "apple_health" });
    } finally {
      globalThis.fetch = real;
    }
  });
});
