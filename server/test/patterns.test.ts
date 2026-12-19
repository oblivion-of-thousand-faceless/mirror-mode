import { beforeEach, describe, expect, it } from "vitest";
import { planPatterns, trainingTime, type PastItem } from "../src/core/patterns.ts";
import { ai, inside, onboard, plus, resetAi, signIn, today, tool, type Api } from "./helpers.ts";

const T = "2026-12-19";
const item = (ago: number, status: PastItem["status"], when: string | null = "07:00", more: Partial<PastItem> = {}): PastItem => ({ date: plus(T, -ago), area: "training", title: "Easy run", when, status, note: null, limited: false, moved: false, ...more });
const stuck = (xs: PastItem[]) => planPatterns(xs, T).filter((l) => l.startsWith("KEEPS NOT"));

describe("plan patterns", () => {
  it("says nothing about a new person or a few days", () => {
    expect(planPatterns([], T)).toEqual([]);
    expect(planPatterns([item(1, "skipped"), item(2, "skipped"), item(3, "done")], T)).toEqual([]);
  });
  it("compares parts of the day and names silence as unknown", () => {
    const xs = [1, 3, 5].map((d) => item(d, "skipped")).concat([2, 4, 6].map((d) => item(d, "done", "18:30", { title: "Climbing" })), [item(7, "open"), item(8, "open")]);
    expect(planPatterns(xs, T)).toEqual([
      "training: 3 done, 3 marked as not done, 2 unknown; planned for the morning 0 of 3 done, planned for the evening 3 of 3 done",
      "KEEPS NOT HAPPENING: training in the morning, the last 3 times (Easy run)",
    ]);
  });
  it("never reads silence as a miss", () => expect(planPatterns([1, 2, 3, 4, 5, 6].map((d) => item(d, "open")), T)).toEqual([]));
  it("leaves out what a limit took off", () => expect(planPatterns([1, 2, 3, 4].map((d) => item(d, "skipped", "07:00", { limited: true })), T)).toEqual([]));
  it("needs three different days in a row, and one done item clears it", () => {
    expect(stuck([item(1, "skipped"), item(1, "skipped", "08:00"), item(1, "skipped", "09:00")])).toEqual([]);
    expect(stuck([item(1, "skipped"), item(2, "skipped"), item(3, "skipped")]).length).toBe(1);
    expect(stuck([item(1, "done"), item(2, "skipped"), item(3, "skipped"), item(4, "skipped")])).toEqual([]);
    expect(stuck([item(1, "skipped"), item(1, "done", "09:00"), item(2, "skipped"), item(3, "skipped")])).toEqual([]);
    expect(stuck([item(1, "skipped"), item(2, "skipped", "18:00"), item(3, "skipped")])).toEqual([]);
  });
  it("names the reasons given, and compares times only where a time can be chosen", () => {
    expect(stuck([item(1, "skipped", "07:00", { note: "overslept" }), item(2, "skipped"), item(3, "skipped")])[0]).toContain("(Easy run: overslept; Easy run)");
    expect(stuck([1, 2, 3].map((d) => item(d, "skipped", "22:30", { area: "sleep", title: "Early night" })))).toEqual(["KEEPS NOT HAPPENING: sleep, the last 3 times (Early night)"]);
  });
  it("reads a moved item as a no to the time, not to the thing", () => {
    const xs = [1, 2, 3, 4].flatMap((d) => [item(d, "skipped", "07:00", { moved: true }), item(d, "done", "18:00")]);
    expect(planPatterns(xs, T)).toEqual(["training: 4 done, 0 marked as not done; planned for the morning 0 of 4 done, planned for the evening 4 of 4 done", "KEEPS NOT HAPPENING: training in the morning, the last 3 times (Easy run)"]);
  });
  it("does not call training unknown on a day with a workout", () => {
    const xs = [1, 2, 3, 4].map((d) => item(d, "done")).concat(item(5, "open"), item(6, "open"));
    expect(planPatterns(xs, T, new Set([plus(T, -5)]))[0]).toContain("4 done, 0 marked as not done, 1 unknown");
  });
  it("forgets what is old, and ignores today and tomorrow", () => {
    expect(stuck([15, 16, 17].map((d) => item(d, "skipped")))).toEqual([]);
    expect(planPatterns([29, 30, 31, 32].map((d) => item(d, "done")), T)).toEqual([]);
    expect(planPatterns([0, -1, 1, 2].map((d) => item(d, "done")), T)).toEqual([]);
  });
  it("counts after midnight as the evening and copes without a time", () => {
    expect(stuck([item(1, "skipped", "00:30"), item(2, "skipped", "23:00"), item(3, "skipped", "17:00")])[0]).toContain("in the evening");
    expect(stuck([1, 2, 3].map((d) => item(d, "skipped", null)))[0]).toContain("without a set time");
  });
});

