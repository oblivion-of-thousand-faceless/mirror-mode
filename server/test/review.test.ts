// One test or more for every finding of the security and reliability review, in its order.
import { evictDurableObject, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { b64url, newChallenge, sha256hex, sign, useAppleCodesForTests } from "../src/auth.ts";
import { langOf, say } from "../src/i18n.ts";
import { localParts } from "../src/core/time.ts";
import { ai, call, env, gate, inside, okPlan, onboard, plus, resetAi, signIn, tiny, today, tool, until } from "./helpers.ts";

beforeEach(resetAi);
const D = today();
const day = (date: string, o: object = {}) => ({ date, sleepMinutes: null, bedtime: null, wake: null, hrvSdnnMs: null, restingHr: null, steps: null, activeKcal: null, weightKg: null, ...o });
const health = (u: any, o: object) => u.req("POST", "/v1/health", { days: [], workouts: [], deletedIds: [], ...o });
const send = (u: any, body: object) => u.req("POST", "/v1/messages", { id: crypto.randomUUID(), ...body });
const undo = (u: any, r: { id: string }) => u.req("POST", `/v1/receipts/${r.id}/undo`);
const photo = { kind: "photo", mime: "image/jpeg", data: tiny };
const account = (userId: string) => ({ stub: () => env.ACCOUNT.getByName(userId) });
const idOf = (p: string, what: string) => new RegExp(`\\[(e_\\w+)\\][^\\n]*${what}`).exec(p)![1]!;
const zoneAt = (hour: number) => Array.from({ length: 24 }, (_, i) => (i === 11 ? "UTC" : `Etc/GMT${i > 11 ? "+" : ""}${i - 11}`)).find((z) => Number(localParts(z).time.slice(0, 2)) === hour)!;
async function withFetch<T>(fake: (url: string, init?: RequestInit) => Promise<Response>, work: () => Promise<T>) {
  const real = globalThis.fetch;
  globalThis.fetch = ((i: any, init?: RequestInit) => fake(String(i), init)) as typeof fetch;
  try { return await work(); } finally { globalThis.fetch = real; }
}

it("1: an Apple sign-in works once, needs our challenge, and dies with a deletion or a sign-out everywhere", async () => {
  const pair = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = { ...((await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey), kid: "live" };
  const enc = (o: object) => b64url(new TextEncoder().encode(JSON.stringify(o))), now = () => Math.floor(Date.now() / 1000);
  const body = async (o: { nonce?: string; iat?: number } = {}) => {
    const nonce = o.nonce ?? (await call(null, "GET", "/v1/auth/challenge")).body.nonce;
    const head = `${enc({ alg: "RS256", kid: "live" })}.${enc({ iss: "https://appleid.apple.com", aud: env.APPLE_AUDIENCE, sub: "person", iat: o.iat ?? now(), exp: now() + 600, nonce: await sha256hex(nonce) })}`;
    return { identityToken: `${head}.${b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(head))))}`, authorizationCode: "code", nonce, name: "Kim" };
  };
  const apple = (b: object) => call(null, "POST", "/v1/auth/apple", b);
  const revoked: string[] = [];
  useAppleCodesForTests({ exchange: async (c) => `grant for ${c}`, revoke: async (t) => { revoked.push(t); } });
  await withFetch(async () => Response.json({ keys: [jwk] }), async () => {
    const one = await body(), first = await apple(one);
    expect(first).toMatchObject({ status: 200, body: { isNew: true } });
    expect((await apple(one)).status).toBe(401);
    expect((await apple(await body({ nonce: "made-up-by-the-client" }))).status).toBe(401);
    expect((await apple(await body({ nonce: await sign(env.SESSION_SECRET, "challenge", { n: "x", exp: now() - 1 }) }))).status).toBe(401);
    const twice = await body();
    expect((await Promise.all([apple(twice), apple(twice)])).map((r) => r.status).sort()).toEqual([200, 401]);

    const early = await body({ iat: now() - 5 }), token = (await apple(await body())).body.token;
    expect((await call(token, "POST", "/v1/auth/signout", { everywhere: true })).status).toBe(204);
    expect((await apple(early)).status).toBe(401);
    const back = await apple(await body());
    expect(back.body.isNew).toBe(false);
    const unused = await body({ iat: now() - 5 });
    expect((await call(back.body.token, "DELETE", "/v1/account")).status).toBe(204);
    expect(revoked).toEqual(["grant for code"]);
    expect((await apple(one)).status).toBe(401);
    expect((await apple(unused)).status).toBe(401);
    expect((await apple(await body())).body.isNew).toBe(true);
  });
  useAppleCodesForTests(null);
  expect(Date.parse((await newChallenge(env.SESSION_SECRET)).expiresAt)).toBeGreaterThan(Date.now());
});

it("2: nothing written from sensor data reaches an agent after the switch is off", async () => {
  const tz = zoneAt(10), u = await signIn(undefined, { timezone: tz }), date = localParts(tz).date;
  await u.say("I like tea");
  await health(u, { days: [day(date, { sleepMinutes: 291 })] });
  ai.planner.push(okPlan([{ area: "training", title: "Short walk after 291 minutes", target: "T291", why: "W291", isMain: true }]), { text: "x" }, okPlan([{ area: "focus", title: "Tomorrow 291", isMain: true }]), { text: "x" });
  await onboard(u);
  ai.mirror.push({ tools: [{ name: "save_memory", input: { text: "Sleeps 291 minutes on Fridays" } }, { name: "change_plan", input: { date, headline: "H291", reason: "R291" } }] }, { text: "You slept 291 minutes." });
  await u.say("how was my night?");
  await u.say("thanks");
  const prompts = () => ai.prompts.map((p) => p.text + p.results).join("\n");
  expect(prompts()).toContain("You slept 291 minutes.");
  const ask = async () => { ai.prompts = []; ai.mirror.push({ tools: [{ name: "get_day", input: { date } }, { name: "ask_specialist", input: { area: "sleep", question: "?" } }, { name: "change_plan", input: { set_status: [{ id: (await u.get(`/v1/day?date=${date}`)).items[0].id, status: "open" }], reason: "Because you asked" } }] }, { text: "ok" }); await u.say("and now?"); return prompts(); };
  await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: false });
  const off = await ask();
  // Random ids may hold the digits by chance; anything else that holds them is a leak, shown with the words around it.
  const words = off.replace(/\b[a-z]+_[0-9a-v]{10}\b/g, "ID").replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/g, "UUID");
  expect(words.match(/.{0,60}291.{0,60}/g)).toBeNull();
  expect(off).toContain("User: I like tea");
  expect(off).toContain("training item, text withheld"); // still there to be marked done
  expect(JSON.stringify(await u.get("/v1/today"))).toContain("291"); // the person's own screen keeps everything
  await u.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: true });
  expect(await ask()).toContain("291");
});

