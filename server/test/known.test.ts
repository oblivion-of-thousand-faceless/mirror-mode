// What the person can read about themselves, and taking a wrong thing out of use by saying so.
import { beforeEach, expect, it } from "vitest";
import { refuses } from "../src/i18n.ts";
import { ai, gate, inside, okPlan, onboard, plus, resetAi, signIn, today, tool, until, type Api } from "./helpers.ts";

beforeEach(resetAi);
const D = today();
const run = (u: Api, ...q: [string, ...unknown[]][]) => inside(u, (_, s) => { for (const [sql, ...a] of q) s.storage.sql.exec(sql, ...a); });
/** Mornings never worked, evenings always did. */
const history = (u: Api, sensor = 0) => run(u, ...[1, 2, 3, 4, 5, 6].map((d): [string, ...unknown[]] => ["INSERT INTO plan_items (id, date, area, title, at_time, status, sort, rev, sensor) VALUES (?, ?, 'training', ?, ?, ?, 1, 1, ?)", `old${d}`, plus(D, -d), d % 2 ? "Run" : "Climbing", d % 2 ? "07:00" : "18:30", d % 2 ? "skipped" : "done", sensor]));
const known = (u: Api) => u.get("/v1/known");
const profile = (u: Api, input: object, text = "about me") => { ai.mirror.push(tool("save_profile", input), { text: "ok" }); return u.say(text); };
/** Says something about a line while the model tries to drop `ref`. */
const drop = async (u: Api, ref: string, text: string, about: string | null = ref) => {
  ai.mirror.push(tool("forget", { ref: ref.split("~")[0] }), { text: "ok" });
  const { reply } = await u.say(text, about ? { about: { topic: "known", ref: about } } : {});
  return { reply, result: ai.prompts.at(-1)!.results, prompt: ai.prompts.at(-1)!.text };
};
const undo = (u: Api, r: any) => u.req("POST", `/v1/receipts/${r.receipts[0].id}/undo`);

it("is empty for a new person and shows every kind of line for a known one", async () => {
  const u = await signIn();
  expect(await known(u)).toEqual({ noticed: [], limits: [], said: [], remembered: [], paused: false });
  await history(u);
  await profile(u, { trainingLikes: "Climbing", foodDislikes: "Peanuts, an allergy", kcalTarget: 2300, limits: "No injuries", age: 34 });
  ai.mirror.push(tool("save_memory", { text: "Sam climbs with them on Sundays" }), tool("change_plan", { constraint: { text: "Left knee: no jumps", area: "training", until: plus(D, 1), regions: ["knee"] } }), tool("set_goal", { text: "Ten pull-ups", targetKg: 79 }), { text: "ok" });
  await u.say("more");
  const k = await known(u);
  expect(k.noticed).toEqual([{
    ref: "noticed.training", area: "training", text: "Works best in the evening", parts: [{ part: "morning", label: "Morning", done: 0, of: 3 }, { part: "evening", label: "Evening", done: 3, of: 3 }],
    notes: ["It didn't happen in the morning the last 3 times, so I look for another time or something smaller."],
  }]);
  expect(k.limits).toMatchObject([{ area: "training", text: "Left knee: no jumps", detail: "until tomorrow" }]);
  expect(k.said.map((x: any) => [x.label, x.text])).toEqual([["Goal", "Ten pull-ups, 79 kg"], ["You like", "Climbing"], ["You avoid", "Peanuts, an allergy"], ["Energy a day", "2300 kcal"], ["Age", "34 years old"]]);
  expect(k.remembered).toMatchObject([{ text: "Sam climbs with them on Sundays", detail: null }]);
  await u.req("PATCH", "/v1/me", { language: "uk" });
  const uk = await known(u);
  expect(uk.noticed[0].text).toMatch(/\p{Script=Cyrillic}/u);
  for (const x of [...uk.noticed[0].notes, ...uk.said.map((f: any) => f.label), uk.limits[0].detail]) expect(x).toMatch(/\p{Script=Cyrillic}/u);
});

it("shows one wish saved twice as one line", async () => {
  const u = await signIn();
  await profile(u, { aim: "Get strong" });
  ai.mirror.push(tool("set_goal", { text: "get strong" }), { text: "ok" });
  await u.say("that's my goal");
  expect((await known(u)).said.map((x: any) => x.ref)).toEqual(["goal"]);
});