describe("training time", () => {
  const w = (ago: number, time: string | null, source = "apple_health", createdAt = `${T}T20:00:00.000Z`) => ({ date: plus(T, -ago), time, source, createdAt, data: {} }) as any;
  it("needs four days and a clear majority", () => {
    expect(trainingTime([w(1, "18:00"), w(2, "18:00"), w(3, "18:00"), w(3, "19:00")], T, "UTC")).toBeNull();
    expect(trainingTime([w(1, "18:00"), w(2, "18:30"), w(3, "19:00"), w(4, "07:00")], T, "UTC")).toBe("They usually train in the evening: 3 of 4 days with a known time");
    expect(trainingTime([w(1, "18:00"), w(2, "18:30"), w(3, "07:00"), w(4, "07:00")], T, "UTC")).toBeNull();
  });
  it("leaves out walks", () => expect(trainingTime([1, 2, 3, 4].map((d) => ({ ...w(d, "18:00"), data: { type: "walking" } })), T, "UTC")).toBeNull());
  it("does not take the moment of telling for the time of training", () => {
    const told = [1, 2, 3, 4].map((d) => w(d, "21:00", "chat", `${plus(T, -d)}T20:00:30.000Z`)); // 21:00 in Berlin
    expect(trainingTime(told, T, "Europe/Berlin")).toBeNull();
    expect(trainingTime(told.map((x) => ({ ...x, time: "07:30" })), T, "Europe/Berlin")).toContain("in the morning: 4 of 4");
  });
});

