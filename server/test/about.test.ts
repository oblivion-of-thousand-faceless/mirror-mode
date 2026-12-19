import { beforeEach, expect, it } from "vitest";
import { ai, inside, onboard, plus, resetAi, signIn, today, tool } from "./helpers.ts";

beforeEach(resetAi);
const D = today();

it("resolves what was tapped on the server, and only under the current consent", async () => {
  const u = await signIn();
  await u.req("POST", "/v1/health", { days: Array.from({ length: 10 }, (_, i) => ({ date: plus(D, -i), sleepMinutes: 291, steps: 4321, weightKg: 81.5, hrvSdnnMs: 47, restingHr: 59 })), workouts: [], deletedIds: [] });
  ai.mirror.push({ tools: [{ name: "log_meal", input: { name: "Soup", kcal: 300 } }, { name: "log_habit", input: { habit: "Read", done: true } }, { name: "log_workout", input: { title: "Rows", exercises: [{ name: "Row", muscle: "lats", sets: [{ reps: 8 }] }] } }] }, { text: "ok" });
  await u.say("soup, read, rows");
  await onboard(u);
  const habit = (await u.get("/v1/today")).habits[0].id, item = (await u.get(`/v1/day?date=${plus(D, 1)}`)).items[0].id;
  const told = async (about: object) => { await u.say("why?", { about }); return /\(asked while looking at (.*)\)\n/.exec(ai.prompts.at(-1)!.text)![1]!; };
  const sensor: [object, string, string][] = [[{ topic: "sleep" }, "4 h 51 min", "sleep"], [{ topic: "movement", ref: plus(D, -1) }, "4321 steps", "movement"], [{ topic: "weight" }, "81.5 kg", "weight"], [{ topic: "trend", ref: "hrv" }, "47 ms", "trend hrv"], [{ topic: "energy", ref: plus(D, -1) }, "of 100", "energy"]];
  for (const [about, value] of sensor) expect(await told(about)).toContain(value);
  expect(await told({ topic: "day", ref: D })).toContain("4321 steps");
  await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: false });
  for (const [about, , name] of sensor) expect(await told(about)).toBe(name);
  const day = await told({ topic: "day", ref: D });
  expect(day).toContain("Soup");
  expect(day).not.toMatch(/4321|291|81\.5|4 h 51/);
  // What the user said is still theirs to ask about.
  expect(await told({ topic: "food" })).toContain("300 kcal");
  expect(await told({ topic: "habits", ref: habit })).toContain("Read, done on 1 of the last 7 days");
  expect(await told({ topic: "muscle", ref: "lats" })).toContain("1 sets in 7 days");
  expect(await told({ topic: "item", ref: item })).toContain("text withheld"); // the plan was written with sensor data in view
});

it("refuses free text, unknown topics and refs that are not this user's", async () => {
  const a = await signIn(), b = await signIn();
  await onboard(a);
  ai.mirror.push(tool("log_habit", { habit: "Read" }), { text: "ok" });
  await a.say("read");
  const item = (await a.get(`/v1/day?date=${plus(D, 1)}`)).items[0].id, habit = (await a.get("/v1/today")).habits[0].id;
  const status = async (u: typeof a, about: unknown) => (await u.req("POST", "/v1/messages", { id: crypto.randomUUID(), text: "?", about })).status;
  for (const bad of ["Sleep 4 h", { topic: "hrv 47" }, { topic: "item" }, { topic: "item", ref: item }, { topic: "habits", ref: habit }, { topic: "muscle", ref: "heart" }, { topic: "trend", ref: "secret" }, { topic: "day", ref: "2026-02-31" }, { topic: "sleep", ref: "slept 4 h" }]) expect([bad, await status(b, bad)]).toEqual([bad, 400]);
  expect((await b.get("/v1/me")).limits.messagesLeft).toBe(60);
  expect(await status(a, { topic: "item", ref: item })).toBe(202);
});

it("ignores free text stored before topics existed, and names the local voice service in development", async () => {
  const u = await signIn(), id = crypto.randomUUID();
  ai.mirror.push({ fail: "down" });
  await u.req("POST", "/v1/messages", { id, text: "hm" });
  await u.reply(id);
  await inside(u, (_, s) => { s.storage.sql.exec("UPDATE messages SET about = 'HRV 47 ms' WHERE id = ?", id); });
  await u.req("POST", "/v1/messages", { id, text: "hm" });
  await u.reply(id);
  expect(ai.prompts.at(-1)!.text).not.toContain("47 ms");
  await inside(u, (p) => { p.env = { ...p.env, CLAUDE_BRIDGE_URL: "http://127.0.0.1:1" }; });
  expect((await u.get("/v1/me")).processors[1]).toEqual({ name: "Whisper on the developer's computer", purpose: "voice" });
});