it("drops a memory, stops reading where it was said, and undo brings both back", async () => {
  const u = await signIn();
  ai.mirror.push(tool("save_memory", { text: "Sam climbs on Sundays" }), { text: "Noted about Sam." });
  const first = await u.say("Sam and me climb on Sundays");
  const ref = (await known(u)).remembered[0].ref;
  const { reply } = await drop(u, ref, "Don't use this any more");
  expect(reply.receipts).toMatchObject([{ kind: "forgotten", title: "No longer used: Sam climbs on Sundays", undoable: true }]);
  expect((await known(u)).remembered).toEqual([]);
  // The old receipt must not offer an undo that can only fail.
  expect((await u.reply(first.id)).receipts[0].undone).toBe(true);
  await u.say("hello");
  expect(ai.prompts.at(-1)!.text).not.toContain("climb on Sundays");
  expect(ai.prompts.at(-1)!.text).not.toContain("Noted about Sam");
  expect((await undo(u, reply)).status).toBe(200);
  await u.say("hello again");
  expect(ai.prompts.at(-1)!.text).toContain(`[${ref}] Sam climbs on Sundays`);
  expect(ai.prompts.at(-1)!.text).toContain("Sam and me climb on Sundays");
});

it("keeps what was dropped from the planner too", async () => {
  const u = await signIn();
  await profile(u, { trainingLikes: "Rowing machines" }, "I love rowing machines");
  await drop(u, (await known(u)).said[0].ref, "Don't use this any more");
  resetAi();
  await onboard(u);
  expect(ai.prompts.find((p) => p.who === "planner")!.text).not.toMatch(/rowing machines/i);
});

it("drops nothing for a question, a photo, unrelated words or a refusal about something else", async () => {
  const u = await signIn();
  await profile(u, { trainingLikes: "Climbing", foodLikes: "Soup" });
  const [likes, soup] = (await known(u)).said.map((x: any) => x.ref);
  for (const [ref, text, about] of [[likes, "How do you know?", likes], [likes, "Isn't that old?", likes], [likes, "Thanks, good to see", likes], [likes, "No, not today", null], [soup, "Don't use this any more", likes]] as [string, string, string | null][]) {
    const r = await drop(u, ref, text, about);
    expect(r.reply.receipts, text).toEqual([]);
    expect(r.result, text).toContain("stays");
  }
  expect((await known(u)).said.length).toBe(2);
  expect((await drop(u, likes, "Forget the climbing, please", null)).reply.receipts.length).toBe(1); // named in words
});

it("never drops limits, allergies, the goal or personal data", async () => {
  const u = await signIn();
  await profile(u, { limits: "Bad left knee", limitRegions: ["knee"], foodDislikes: "Peanuts, an allergy", other: "Takes medication", age: 40, equipment: ["dumbbells"] });
  for (const ref of ["profile.limits", "profile.limitRegions", "profile.okRegions", "profile.foodDislikes", "profile.other", "profile.age", "profile.equipment", "profile.aim", "goal", "noticed.money", "profile.trainingLikes.extra", "c_1", "settings", "e_1"]) {
    const r = await drop(u, ref, "Forget the knee and the peanuts, don't use it", null);
    expect(r.reply.receipts, ref).toEqual([]);
    expect(r.result, ref).toContain("cannot be dropped");
  }
  expect((await known(u)).said.length).toBe(5);
});

it("undoes a field although its neighbour changed since, and not over a newer value", async () => {
  const u = await signIn();
  await run(u, ["INSERT INTO docs (id, data, rev) VALUES ('profile', '{\"foodStyle\":\"Three meals\"}', 1) ON CONFLICT (id) DO UPDATE SET data = excluded.data"]);
  const style = async () => (await known(u)).said.find((x: any) => x.ref.startsWith("profile.foodStyle"));
  const { reply } = await drop(u, (await style()).ref, "Don't use this any more");
  expect(await style()).toBeUndefined(); // also the oldest document stays covered
  await profile(u, { proteinTarget: 140 });
  expect((await undo(u, reply)).status).toBe(200);
  expect((await style()).text).toBe("Three meals");
  expect((await known(u)).said.length).toBe(2);
  const again = await drop(u, (await style()).ref, "Don't use this any more");
  await profile(u, { foodStyle: "Two meals" });
  expect((await undo(u, again.reply)).status).toBe(409);
  expect((await style()).text).toBe("Two meals");
});