describe("3: deletes need the user's own words", () => {
  const meals = async (names: string[]) => {
    const u = await signIn();
    for (const n of names) { ai.mirror.push(tool("log_meal", { name: n, kcal: 100 }), { text: "ok" }); await u.say(n); }
    for (let i = 0; i < 4; i++) await u.say("something else"); // no longer the latest things they said
    return u;
  };
  const del = (...names: string[]) => (p: string) => ({ tools: names.map((n) => ({ name: "delete_entry", input: { id: idOf(p, n) } })) });

  it("refuses what the message does not point at, also when a photo asks for it", async () => {
    const u = await meals(["Porridge", "Lentil soup"]);
    ai.mirror.push(del("Porridge"), { text: "Which one?" });
    expect((await u.say("what a day")).reply.receipts).toEqual([]);
    ai.mirror.push(del("Porridge", "Lentil soup"), { text: "Nice plate." });
    expect((await u.say("what is this meal?", { attachments: [photo] })).reply.receipts).toEqual([]);
    expect(JSON.stringify(ai.prompts.at(-1)!.results)).toContain("do not point at this entry");
    ai.mirror.push(del("Porridge", "Lentil soup"), { text: "ok" });
    expect((await u.say("", { attachments: [photo] })).reply.receipts).toEqual([]);
    expect((await u.get("/v1/today")).food.meals).toBe(2);
  });

  it("accepts a name, another ending, a kind of meal in either language, and an answer to Mirror's question", async () => {
    const u = await meals(["Fried egg", "Porridge", "Lentil soup", "Rice"]);
    const gone = async (said: string, what: string) => { ai.mirror.push(del(what), { text: "Do you mean the rice?" }); return (await u.say(said)).reply.receipts.length; };
    expect(await gone("the eggs were not mine", "Fried egg")).toBe(1);
    expect(await gone("drop my breakfast", "Porridge")).toBe(1);
    expect(await gone("\u043f\u0440\u0438\u0431\u0435\u0440\u0438 \u043e\u0431\u0456\u0434", "Lentil soup")).toBe(1); // "remove the lunch"
    expect(await gone("yes", "Rice")).toBe(1);
    expect((await u.get("/v1/today")).food.meals).toBe(0);
  });

  it("stops after three, and undo brings every one back", async () => {
    const names = ["Apple one", "Apple two", "Apple three", "Apple four"], u = await meals(names);
    ai.mirror.push(del(...names), { text: "Three are gone." });
    const r = (await u.say("delete the apples")).reply.receipts;
    expect(r.length).toBe(3);
    expect((await u.get("/v1/today")).food).toMatchObject({ meals: 1, kcal: 100 });
    for (const x of r) expect((await undo(u, x)).status).toBe(200);
    expect((await u.get("/v1/today")).food).toMatchObject({ meals: 4, kcal: 400 });
  });

  it("gives planner and specialists no way to change the journal", async () => {
    const { plannerTools, readTools } = await import("../src/agents/tools.ts");
    const j = { store: { meta: () => 0 } } as any;
    expect(readTools(j).map((t) => t.name)).toEqual(["get_day", "get_stats", "find_entries"]);
    expect(plannerTools(j, D, () => true, () => "", false).tools.map((t) => t.name)).toEqual(["get_day", "get_stats", "find_entries", "publish_plan"]);
  });
});