describe("in the agents' facts", () => {
  beforeEach(resetAi);
  const D = today();
  const past = (u: Api, o: { sensor?: number } = {}) => inside(u, (_, s) => {
    for (const d of [1, 2, 3, 4]) s.storage.sql.exec("INSERT INTO plan_items (id, date, area, title, at_time, status, sort, rev, sensor) VALUES (?, ?, 'training', 'Morning run', '07:00', 'skipped', 1, 1, ?)", `old${d}`, plus(D, -d), o.sensor ?? 0);
  });
  const HEAD = "## How plans have fitted them", STUCK = "KEEPS NOT HAPPENING: training in the morning, the last 3 times (Morning run)";

  it("reach the planner and Mirror, and are absent for a new person", async () => {
    const fresh = await signIn();
    await onboard(fresh);
    expect(ai.prompts.some((p) => p.text.includes(HEAD))).toBe(false);
    resetAi();
    const u = await signIn();
    await past(u);
    await onboard(u);
    for (const who of ["planner", "mirror"]) expect(ai.prompts.find((p) => p.who === who)!.text).toContain(STUCK);
    expect((await u.get("/v1/today")).next.items.length).toBeGreaterThan(0); // a hint never stops a plan
  });

  it("leave out everything planned from sensor data once sharing is off", async () => {
    const u = await signIn();
    await past(u, { sensor: 1 });
    await u.say("hi");
    expect(ai.prompts.at(-1)!.text).toContain(STUCK);
    await inside(u, (_, s) => { for (const d of [1, 2, 3, 4]) s.storage.sql.exec("INSERT INTO entries (id, area, kind, date, time, data, source, created_at, rev) VALUES (?, 'training', 'workout', ?, '18:00', '{\"title\":\"Row\",\"exercises\":[]}', 'apple_health', ?, 1)", `w${d}`, plus(D, -d), new Date().toISOString()); });
    await u.say("hi again");
    expect(ai.prompts.at(-1)!.text).toContain("They usually train in the evening: 4 of 4");
    await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: false });
    await u.say("and now?");
    expect(ai.prompts.at(-1)!.text).not.toContain(HEAD);
  });

  it("hear a removal and a move, but not an undone one, a small shift or one caused by a limit", async () => {
    const u = await signIn(), texts = async () => { await u.say("hi"); return ai.prompts.at(-1)!.text; };
    await onboard(u);
    // Four earlier days as they were planned, then changed through the real tool while those days could still be edited.
    const plan = (time: string) => inside(u, (_, s) => { s.storage.sql.exec("DELETE FROM plan_items"); s.storage.sql.exec("DELETE FROM receipts"); for (const d of [1, 2, 3]) s.storage.sql.exec("INSERT INTO plan_items (id, date, area, title, at_time, status, sort, rev) VALUES (?, ?, 'training', 'Run', ?, 'open', 1, 1)", `x${d}`, plus(D, -Math.min(d, 2)), time); });
    const backdate = () => inside(u, (_, s) => { for (const r of s.storage.sql.exec("SELECT id, changes FROM receipts").toArray()) { const c = JSON.parse(r.changes); for (const x of c) if (x.id === "x3" && x.before) x.before.date = plus(D, -3); s.storage.sql.exec("UPDATE receipts SET changes = ? WHERE id = ?", JSON.stringify(c), r.id); } });
    const change = async (input: object) => { ai.mirror.push(tool("change_plan", input), { text: "ok" }); const r = (await u.say("change it")).reply.receipts[0]; await backdate(); return r; };
    const ids = ["x1", "x2", "x3"], expected = "KEEPS NOT HAPPENING: training in the morning, the last 3 times (Run)";
    await plan("07:00");
    const r = await change({ remove: ids });
    expect(await texts()).toContain(expected);
    expect(r.undoable).toBe(true);
    await inside(u, (_, s) => s.storage.sql.exec("UPDATE receipts SET undone = 1"));
    expect(await texts()).not.toContain("KEEPS NOT");
    await plan("07:00");
    await change({ update: ids.map((id) => ({ id, when: "19:00" })) });
    expect(await texts()).toContain(expected);
    await plan("07:00");
    await change({ update: ids.map((id) => ({ id, when: "08:00" })) });
    expect(await texts()).not.toContain("KEEPS NOT");
    await plan("07:00");
    await change({ remove: ids, constraint: { text: "Sore knee", area: "training", until: D } });
    expect(await texts()).not.toContain("KEEPS NOT");
  });

  it("know a skip that a limit caused from one the person chose, also after the limit ended", async () => {
    const u = await signIn();
    await onboard(u);
    const flag = () => inside(u, (_, s) => s.storage.sql.exec("SELECT status, limited FROM plan_items WHERE area = 'training' AND deleted = 0 AND date = ?", plus(D, 1)).one());
    const id = (await inside(u, (_, s) => s.storage.sql.exec("SELECT id FROM plan_items WHERE area = 'training' AND deleted = 0 AND date = ?", plus(D, 1)).one())).id;
    const date = plus(D, 1), say = async (input: object) => { ai.mirror.push(tool("change_plan", { date, ...input }), { text: "ok" }); return (await u.say("about tomorrow")).reply; };
    await say({ set_status: [{ id, status: "skipped" }] });
    expect(await flag()).toEqual({ status: "skipped", limited: 0 });
    await say({ set_status: [{ id, status: "open" }] });
    const r = await say({ set_status: [{ id, status: "skipped" }], constraint: { text: "Sore knee", area: "training", until: date } });
    expect(await flag()).toEqual({ status: "skipped", limited: 1 });
    expect((await u.req("POST", `/v1/receipts/${r.receipts[0].id}/undo`)).status).toBe(200);
    expect(await flag()).toEqual({ status: "open", limited: 0 });
    await say({ constraint: { text: "Sick", area: "training", blocksArea: true, until: date } });
    expect(await flag()).toEqual({ status: "skipped", limited: 1 });
  });
});