it("does not drop a value that changed after it was read", async () => {
  const u = await signIn();
  await profile(u, { wakeTime: "07:00" });
  const { ref } = (await known(u)).said[0];
  await profile(u, { wakeTime: "08:30" });
  const r = await drop(u, ref, "Don't use this any more");
  expect(r.prompt).toContain("changed since they looked at it");
  expect(r.result).toContain("changed since");
  expect((await known(u)).said[0].text).toBe("08:30");
});

it("counts an area from scratch, for the agents and the screen, plans and workouts alike", async () => {
  const u = await signIn();
  await history(u);
  await run(u, ...[1, 2, 3, 4].map((d): [string, ...unknown[]] => ["INSERT INTO entries (id, area, kind, date, time, data, source, created_at, rev) VALUES (?, 'training', 'workout', ?, '18:00', '{\"title\":\"Row\",\"exercises\":[]}', 'apple_health', ?, 1)", `w${d}`, plus(D, -d), new Date().toISOString()]));
  expect((await known(u)).noticed[0].notes[0]).toBe("You trained in the evening on 4 of 4 days.");
  const asked = await drop(u, "noticed.training", "How do you know?");
  expect(asked.prompt).toContain("Evening: 3 of 3 done");
  const { reply } = await drop(u, "noticed.training", "Count this from scratch");
  expect(reply.receipts[0].title).toBe("Training: counting from scratch");
  expect((await known(u)).noticed).toEqual([]);
  await u.say("hi");
  expect(ai.prompts.at(-1)!.text).not.toContain("How plans have fitted them (");
  await undo(u, reply);
  expect((await known(u)).noticed.length).toBe(1);
});

it("makes tomorrow's plan again after something was dropped and after its undo", async () => {
  const u = await signIn();
  await onboard(u);
  await profile(u, { trainingLikes: "Climbing" });
  await u.planned();
  const { ref } = (await known(u)).said[0], plans = () => ai.prompts.filter((p) => p.who === "planner" && p.text.includes(`Plan `) && p.text.includes(plus(D, 1))).length;
  const before = plans(), { reply } = await drop(u, ref, "Don't use this any more");
  await u.planned();
  const after = plans();
  expect(after).toBeGreaterThan(before);
  await undo(u, reply);
  await u.planned();
  expect(plans()).toBeGreaterThan(after);
});

it("keeps withheld memories from the model, on the line, in the result and on a retry", async () => {
  const u = await signIn();
  await history(u, 1);
  await run(u, ["INSERT INTO memory (id, text, created_at, rev, sensor) VALUES ('m_secret', 'Pulse was 99 at night', ?, 1, 1)", new Date().toISOString()], ["INSERT OR REPLACE INTO meta (key, value) VALUES ('sensorSeen', 'true')"]);
  await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: false });
  const k = await known(u);
  expect(k).toMatchObject({ noticed: [], paused: true, remembered: [{ text: "Pulse was 99 at night", detail: "Not used while health sharing is off" }] });
  ai.mirror.push(tool("forget", { ref: "m_secret" }), { fail: "cut off" }, { fail: "cut off" }, { fail: "cut off" });
  const id = crypto.randomUUID(), body = { id, text: "Don't use this any more", about: { topic: "known", ref: "m_secret" } };
  await u.req("POST", "/v1/messages", body);
  expect((await u.reply(id)).status).toBe("error");
  ai.mirror = [tool("forget", { ref: "m_secret" }), { text: "Done." }];
  await u.req("POST", "/v1/messages", body);
  expect((await u.reply(id)).receipts.length).toBe(1);
  expect((await known(u)).remembered).toEqual([]);
  for (const p of ai.prompts) expect(p.text + p.results).not.toContain("Pulse was 99");
});