/** A bucket whose puts can be held back or fail, over the real one. */
async function slowBucket(u: any, put: (n: number, go: () => Promise<unknown>) => Promise<unknown>) {
  let n = 0;
  const media = { put: (k: string, v: any, o: any) => put(n++, () => env.MEDIA.put(k, v, o)), get: (k: string) => env.MEDIA.get(k), head: (k: string) => env.MEDIA.head(k), list: (o: any) => env.MEDIA.list(o), delete: (k: any) => env.MEDIA.delete(k) };
  await inside(u, (p) => { p.env = { ...p.env, MEDIA: media }; });
}

it("4: a deletion waits for uploads, also when one of them failed, and sweeps late files without touching a new account", async () => {
  const u = await signIn("uploader"), g = gate();
  await slowBucket(u, async (n, go) => { if (n === 0) throw new Error("r2"); await g.wait(); return go(); });
  const sending = send(u, { text: "two photos", attachments: [photo, photo] });
  await until(async () => g.reached);
  const removing = u.req("DELETE", "/v1/account");
  await new Promise((r) => setTimeout(r, 50));
  g.open = true;
  expect((await removing).status).toBe(204);
  expect((await sending).status).toBe(401);
  expect((await env.MEDIA.list({ prefix: "u/dev_uploader/" })).objects.length).toBe(0);

  const again = await signIn("uploader");
  await again.say("new photo", { attachments: [photo] });
  const key = (await env.MEDIA.list({ prefix: "u/dev_uploader/" })).objects[0]!.key;
  const [old] = await inside(account("dev_uploader"), async (_, s) => [...(await s.storage.list({ prefix: "sweep:" })).values()]) as string[];
  await env.MEDIA.put(`${old}2026-01-01/late.jpg`, "late");
  await runDurableObjectAlarm(env.ACCOUNT.getByName("dev_uploader") as any);
  expect((await env.MEDIA.list({ prefix: "u/dev_uploader/" })).objects.map((o) => o.key)).toEqual([key]);
});

