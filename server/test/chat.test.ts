import { evictDurableObject, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { ai, call, env, gate, inside, onboard, plus, resetAi, signIn, tiny, today, tool, until } from "./helpers.ts";

beforeEach(resetAi);

describe("sending", () => {
  it("needs consent, and taking it back closes the door again", async () => {
    const u = await signIn(undefined, { consent: false });
    const send = () => u.req("POST", "/v1/messages", { id: crypto.randomUUID(), text: "hi" });
    expect((await send()).body.error.code).toBe("consent_required");
    await u.req("PUT", "/v1/consent", { version: 2, accepted: true, healthToAi: false });
    expect((await send()).status).toBe(202);
    const me = (await u.req("PUT", "/v1/consent", { version: 2, accepted: false, healthToAi: false })).body;
    expect(me.consent).toEqual({ version: null, acceptedAt: null, healthToAi: false });
    expect((await send()).status).toBe(403);
  });

  it("answers in two messages, shows receipts and does not repeat a repeated request", async () => {
    const u = await signIn();
    ai.mirror.push(tool("log_meal", { name: "Two eggs and a coffee", kcal: 160, proteinG: 13 }), { text: "Good start \u2014 simple and filling." });
    const id = crypto.randomUUID().toUpperCase(), body = { id, text: "had two eggs and a coffee" };
    const first = await u.req("POST", "/v1/messages", body);
    expect(first.status).toBe(202);
    expect(first.body.message).toMatchObject({ id, role: "user", receipts: [], replyTo: null });
    const same = await Promise.all([1, 2, 3].map(() => u.req("POST", "/v1/messages", { ...body, id: id.toLowerCase() })));
    expect(same.every((r) => r.status === 202 && r.body.message.id === id)).toBe(true);
    const reply = await u.reply(id);
    expect(reply).toMatchObject({ role: "mirror", status: "done", activity: null, text: "Good start, simple and filling." });
    expect(reply.receipts).toMatchObject([{ area: "food", kind: "meal", title: "Two eggs and a coffee", detail: "About 160 kcal, 13 g protein (estimate)", undoable: true, undone: false }]);
    expect((await u.get("/v1/messages")).messages.length).toBe(3);
    expect((await u.get("/v1/today")).food).toMatchObject({ kcal: 160, proteinG: 13, meals: 1, kcalTarget: null });
    expect((await u.get("/v1/me")).limits.messagesLeft).toBe(59);
  });

  it("repeats a failed message without saving twice, even when the model words it differently", async () => {
    const u = await signIn();
    ai.mirror.push({ tools: [{ name: "log_meal", input: { name: "Two eggs", kcal: 140 } }, { name: "log_weight", input: { kg: 81 } }] }, { fail: "provider down" });
    const id = crypto.randomUUID();
    await u.req("POST", "/v1/messages", { id, text: "two eggs, toast later, 81 kg" });
    const failed = await u.reply(id);
    expect(failed.status).toBe("error");
    expect(failed.receipts.length).toBe(2);
    ai.mirror.push({ tools: [{ name: "log_meal", input: { name: "2 fried eggs", kcal: 180 } }, { name: "log_weight", input: { kg: 81 } }, { name: "log_mood_energy", input: { energy: 4 } }] }, { text: "Saved." });
    await u.req("POST", "/v1/messages", { id, text: "two eggs, toast later, 81 kg" });
    const ok = await u.reply(id);
    expect([ok.id, ok.status, ok.receipts.length]).toEqual([failed.id, "done", 3]);
    expect(ai.prompts.at(-1)!.text).toContain("Already saved from this message");
    expect((await u.get("/v1/today")).food).toMatchObject({ kcal: 140, meals: 1 });
    expect((await u.get("/v1/me")).limits.messagesLeft).toBe(59); // a retry costs nothing
  });

  it("marks work cut off by a restart as failed and can repeat it", async () => {
    const u = await signIn();
    ai.mirror.push(tool("log_meal", { name: "Soup", kcal: 300 }), { hang: true });
    const id = crypto.randomUUID();
    await u.req("POST", "/v1/messages", { id, text: "soup" });
    await until(async () => (await u.get("/v1/today")).food.meals === 1);
    // Evicting waits for running work, so the crash is staged in storage: the row says running, the new instance knows no run.
    await inside(u, (_, s) => { s.storage.sql.exec("UPDATE jobs SET id = 'j_dead'"); });
    await runDurableObjectAlarm(u.stub() as any);
    const m = await u.reply(id);
    expect([m.status, m.receipts.length]).toEqual(["error", 1]);
    ai.mirror.push(tool("log_meal", { name: "Soup", kcal: 300 }), { text: "Soup it is." });
    await u.req("POST", "/v1/messages", { id, text: "soup" });
    expect((await u.reply(id)).status).toBe("done");
    expect((await u.get("/v1/today")).food.meals).toBe(1);
  });

  it("keeps everything after the object is evicted from memory", async () => {
    const u = await signIn();
    await u.say("hello");
    await evictDurableObject(u.stub() as any);
    expect((await u.get("/v1/messages")).messages.length).toBe(3);
  });

  it("turns a voice note into words once, and says so when it cannot", async () => {
    const u = await signIn(), id = crypto.randomUUID(), voice = { kind: "audio", mime: "audio/m4a", data: btoa("sound"), durationSec: 3 };
    let heard = 0;
    const ai1 = (run: () => Promise<{ text: string }>) => inside(u, (p) => { p.env = { ...p.env, AI: { run } }; });
    await ai1(async () => { throw new Error("offline"); });
    await u.req("POST", "/v1/messages", { id, attachments: [voice] });
    expect(await u.reply(id)).toMatchObject({ status: "error", text: "I could not listen to that recording. Send it again, or type it for me." });
    await ai1(async () => { heard++; return { text: " I slept well " }; });
    ai.mirror.push({ fail: "down" });
    await u.req("POST", "/v1/messages", { id, attachments: [voice] });
    await u.reply(id);
    await u.req("POST", "/v1/messages", { id, attachments: [voice] });
    expect((await u.reply(id)).status).toBe("done");
    expect(heard).toBe(1);
    const mine = (await u.get("/v1/messages")).messages.find((m: any) => m.id === id);
    expect(mine).toMatchObject({ text: "", transcript: "I slept well", attachments: [{ kind: "audio", durationSec: 3 }] });
    expect(ai.prompts.at(-1)!.text).toContain("I slept well");
  });

  it("limits count, size and type", async () => {
    const u = await signIn();
    const send = (body: object) => u.req("POST", "/v1/messages", { id: crypto.randomUUID(), ...body });
    const photo = { kind: "photo", mime: "image/jpeg", data: tiny };
    expect((await send({ text: "x", attachments: Array(5).fill(photo) })).body.error.code).toBe("invalid");
    expect((await send({ attachments: [{ ...photo, data: btoa("\xff\xd8\xff" + "a".repeat(2_200_000)) }] })).status).toBe(413);
    expect((await send({ attachments: [{ ...photo, mime: "image/svg+xml" }] })).status).toBe(400);
    expect((await send({ attachments: [{ ...photo, data: btoa("<html>") }] })).status).toBe(400);
    expect((await send({})).status).toBe(400);
    expect((await send({ id: "not-a-uuid", text: "x" })).status).toBe(400);
    expect((await u.req("POST", "/v1/messages", "{oops")).status).toBe(400);
    const huge = `{"id":"x","text":"${"a".repeat(11 * 1024 * 1024)}"}`;
    expect((await u.req("POST", "/v1/messages", huge)).status).toBe(413);
    expect((await u.req("PATCH", "/v1/me", { language: "a".repeat(70_000) })).status).toBe(413);
    expect((await u.get("/v1/messages")).messages.length).toBe(1); // nothing of this was stored
    const account = { stub: () => env.ACCOUNT.getByName(u.userId) };
    await inside(account, (_, s) => s.storage.put("spend", { day: new Date().toISOString().slice(0, 10), messages: Array.from({ length: 60 }, (_, i) => `m${i}`), runs: 0 }));
    const r = await send({ text: "one more" });
    expect([r.status, r.body.error.code]).toEqual([429, "limit"]);
    expect(Date.parse(r.body.error.retryAt)).toBeGreaterThan(Date.now());
  });

  it("passes the conversation and the facts to the model, not other people's", async () => {
    const u = await signIn();
    await u.say("I like climbing");
    await u.say("what did I say?", { about: { topic: "sleep" } });
    const p = ai.prompts.at(-1)!.text;
    expect(p).toContain("User: I like climbing");
    expect(p).toContain("You: Got it.");
    expect(p).toContain("(asked while looking at sleep)");
    expect(p).toContain("Energy: too little data for a score");
  });
});

describe("changes", () => {
  it("returns in-place updates after a cursor, wakes a waiting poll, and nothing when nothing changed", async () => {
    const u = await signIn();
    const start = await u.get("/v1/changes");
    expect(start).toMatchObject({ messages: [], dataChanged: false });
    expect(await u.get(`/v1/changes?cursor=${start.cursor}`)).toEqual({ cursor: start.cursor, messages: [], dataChanged: false });
    const g = gate();
    ai.mirror.push(async () => { await g.wait(); return tool("log_weight", { kg: 80 }); }, { text: "Noted." });
    const id = crypto.randomUUID();
    await u.req("POST", "/v1/messages", { id, text: "80 kg" });
    await until(async () => g.reached);
    const a = await u.get(`/v1/changes?cursor=${start.cursor}`);
    const working = a.messages.find((m: any) => m.replyTo === id);
    expect([a.messages.length, working.status, typeof working.activity]).toEqual([2, "working", "string"]);
    const waiting = u.get(`/v1/changes?cursor=${a.cursor}&wait=10`);
    g.open = true;
    let c = await waiting;
    expect(c.messages.length).toBeGreaterThan(0);
    const seen = [...c.messages];
    let data = c.dataChanged;
    while (!seen.some((m: any) => m.replyTo === id && m.status === "done")) { c = await u.get(`/v1/changes?cursor=${c.cursor}&wait=5`); seen.push(...c.messages); data ||= c.dataChanged; }
    const done = seen.findLast((m: any) => m.replyTo === id);
    expect([done.seq === working.seq, done.rev > working.rev, done.receipts.length, data]).toEqual([true, true, 1, true]);
    // Undo changes an old message in place.
    c = await u.get("/v1/changes");
    await u.req("POST", `/v1/receipts/${done.receipts[0].id}/undo`);
    const after = await u.get(`/v1/changes?cursor=${c.cursor}`);
    expect([after.messages.length, after.messages[0].receipts[0].undone, after.dataChanged]).toEqual([1, true, true]);
    expect((await u.req("GET", "/v1/changes?cursor=nonsense")).status).toBe(400);
  });

  it("pages messages", async () => {
    const u = await signIn();
    for (const t of ["a", "b", "c"]) await u.say(t);
    const last = await u.get("/v1/messages?limit=3");
    expect([last.messages.length, last.hasOlder]).toEqual([3, true]);
    const older = await u.get(`/v1/messages?limit=100&before=${last.messages[0].seq}`);
    expect([older.messages.length, older.hasOlder]).toEqual([4, false]);
    expect(older.messages.at(-1).seq).toBeLessThan(last.messages[0].seq);
  });
});

describe("undo and corrections", () => {
  const undo = (u: any, id: string) => u.req("POST", `/v1/receipts/${id}/undo`);

  it("undoes once, answers the same the second time, and refuses after a later edit", async () => {
    const u = await signIn();
    ai.mirror.push(tool("log_meal", { name: "Eggs", kcal: 140 }), { text: "ok" });
    const a = (await u.say("eggs")).reply.receipts[0];
    const one = await undo(u, a.id), two = await undo(u, a.id);
    expect(one.body.receipt.undone).toBe(true);
    expect(two).toMatchObject({ status: 200, body: one.body });
    expect((await u.get("/v1/today")).food.meals).toBe(0);

    ai.mirror.push(tool("log_meal", { name: "Porridge", kcal: 300 }), { text: "ok" });
    const b = (await u.say("porridge")).reply.receipts[0];
    ai.mirror.push((p) => tool("correct_entry", { id: /\[(e_\w+)\].*Porridge/.exec(p)![1], changes: { kcal: 450, minutes: 5 } }), { text: "fixed" });
    const c = (await u.say("it was a big bowl")).reply.receipts[0];
    expect(c).toMatchObject({ kind: "corrected", title: "Changed: Porridge" });
    expect((await u.get("/v1/today")).food).toMatchObject({ kcal: 450, meals: 1 });
    const conflict = await undo(u, b.id);
    expect([conflict.status, conflict.body.error.code]).toEqual([409, "conflict"]);
    expect((await u.get("/v1/today")).food.kcal).toBe(450);
    expect((await undo(u, c.id)).status).toBe(200); // back to the first version, which can be undone again
    expect((await u.get("/v1/today")).food.kcal).toBe(300);
    expect((await undo(u, b.id)).status).toBe(200);
    expect((await u.get("/v1/today")).food.meals).toBe(0);
    expect((await undo(u, "r_nope")).status).toBe(404);
  });

  it("removes by words, shows the first receipt as undone, and can bring it back", async () => {
    const u = await signIn();
    ai.mirror.push(tool("log_meal", { name: "Eggs", kcal: 140 }), { text: "ok" });
    const first = await u.say("eggs");
    ai.mirror.push((p) => tool("delete_entry", { id: /\[(e_\w+)\].*Eggs/.exec(p)![1] }), { text: "Gone." });
    const second = await u.say("undo the eggs");
    expect(second.reply.receipts).toMatchObject([{ kind: "removed", title: "Removed: Eggs" }]);
    expect((await u.reply(first.id)).receipts[0].undone).toBe(true);
    expect((await u.get("/v1/today")).food.meals).toBe(0);
    await undo(u, second.reply.receipts[0].id);
    expect((await u.reply(first.id)).receipts[0].undone).toBe(false);
    expect((await u.get("/v1/today")).food.meals).toBe(1);
  });

  it("rolls a whole write back when part of it is refused", async () => {
    const u = await signIn();
    await onboard(u);
    const t = await u.get("/v1/day?date=" + plus(today(), 1));
    const keep = t.items.length;
    ai.mirror.push(tool("change_plan", { date: plus(today(), 1), remove: [t.items[0].id], add: Array.from({ length: 4 }, (_, i) => ({ area: "food", title: `Meal ${i}` })) }), { text: "ok" });
    const r = await u.say("more!");
    expect(r.reply.receipts).toEqual([]);
    expect(ai.prompts.at(-1)!.results).toContain("at most 4 items");
    expect((await u.get("/v1/day?date=" + plus(today(), 1))).items.length).toBe(keep);
  });

  it("refuses unsafe targets and dates", async () => {
    const u = await signIn();
    ai.mirror.push({ tools: [
      { name: "save_profile", input: { kcalTarget: 1100 } }, { name: "save_profile", input: { heightCm: 180 } }, { name: "set_goal", input: { targetKg: 52 } }, { name: "save_profile", input: { birthYear: new Date().getFullYear() - 15 } },
      { name: "log_meal", input: { name: "Future", date: plus(today(), 3) } }, { name: "log_meal", input: { name: "", kcal: -4 } }, { name: "delete_entry", input: { id: "e_x' OR 1=1" } },
    ] }, { text: "ok" });
    const r = await u.say("x");
    expect(r.reply.receipts.map((x: any) => x.detail)).toEqual(["Height (cm): 180"]);
  });
});

it("serves the bridge tools only with the token of a running run", async () => {
  const u = await signIn();
  const ask = (id: string, token: string, method: string, params?: object) => inside(u, (p) => p.mcp(id, token, { jsonrpc: "2.0", id: 1, method, params }));
  expect((await ask(crypto.randomUUID(), "x", "tools/list")).status).toBe(401);
  let seen: any;
  await inside(u, (p) => { p.env = { ...p.env, CLAUDE_BRIDGE_URL: "http://127.0.0.1:1", APP_ORIGIN: "http://127.0.0.1:8788" }; });
  // Stands in for the bridge process: it receives the run's address and token and calls a tool with them.
  const real = globalThis.fetch;
  globalThis.fetch = (async (_: unknown, init: RequestInit) => {
    seen = JSON.parse(init.body as string);
    const id = seen.mcpUrl.split("/").at(-1);
    seen.list = await ask(id, seen.token, "tools/list");
    seen.wrong = await ask(id, "wrong", "tools/list");
    seen.call = await ask(id, seen.token, "tools/call", { name: "log_weight", arguments: { kg: 80 } });
    return Response.json({ text: "80 it is.", isError: false });
  }) as typeof fetch;
  try {
    const r = await u.say("80 kg");
    expect(r.reply).toMatchObject({ status: "done", text: "80 it is.", receipts: [{ title: "80 kg" }] });
  } finally {
    globalThis.fetch = real;
  }
  expect(seen.wrong.status).toBe(401);
  expect(seen.list.body.result.tools.every((t: any) => t.inputSchema.type === "object")).toBe(true);
  expect((await ask(seen.mcpUrl.split("/").at(-1), seen.token, "tools/list")).status).toBe(401); // closed with the run
  expect((await call(null, "GET", "/v1/health-check")).body).toEqual({ ok: true });
});