it("says which memories are too old to be read", async () => {
  const u = await signIn();
  await run(u, ...Array.from({ length: 41 }, (_, i): [string, ...unknown[]] => ["INSERT INTO memory (id, text, created_at, rev) VALUES (?, ?, ?, 1)", `m_${i}`, `thing ${i}`, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()]));
  const r = (await known(u)).remembered;
  expect(r.filter((x: any) => x.detail === null).length).toBe(40);
  expect(r.at(-1)).toMatchObject({ ref: "m_0", detail: "An older one, not used at the moment" });
});

it("takes a line that is gone, refuses a made-up one, and shares the limit of three", async () => {
  const u = await signIn();
  expect((await drop(u, "m_gone", "Don't use this any more")).prompt).toContain("[m_gone]: no longer there");
  for (const ref of ["profile.secret", "drop table", "", null]) expect((await u.req("POST", "/v1/messages", { id: crypto.randomUUID(), text: "x", about: { topic: "known", ref } })).status).toBe(400);
  await profile(u, { trainingLikes: "Climbing", foodLikes: "Soup", wakeTime: "07:00", mainFocus: "Thesis" });
  ai.mirror.push({ tools: ["trainingLikes", "foodLikes", "wakeTime", "mainFocus"].map((f) => ({ name: "forget", input: { ref: `profile.${f}` } })) }, { text: "ok" });
  expect((await u.say("Forget climbing, soup, 07:00 and the thesis")).reply.receipts.length).toBe(3);
});

it("knows a refusal in both languages", () => {
  for (const t of ["Don't use this any more", "That's not right", "count this from scratch", "\u0411\u0456\u043b\u044c\u0448\u0435 \u043d\u0435 \u0432\u0440\u0430\u0445\u043e\u0432\u0443\u0439 \u0446\u0435", "\u0420\u0430\u0445\u0443\u0439 \u0446\u0435 \u0437 \u043d\u0443\u043b\u044f"]) expect(refuses(t), t).toBe(true);
  for (const t of ["Don't forget this", "Never delete that", "I don't want you to forget this", "I do not want this deleted", "\u042f \u043d\u0435 \u0445\u043e\u0447\u0443 \u0449\u043e\u0431 \u0442\u0438 \u0446\u0435 \u0437\u0430\u0431\u0443\u0432\u0430\u0432", "Tell me more over dinner", "Not now, don't drop it", "\u041d\u0435 \u0437\u0430\u0431\u0443\u0434\u044c \u0446\u0435", "\u041d\u0435 \u0432\u0438\u0434\u0430\u043b\u044f\u0439 \u0446\u0435", "How do you know", "I noticed another thing", "\u0417\u0432\u0456\u0434\u043a\u0438 \u0442\u0438 \u0437\u043d\u0430\u0454\u0448"]) expect(refuses(t), t).toBe(false);
});

it("starts only the area from scratch that was looked at", async () => {
  const u = await signIn();
  for (const ref of ["noticed.food", "noticed.sleep"]) expect((await drop(u, ref, "Count this from scratch", "noticed.training")).reply.receipts).toEqual([]);
});

it("takes back only the latest of two drops, and not a document that was undone", async () => {
  const u = await signIn(), style = async () => (await known(u)).said.find((x: any) => x.ref.startsWith("profile.foodStyle"))?.text;
  const go = async () => (await drop(u, (await known(u)).said[0].ref, "Don't use this any more")).reply;
  await profile(u, { foodStyle: "Vegetarian" });
  const a = await go();
  await profile(u, { foodStyle: "Vegan" });
  const b = await go();
  expect((await undo(u, a)).status).toBe(409);
  expect((await undo(u, b)).status).toBe(200);
  expect(await style()).toBe("Vegan");

  const v = await signIn();
  await run(v, ["INSERT INTO docs (id, data, rev) VALUES ('profile', '{\"foodStyle\":\"Vegetarian\"}', 1) ON CONFLICT (id) DO UPDATE SET data = excluded.data"]);
  await undo(v, (await profile(v, { foodStyle: "Vegan" })).reply);
  const c = (await drop(v, (await known(v)).said[0].ref, "Don't use this any more")).reply;
  await undo(v, c);
  expect((await known(v)).said[0].text).toBe("Vegetarian");

  // With nothing in between, the receipts come apart one by one.
  const w = await signIn(), first = (await profile(w, { foodStyle: "Vegan" })).reply, d = (await drop(w, (await known(w)).said[0].ref, "Don't use this any more")).reply;
  expect((await undo(w, d)).status).toBe(200);
  expect((await undo(w, first)).status).toBe(200);
  expect((await known(w)).said).toEqual([]);
});