it("5: a deletion that was cut off is finished by the next sign-in", async () => {
  const u = await signIn("halfway");
  await u.say("hello");
  await inside(account(u.userId), async (_, s) => { await s.storage.put("state", { ...(await s.storage.get("state")), status: "deleting" }); await s.storage.deleteAlarm(); });
  expect((await call(null, "POST", "/v1/auth/dev", { name: "halfway" })).status).toBe(409);
  expect(await runDurableObjectAlarm(env.ACCOUNT.getByName(u.userId) as any)).toBe(true);
  const again = await signIn("halfway");
  expect([again.isNew, (await again.get("/v1/messages")).messages.length]).toEqual([true, 1]);
});

it("6: an upload nobody finishes is watched, fails and can be repeated", async () => {
  const u = await signIn(), g = gate(), id = crypto.randomUUID(), body = { id, text: "photo", attachments: [photo] };
  await slowBucket(u, async (_, go) => { await g.wait(); return go(); });
  const stuck = u.req("POST", "/v1/messages", body);
  await until(async () => g.reached);
  expect(await inside(u, (_, s) => s.storage.getAlarm())).toBeGreaterThan(Date.now());
  expect((await u.req("POST", "/v1/messages", body)).status).toBe(202); // a twin does not start anything
  await inside(u, (_, s) => { s.storage.sql.exec("UPDATE jobs SET started_at = ?", Date.now() - 10 * 60_000); });
  await runDurableObjectAlarm(u.stub() as any);
  expect((await u.reply(id)).status).toBe("error");
  g.open = true;
  expect((await stuck).status).toBe(503);
  expect((await u.req("POST", "/v1/messages", body)).status).toBe(202);
  expect((await u.reply(id)).status).toBe("done");
});

describe("7: what one message says is saved once, and all of it", () => {
  it("keeps two workouts of a day and the same snack twice", async () => {
    const u = await signIn(), snack = { name: "Protein bar", kcal: 200 };
    ai.mirror.push({ tools: [{ name: "log_workout", input: { title: "Morning run", nth: 1 } }, { name: "log_workout", input: { title: "Evening climb", nth: 2 } }, { name: "log_meal", input: { ...snack, nth: 1 } }, { name: "log_meal", input: { ...snack, nth: 2 } }, { name: "log_meal", input: { ...snack, nth: 2 } }] }, { text: "ok" });
    expect((await u.say("ran, climbed, two bars")).reply.receipts.length).toBe(4);
    ai.mirror.push({ tools: [{ name: "log_meal", input: { name: "Tea" } }, { name: "log_meal", input: { name: "Cake" } }] }, { text: "ok" });
    const r = await u.say("tea and cake"); // the model forgot to number them: it is told, nothing is lost silently
    expect([r.reply.receipts.length, JSON.stringify(ai.prompts.at(-1)!.results).includes("call again with its own nth")]).toEqual([1, true]);
  });

  it("does not double on a repeat, whatever the words and numbers, and saves what was missing", async () => {
    const u = await signIn(), id = crypto.randomUUID(), text = "omelette, a run, then a swim", post = () => u.req("POST", "/v1/messages", { id, text });
    ai.mirror.push({ tools: [{ name: "log_meal", input: { name: "Omelette", kcal: 300 } }, { name: "log_workout", input: { title: "Run", nth: 1 } }, { name: "save_memory", input: { text: "Swims on Mondays" } }] }, { fail: "down" });
    await post();
    await u.reply(id);
    ai.mirror.push({ tools: [{ name: "log_meal", input: { name: "Eggs and cheese", kcal: 350 } }, { name: "log_workout", input: { title: "Easy run", nth: 2 } }, { name: "log_workout", input: { title: "Swim", nth: 2 } }, { name: "save_memory", input: { text: "Monday is for swimming" } }] }, { text: "ok" });
    await post();
    const r = await u.reply(id);
    expect(r.receipts.map((x: any) => x.title)).toEqual(["Omelette", "Run", say("en", "remember"), "Swim"]);
    expect((await u.get("/v1/today")).food).toMatchObject({ kcal: 300, meals: 1 });
  });

  it("changes the plan once when the message is repeated", async () => {
    const u = await signIn(undefined, { timezone: zoneAt(10) }), id = crypto.randomUUID();
    await onboard(u);
    const walk = (title: string) => tool("change_plan", { add: [{ area: "habits", title }] });
    ai.mirror.push(walk("Flat walk"), { fail: "down" });
    await u.req("POST", "/v1/messages", { id, text: "add a walk" });
    await u.reply(id);
    ai.mirror.push(walk("Short walk"), { text: "ok" });
    await u.req("POST", "/v1/messages", { id, text: "add a walk" });
    await u.reply(id);
    expect((await u.get("/v1/today")).items.map((i: any) => i.title).filter((t: string) => t.includes("walk"))).toEqual(["Flat walk"]);
  });
});

it("8: a block cannot be reopened, relabelled or undone around", async () => {
  const tz = zoneAt(10), u = await signIn(undefined, { timezone: tz }), date = localParts(tz).date;
  await onboard(u);
  const item = async (area: string) => (await u.get("/v1/today")).items.find((i: any) => i.area === area);
  ai.mirror.push(tool("change_plan", { set_status: [{ id: (await item("training")).id, status: "skipped" }] }), { text: "ok" });
  const skipped = (await u.say("skip climbing")).reply.receipts[0];
  ai.mirror.push(tool("change_plan", { constraint: { text: "Rest only", area: "training", blocksArea: true, until: plus(date, 1) } }), { text: "ok" });
  await u.say("doctor says rest");
  const training = await item("training"), focus = await item("focus");
  ai.mirror.push({ tools: [{ name: "change_plan", input: { set_status: [{ id: training.id, status: "open" }] } }, { name: "change_plan", input: { update: [{ id: focus.id, area: "training", title: "Squats" }] } }] }, { text: "ok" });
  expect((await u.say("hm")).reply.receipts).toEqual([]);
  expect([(await item("training")).status, (await item("focus")).title]).toEqual(["skipped", "Finish the draft"]);
  await undo(u, skipped); // allowed, but the item stays out while the block holds
  expect((await item("training")).status).toBe("skipped");
});

it("9: a habit with later entries is not undone from under them", async () => {
  const u = await signIn();
  ai.mirror.push(tool("log_habit", { habit: "Read" }), { text: "ok" });
  const made = (await u.say("I want to read")).reply.receipts[0];
  ai.mirror.push(tool("log_habit", { habit: "Read", done: true }), { text: "ok" });
  const done = (await u.say("did it")).reply.receipts[0];
  expect((await undo(u, made)).status).toBe(409);
  expect((await u.get("/v1/today")).habits).toMatchObject([{ title: "Read", doneToday: true }]);
  expect([(await undo(u, done)).status, (await undo(u, made)).status]).toEqual([200, 200]);
  expect((await u.get("/v1/today")).habits).toEqual([]);
});

it("10: last night arriving while the planner works is still used, before or after it published", async () => {
  for (const published of [false, true]) {
    resetAi();
    const tz = zoneAt(10), u = await signIn(undefined, { timezone: tz }), date = localParts(tz).date, g = gate();
    ai.mirror.push(tool("finish_onboarding", {}), { text: "ok" });
    if (published) ai.planner.push(okPlan(), async () => { await g.wait(); return { text: "done" }; });
    else ai.planner.push(async () => { await g.wait(); return okPlan(); }, okPlan());
    await u.say("start");
    await until(async () => g.reached);
    await health(u, { days: [day(date, { sleepMinutes: 291 })] });
    g.open = true;
    await u.planned();
    const seen = ai.prompts.filter((p) => p.who === "planner" && `${p.text}${p.results}`.includes("4 h 51 min") && p.text.includes(`${date}, from now`));
    expect([published, seen.length > 0]).toEqual([published, true]);
    expect((await u.get("/v1/today")).planState).toBe("ready");
    expect(await inside(u, (_, s) => s.storage.sql.exec("SELECT value FROM meta WHERE key = 'replan'").one().value)).toBe("null");
  }
});