it("starts a running planner again without the words it had read", async () => {
  const u = await signIn();
  await onboard(u);
  await profile(u, { trainingLikes: "Rowing machines" }, "I love rowing machines");
  await u.planned();
  const { ref } = (await known(u)).said[0], g = gate();
  ai.planner.push(async () => { await g.wait(); return okPlan(); });
  // A new limit has tomorrow planned again; that run is held while something is dropped.
  ai.mirror.push(tool("change_plan", { constraint: { text: "Sore wrist", area: "training", until: plus(D, 2), regions: ["wrist"] } }), { text: "ok" });
  await u.say("my wrist is sore");
  await until(async () => g.reached);
  const seen = ai.prompts.filter((p) => p.who === "planner"), used = await inside(u, (_, st) => st.storage.sql.exec("SELECT n FROM usage WHERE day = ? AND what = 'plans'", plus(D, 1)).one().n);
  expect(seen.at(-1)!.text).toMatch(/rowing machines/i);
  await drop(u, ref, "Don't use this any more");
  g.open = true;
  expect(await inside(u, (_, st) => st.storage.sql.exec("SELECT COALESCE(SUM(n), 0) AS n FROM usage WHERE day = ? AND what = 'plans'", plus(D, 1)).one().n)).toBeLessThanOrEqual(used);
  await u.planned();
  const later = ai.prompts.filter((p) => p.who === "planner").slice(seen.length);
  expect(later.length).toBeGreaterThan(0);
  for (const p of later) expect(p.text + p.results).not.toMatch(/rowing machines/i);
  expect((await u.get("/v1/today")).next.items.length).toBeGreaterThan(0);
});

it("plans tomorrow again although the answer broke off after the drop", async () => {
  const u = await signIn();
  await onboard(u);
  await profile(u, { trainingLikes: "Rowing machines" });
  await u.planned();
  const { ref } = (await known(u)).said[0], planners = () => ai.prompts.filter((p) => p.who === "planner").length, before = planners();
  ai.mirror.push(tool("forget", { ref: ref.split("~")[0] }), { fail: "cut off" }, { fail: "cut off" }, { fail: "cut off" });
  expect((await u.say("Don't use this any more", { about: { topic: "known", ref } })).reply.status).toBe("error");
  await u.planned();
  expect(planners()).toBeGreaterThan(before);
});

it("shows the whole count when the parts leave something out, and names a missing time", async () => {
  const u = await signIn(), add = (d: number, when: string | null, status: string): [string, ...unknown[]] => ["INSERT INTO plan_items (id, date, area, title, at_time, status, sort, rev) VALUES (?, ?, 'training', 'Run', ?, ?, 1, 1)", `x${d}`, plus(D, -d), when, status];
  await run(u, add(1, "07:00", "skipped"), add(2, "07:00", "skipped"), add(3, "18:00", "done"), add(4, "18:00", "done"), add(5, "18:00", "done"));
  expect((await known(u)).noticed[0]).toMatchObject({ text: "Works well in the evening", parts: [{ label: "Evening", done: 3, of: 3 }, { part: null, label: "All together", done: 3, of: 5 }] });
  const v = await signIn();
  await run(v, add(1, null, "skipped"), add(2, null, "skipped"), add(3, null, "skipped"));
  expect((await known(v)).noticed[0]).toMatchObject({ text: "Not working out without a set time", notes: ["Without a set time it didn't happen the last 3 times, so I look for a time or something smaller."] });
});

it("tells the age behind a birth year", async () => {
  const u = await signIn();
  await profile(u, { birthYear: 1992 }, "born in 1992");
  expect((await drop(u, "profile.age", "How do you know?")).prompt).toMatch(/\[profile\.age\]: 3\d/);
});

it("finds a limit that has only its parts of the body", async () => {
  const u = await signIn();
  await profile(u, { limitRegions: ["knee"] });
  const line = (await known(u)).said[0];
  expect(line).toMatchObject({ text: "knee", droppable: false });
  expect((await drop(u, line.ref, "What does it change?")).prompt).toContain('["knee"]');
});