it("11: health data and prompts stay bounded", async () => {
  const u = await signIn(), w = (n: number, date = D) => ({ id: `w${n}`, date, start: `${date}T12:00:00.000Z`, type: "walk", minutes: 5, kcal: null });
  const r = await health(u, { days: [day(D, { steps: 10 }), day(plus(D, -900), { steps: 1 }), day(plus(D, 30), { steps: 1 })], workouts: [...Array.from({ length: 45 }, (_, i) => w(i)), w(99, plus(D, -900))] });
  expect(r.body).toEqual({ accepted: 31 });
  await health(u, { workouts: [{ ...w(3), minutes: 9 }] }); // a known one can still be updated
  expect((await u.get("/v1/today")).movement.workoutMinutes).toBe(29 * 5 + 9);
  await inside(u, (_, s) => { for (let i = 0; i < 300; i++) s.storage.sql.exec("INSERT INTO entries VALUES (?, 'mind', 'note', ?, '10:00', ?, 'chat', NULL, NULL, NULL, 'x', 1, 0)", `e_x${i}`, D, JSON.stringify({ text: "y".repeat(900) })); });
  await u.say("hi");
  expect(ai.prompts.at(-1)!.text).toContain("the latest 40 of 330");
  expect(ai.prompts.at(-1)!.text.length).toBeLessThan(27_000);
  await inside(u, (_, s) => { s.storage.sql.exec("UPDATE usage SET n = 500 WHERE what = 'health'"); });
  expect((await health(u, {})).status).toBe(429);
});

it("12: deleting the account does not refill the day, and all model runs share a budget", async () => {
  const u = await signIn("spender");
  await u.say("one");
  await u.say("two");
  await u.req("DELETE", "/v1/account");
  const again = await signIn("spender");
  expect((await again.get("/v1/me")).limits.messagesLeft).toBe(58);
  await inside(account("dev_spender"), async (_, s) => s.storage.put("spend", { ...(await s.storage.get("spend")), runs: 150 }));
  ai.prompts = [];
  expect((await again.say("three")).reply).toMatchObject({ status: "error", text: say("en", "limit") });
  expect(ai.prompts.length).toBe(0);
});

it("13: a session around midnight is one session", async () => {
  const u = await signIn(), y = plus(D, -1);
  ai.mirror.push(tool("log_workout", { title: "Late lift", date: y, time: "23:50" }), { text: "ok" });
  await u.say("lifted late last night");
  await health(u, { workouts: [{ id: "n", date: y, start: `${D}T00:10:00.000Z`, type: "strength", minutes: 40, kcal: null }] });
  expect((await u.get(`/v1/day?date=${y}`)).entries).toMatchObject([{ title: "Late lift", detail: "40 min" }]);
});

it("14: WHOOP stays disconnected when an answer arrives after the disconnect", async () => {
  const u = await signIn(), on = { ...env, FEATURE_WHOOP: "1" }, g = gate(), calls: string[] = [];
  await inside(u, (p) => { p.env = { ...p.env, FEATURE_WHOOP: "1", WHOOP_CLIENT_ID: "id", WHOOP_CLIENT_SECRET: "s" }; });
  await withFetch(async (url, init) => {
    calls.push(`${init?.method} ${new URL(url).pathname}`);
    if (url.includes("/token")) { await g.wait(); return Response.json({ access_token: "a", refresh_token: "r" }); }
    return Response.json({});
  }, async () => {
    const start = async () => new URL((await call(u.token, "POST", "/v1/connections/whoop/start", {}, { env: on })).body.url).searchParams.get("state")!;
    const back = (state: string) => call(null, "GET", `/v1/connections/whoop/callback?state=${state}&code=c`, undefined, { env: on });
    const pending = back(await start());
    await until(async () => g.reached);
    const unused = await start();
    expect((await call(u.token, "DELETE", "/v1/connections/whoop", undefined, { env: on })).status).toBe(204);
    g.open = true;
    expect((await pending).headers.get("location")).toBe("mirrormode://whoop?ok=0");
    expect((await back(unused)).headers.get("location")).toBe("mirrormode://whoop?ok=0");
    expect((await call(u.token, "GET", "/v1/connections", undefined, { env: on })).body.connections[0].connected).toBe(false);
    expect(calls.at(-1)).toBe("DELETE /developer/v2/user/access"); // the grant that came too late is ended
  });
});

it("15: a repeat without the lost files is refused instead of answered as if there were none", async () => {
  const u = await signIn(), id = crypto.randomUUID(), body = { id, text: "what is this?", attachments: [photo] };
  let broken = true;
  await slowBucket(u, async (_, go) => { if (broken) throw new Error("r2"); return go(); });
  expect((await u.req("POST", "/v1/messages", body)).status).toBe(503);
  broken = false;
  expect((await u.req("POST", "/v1/messages", { id, text: "what is this?" })).body.error.code).toBe("invalid");
  expect((await u.req("POST", "/v1/messages", { ...body, attachments: [photo, photo] })).status).toBe(400);
  expect((await u.req("POST", "/v1/messages", body)).status).toBe(202);
  expect((await u.reply(id)).status).toBe("done");
  expect(ai.prompts.at(-1)!.text).toContain("[file]");
  // A file that vanished after it was accepted is an error too.
  ai.mirror.push({ fail: "down" });
  const other = crypto.randomUUID();
  await u.req("POST", "/v1/messages", { ...body, id: other });
  await u.reply(other);
  for (const o of (await env.MEDIA.list({ prefix: `u/${u.userId}/` })).objects) await env.MEDIA.delete(o.key);
  expect((await u.req("POST", "/v1/messages", { id: other, text: "x" })).status).toBe(400);
});

describe("languages and voice", () => {
  it("greets and confirms in Ukrainian or English", async () => {
    const u = await signIn();
    expect((await u.get("/v1/messages")).messages[0].text).toBe(say("en", "greeting"));
    await u.req("PATCH", "/v1/me", { language: "uk-UA" });
    expect((await u.get("/v1/messages")).messages[0].text).toBe(say("uk", "greeting"));
    ai.mirror.push({ tools: [{ name: "log_meal", input: { name: "Borsch", kcal: 300 } }, { name: "log_workout", input: { title: "X", exercises: [{ name: "Row", muscle: "lats", sets: [{ reps: 5 }, { reps: 5 }] }] } }] }, { text: "ok" });
    const r = (await u.say("borsch")).reply.receipts;
    expect(r.map((x: any) => x.detail)).toEqual([say("uk", "estimate", say("uk", "kcal", 300)), "2 \u043f\u0456\u0434\u0445\u043e\u0434\u0438"]); // "2 sets"
    await u.req("PATCH", "/v1/me", { language: "en" });
    expect((await u.get("/v1/messages")).messages[0].text).toBe(say("uk", "greeting")); // history is not rewritten
    expect([langOf("uk"), langOf("uk_UA"), langOf("ukx"), langOf(null), langOf("de")]).toEqual(["uk", "uk", "en", "en", "en"]);
  });

  it("uses the local speech service in development and keeps the note after an eviction", async () => {
    const u = await signIn(), voice = { kind: "audio", mime: "audio/m4a", data: btoa("sound"), durationSec: 2 }, seen: string[] = [];
    await inside(u, (p) => { p.env = { ...p.env, CLAUDE_BRIDGE_URL: "http://127.0.0.1:1", BRIDGE_TOKEN: "t", APP_ORIGIN: undefined }; });
    await withFetch(async (url, init) => { seen.push(`${new URL(url).pathname} ${(init!.headers as any)["content-type"]} ${(init!.headers as any).authorization}`); return Response.json({ text: "hello there " }); }, () => u.say("", { attachments: [voice] }));
    expect(seen).toEqual(["/transcribe audio/m4a Bearer t"]);
    await evictDurableObject(u.stub() as any);
    expect((await u.get("/v1/messages")).messages[1].transcript).toBe("hello there");
  });
});
