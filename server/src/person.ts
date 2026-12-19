// One Durable Object per person: their journal, chat, plans and the agents' work. Only the Worker talks to it, after it has
// checked the session. Model runs are detached from requests and alarms: a job row says what is being done, the alarm only
// wakes the object, and a job left over from a dead instance is marked as failed so it can be repeated.
import { DurableObject } from "cloudflare:workers";
import { About, aboutIsValid, aboutText } from "./agents/about.ts";
import { factsText } from "./agents/facts.ts";
import { providerTitle } from "./agents/models.ts";
import { MIRROR, ONBOARDING, PLANNER, SPECIALIST, TRAINING_MOVES } from "./agents/prompts.ts";
import { ALL_KNOWLEDGE, specialist } from "./agents/registry.ts";
import { answerMcp, runAgent, type AgentTool, type BridgeOpener, type Image } from "./agents/run.ts";
import { mirrorTools, plannerTools, readTools } from "./agents/tools.ts";
import { course } from "./core/course.ts";
import { known } from "./core/known.ts";
import { bodyScreen, causesToday, entriesOn, todayNumbers, trends } from "./core/screens.ts";
import { loadSnapshot, median, readProfile, type Profile, type Settings } from "./core/snapshot.ts";
import { addDays, dayKey, daysBetween, isDate, journalInstant, localParts, weekdayOf, zonedToUtc } from "./core/time.ts";
import type { Attachment, Message, Source, Today } from "./core/types.ts";
import { importDemo } from "./dev.ts";
import { whoopOn, type Env } from "./env.ts";
import { isGreeting, langOf, say } from "./i18n.ts";
import { within, withDeadline } from "./limits.ts";
import { speechProvider, transcribe } from "./speech.ts";
import { clearFiles } from "./account.ts";
import { Accepted, ApiError, toReply, type Reply } from "./http.ts";
import { ConsentIn, decodeAttachment, HealthIn, LIMITS, MePatch, MessageIn, parse } from "./input.ts";
import { tidy } from "./core/wording.ts";
import { Journal, newId, toReceipt, type RunCtx } from "./journal.ts";
import { Store, type Row } from "./store.ts";
import { WhoopRevoked, whoopDisconnect, whoopExchange, whoopGeneration, whoopLoginUrl, whoopSync } from "./whoop.ts";

const UPLOAD_TIMEOUT = 60_000, LATE = 30_000; // a job this far over its limit lost its owner
const HEALTH_POSTS = 500, HEALTH_DAYS_BACK = 400, WORKOUTS_A_DAY = 30;
const CHAT_TIMEOUT = 4 * 60_000, PLAN_TIMEOUT = 4 * 60_000, SPECIALIST_TIMEOUT = 90_000;
const WATCH = 20_000; // how often the alarm looks after running work; this also keeps the object awake
const PLAN_TRIES = 3, PLANS_A_DAY = 8, MESSAGE_TRIES = 5, PAUSE_AFTER_DAYS = 7;

type Job = { id: string; kind: "message" | "plan"; ref: string; state: "uploading" | "queued" | "running"; run_at: number; started_at: number | null };
type Consent = { version: number; acceptedAt: string; healthToAi: boolean };
export type PersonRequest = { epoch: string; method: string; path: string; query: Record<string, string>; body: unknown; origin: string };

/** Looked up when the run starts, under the consent of that moment. Free text from before topics existed is not passed on. */
function readAbout(j: Journal, stored: string | null) {
  if (!stored?.startsWith("{")) return null;
  const a = About.safeParse(JSON.parse(stored));
  return a.success ? { text: aboutText(j, a.data), ref: a.data.topic === "known" ? a.data.ref : null } : null;
}

/** A failure the user can do something about; the text is shown in the chat. */
class ShownError extends Error {}

export class Person extends DurableObject<Env> {
  #store: Store;
  #journal: Journal;
  #live = false; // false until the account is opened, and again after it was wiped
  #runs = new Map<string, AbortController>();
  #bridge = new Map<string, { token: string; tools: AgentTool[]; onActivity?: (line: string) => void }>();
  #waiters = new Set<() => void>();
  #uploads = new Set<Promise<unknown>>();
  #whoopBusy: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#store = new Store(ctx.storage);
    this.#journal = new Journal(this.#store, () => this.#settings.timezone, (days) => loadSnapshot(this.#store, this.#settings.timezone, { days, sources: this.#sources(true) }), (id) => this.#touchMessage(id), () => this.#touchData(), () => langOf(this.#settings.language), () => !this.#consent?.healthToAi);
    this.#journal.onForget = () => this.#restartPlanner();
    void ctx.blockConcurrencyWhile(async () => {
      if (!ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'schema_version'").toArray().length) return;
      this.#store.migrate();
      this.#live = true;
      this.#recover();
    });
  }

  // ---------------------------------------------------------------- lifecycle

  /** Called by the sign-in routes only. */
  async open(userId: string, epoch: string, name: string | null, prefix: string) {
    this.#store.migrate();
    this.#live = true;
    const s = this.#store;
    s.setMeta("epoch", epoch);
    s.setMeta("mediaPrefix", prefix);
    if (s.meta("userId")) return;
    s.tx(() => {
      s.setMeta("userId", userId);
      s.setMeta("createdAt", new Date().toISOString());
      s.setDoc("settings", { timezone: "UTC" } satisfies Settings);
      if (name?.trim()) s.setDoc("profile", { name: name.trim().slice(0, 40) } satisfies Profile);
      this.#insertMessage({ id: crypto.randomUUID(), role: "mirror", text: say("en", "greeting"), status: "done" });
    });
  }

  async wipe(prefix: string) {
    this.#live = false;
    for (const run of this.#runs.values()) run.abort(new Error("deleted"));
    this.#runs.clear();
    this.#bridge.clear();
    this.#notify();
    await this.ctx.storage.deleteAlarm();
    const exists = this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'secrets'").toArray().length > 0;
    if (exists && whoopOn(this.env)) await whoopDisconnect(this.env, this.#store);
    // Files still on their way would land after the clean-up, so it waits for them, but not forever.
    await within<unknown>(Promise.allSettled([...this.#uploads]), UPLOAD_TIMEOUT, null);
    await clearFiles(this.env, prefix);
    await this.ctx.storage.deleteAll();
  }

  override async alarm() {
    if (!this.#live) return;
    this.#recover();
    this.#tick();
  }

  /** Work that no living run owns was cut off by a restart. Nothing it saved is lost; the message can be sent again. */
  #recover() {
    for (const j of this.#store.all<Job>("SELECT * FROM jobs WHERE state IN ('running', 'uploading')")) {
      const limit = j.state === "uploading" ? UPLOAD_TIMEOUT : j.kind === "message" ? CHAT_TIMEOUT : PLAN_TIMEOUT, run = this.#runs.get(j.id);
      if (run && Date.now() - (j.started_at ?? 0) < limit + LATE) continue;
      run?.abort(new Error("overdue"));
      this.#runs.delete(j.id);
      if (j.kind === "message") this.#failMessage(j.ref);
      this.#store.run("DELETE FROM jobs WHERE id = ?", j.id);
      if (j.kind === "plan") this.#enqueuePlan(j.ref, 60_000);
    }
    void this.#arm();
  }

  /** Starts whatever is due. Never waits for a model. */
  #tick() {
    const today = this.#journal.today;
    // Sensor data that came in while a plan was being made gets its replan as soon as that run is over.
    if (this.#store.meta("replan") === today && this.#mayReplan(today)) this.#enqueuePlan(today);
    this.#refitPlans();
    if (this.#onboarded && this.#consent && this.#active) this.#morning();
    this.#pump();
    if (whoopOn(this.env) && this.#store.secret("whoop.refresh") && Date.now() - Date.parse(this.#store.meta<string>("whoop.lastSync") ?? "2000-01-01") > 3_600_000) this.ctx.waitUntil(this.#whoopJob());
    void this.#arm();
  }

  async #arm() {
    if (!this.#live) return;
    const now = Date.now(), times: number[] = [];
    if (this.#runs.size) times.push(now + WATCH);
    if (this.#store.get("SELECT id FROM jobs WHERE state = 'uploading'")) times.push(now + WATCH);
    const next = this.#store.get<{ t: number | null }>("SELECT MIN(run_at) AS t FROM jobs WHERE state = 'queued'")?.t;
    if (next != null) times.push(Math.max(now + 1000, next));
    if (this.#onboarded && this.#consent && this.#active && this.#store.meta("autoPlan") !== false) {
      const today = this.#journal.today, tz = this.#settings.timezone, wake = this.#wakeTime();
      const at = [today, addDays(today, 1)].map((d) => journalInstant(d, wake, tz).getTime()).find((t, i) => t > now && (i === 1 || this.#store.meta("morning") !== today));
      if (at) times.push(at);
    }
    if (whoopOn(this.env) && this.#store.secret("whoop.refresh")) times.push(now + 3_600_000);
    if (times.length) await this.ctx.storage.setAlarm(Math.min(...times));
  }

  // ---------------------------------------------------------------- state helpers

  get #settings(): Settings { return this.#store.doc<Settings>("settings") ?? { timezone: "UTC" }; }
  get #consent(): Consent | null { return this.#store.meta<Consent>("consent"); }
  get #onboarded() { return this.#store.meta("onboardedAt") !== null; }
  get #active() { return daysBetween(this.#store.meta<string>("activeOn") ?? "2000-01-01", this.#journal.today) <= PAUSE_AFTER_DAYS; }
  #wakeTime() {
    const said = readProfile(this.#store).wakeTime;
    if (said) return said;
    const seen = this.#store.all("SELECT wake FROM health_days WHERE wake IS NOT NULL AND source <> 'whoop' ORDER BY date DESC LIMIT 14").map((r) => Number(r.wake.slice(0, 2)) * 60 + Number(r.wake.slice(3)));
    const m = seen.length >= 5 ? Math.round(median(seen)!) : 450;
    return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  }

  /** What may be read. Agents see sensor data only while the user allows it; WHOOP rows exist only behind the flag. */
  #sources(forAi: boolean): Source[] {
    const sensors: Source[] = whoopOn(this.env) ? ["whoop", "apple_health"] : ["apple_health"];
    return forAi && !this.#consent?.healthToAi ? ["chat"] : ["chat", ...sensors];
  }
  #view(days: number) { return loadSnapshot(this.#store, this.#settings.timezone, { days, sources: this.#sources(false) }); }

  #notify() { for (const w of [...this.#waiters]) w(); }
  #touchData() { this.#store.bump("data"); this.#notify(); }
  #touchMessage(id: string, patch: Row = {}) {
    const cols = Object.keys(patch);
    this.#store.run(`UPDATE messages SET rev = ?${cols.map((c) => `, ${c} = ?`).join("")} WHERE id = ?`, this.#store.bump("rev"), ...cols.map((c) => patch[c]), id);
    this.#notify();
  }
  #insertMessage(m: { id: string; role: "user" | "mirror"; text: string; status: Message["status"]; attachments?: Attachment[]; activity?: string; replyTo?: string; about?: string | null }) {
    this.#store.run("INSERT INTO messages (rev, id, role, text, attachments, status, activity, reply_to, about, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      this.#store.bump("rev"), m.id, m.role, m.text, JSON.stringify(m.attachments ?? []), m.status, m.activity ?? null, m.replyTo ?? null, m.about ?? null, new Date().toISOString());
    this.#notify();
  }
  #toMessage(r: Row): Message {
    return {
      seq: r.seq, rev: r.rev, id: r.id, role: r.role, text: r.text, transcript: r.transcript, attachments: JSON.parse(r.attachments), status: r.status, activity: r.activity,
      receipts: r.role === "mirror" ? this.#store.all("SELECT * FROM receipts WHERE message_id = ? AND deleted = 0 ORDER BY sort", r.id).map(toReceipt) : [],
      replyTo: r.reply_to, createdAt: r.created_at,
    };
  }
  #message(id: string) { return this.#store.get("SELECT * FROM messages WHERE id = ? COLLATE NOCASE", id); }

  // ---------------------------------------------------------------- requests

  async handle(req: PersonRequest): Promise<Reply> {
    return toReply(async () => {
      // The Worker checked the session a moment ago; this closes the gap to a deletion that happened in between.
      if (!this.#live || this.#store.meta("epoch") !== req.epoch) throw new ApiError("unauthorized", "Please sign in again.");
      return this.#route(req);
    });
  }

  #route(r: PersonRequest): unknown | Promise<unknown> {
    const route = `${r.method} ${r.path}`;
    switch (route) {
      case "GET /v1/me": return this.#me();
      case "PATCH /v1/me": return this.#patchMe(r.body);
      case "PUT /v1/consent": return this.#putConsent(r.body);
      case "GET /v1/messages": return this.#messages(r.query);
      case "POST /v1/messages": return this.#send(r.body);
      case "GET /v1/changes": return this.#changes(r.query);
      case "GET /v1/today": return this.#today();
      case "GET /v1/calendar": return this.#calendar(r.query);
      case "GET /v1/day": {
        const date = this.#dateParam(r.query.date, "date");
        return { date, headline: this.#journal.plan(date)?.headline ?? null, items: this.#journal.items(date), entries: entriesOn(this.#view(Math.max(1, daysBetween(date, this.#journal.today))), date, this.#journal.lang()) };
      }
      case "GET /v1/body": return bodyScreen(this.#view(120));
      case "GET /v1/known": return known(this.#journal);
      case "GET /v1/trends": {
        const days = Math.round(Number(r.query.days ?? 30));
        if (!(days >= 7 && days <= 365)) throw new ApiError("invalid", "days must be between 7 and 365.");
        return { series: trends(this.#view(days + 31), addDays(this.#journal.today, 1 - days)) };
      }
      case "POST /v1/health": return this.#health(r.body);
      case "GET /v1/export": return this.#export();
      case "POST /dev/import": {
        importDemo(this.#store, r.body);
        this.#touchData();
        return { ok: true };
      }
    }
    const undo = /^POST \/v1\/receipts\/([\w-]+)\/undo$/.exec(route);
    if (undo) {
      const before = this.#store.get("SELECT undone FROM receipts WHERE id = ?", undo[1]!), res = this.#journal.undo(undo[1]!);
      if (res === "missing") throw new ApiError("not_found", "There is no such receipt.");
      if (res === "fixed") throw new ApiError("conflict", "This cannot be undone.");
      if (res === "conflict") throw new ApiError("conflict", "This was changed later, so it cannot be undone. Tell Mirror what is right.");
      if (!before?.undone && this.#changesLimits(this.#store.get("SELECT changes FROM receipts WHERE id = ?", undo[1]!)!.changes)) {
        this.#replanTomorrow();
        const today = this.#journal.today;
        if (this.#journal.keptPlans.includes(today) && this.#mayReplan(today)) this.#enqueuePlan(today);
      }
      if (!before?.undone && this.#store.get("SELECT tool FROM receipts WHERE id = ?", undo[1]!)!.tool === "forget") { this.#restartPlanner(); this.#replanTomorrow(); }
      this.#tick();
      return { receipt: res };
    }
    if (r.path.startsWith("/v1/connections") && whoopOn(this.env)) return this.#connections(r, route);
    throw new ApiError("not_found", "There is nothing here.");
  }

  #dateParam(v: string | undefined, name: string) {
    if (!v || !isDate(v)) throw new ApiError("invalid", `${name} must be YYYY-MM-DD.`);
    return v;
  }

  get #usageDay() { return new Date().toISOString().slice(0, 10); }
  #used(day: string, what: string) { return (this.#store.get("SELECT n FROM usage WHERE day = ? AND what = ?", day, what)?.n as number | undefined) ?? 0; }
  #use(day: string, what: string) { this.#store.run("INSERT INTO usage (day, what, n) VALUES (?, ?, 1) ON CONFLICT (day, what) DO UPDATE SET n = n + 1", day, what); }
  get #resetsAt() { return new Date(`${addDays(this.#usageDay, 1)}T00:00:00.000Z`).toISOString(); }

  get #account() { return this.env.ACCOUNT.getByName(this.#store.meta<string>("userId")!); }
  #say(key: Parameters<typeof say>[1]) { return say(this.#journal.lang(), key); }

  async #me() {
    const st = this.#settings, c = this.#consent, messagesLeft = await this.#account.messagesLeft();
    return {
      userId: this.#store.meta<string>("userId"), name: readProfile(this.#store).name ?? null, onboarded: this.#onboarded, timezone: st.timezone, language: st.language ?? null, theme: st.theme ?? null,
      consent: { version: c?.version ?? null, acceptedAt: c?.acceptedAt ?? null, healthToAi: c?.healthToAi ?? false },
      limits: { messagesLeft, resetsAt: this.#resetsAt }, aiProvider: providerTitle(this.env),
      processors: [{ name: providerTitle(this.env), purpose: "replies" }, { name: speechProvider(this.env), purpose: "voice" }], features: { whoop: whoopOn(this.env) },
    };
  }
  #patchMe(body: unknown) {
    const p = Object.fromEntries(Object.entries(parse(MePatch, body)).filter(([, v]) => v != null));
    if (Object.keys(p).length) {
      this.#store.setDoc("settings", { ...this.#settings, ...p });
      // The greeting was written before the language was known.
      const first = this.#store.get("SELECT id, text FROM messages ORDER BY seq LIMIT 1");
      if (p.language && first && isGreeting(first.text) && !this.#store.get("SELECT id FROM messages WHERE role = 'user' LIMIT 1")) this.#touchMessage(first.id, { text: this.#say("greeting") });
      this.#touchData();
      void this.#arm();
    }
    return this.#me();
  }
  #putConsent(body: unknown) {
    const c = parse(ConsentIn, body), old = this.#consent;
    const same = old && old.version === c.version;
    this.#store.setMeta("consent", c.accepted ? { version: c.version, acceptedAt: same ? old.acceptedAt : new Date().toISOString(), healthToAi: c.healthToAi } satisfies Consent : null);
    // Taking consent back also stops what is running right now.
    if (!c.accepted || (old?.healthToAi && !c.healthToAi)) for (const run of this.#runs.values()) run.abort(new Error("consent"));
    this.#touchData();
    void this.#arm();
    return this.#me();
  }

  #messages(q: Record<string, string>) {
    const limit = Math.max(1, Math.min(100, Math.floor(Number(q.limit ?? 50)) || 50)), before = q.before === undefined ? Number.MAX_SAFE_INTEGER : Math.floor(Number(q.before));
    if (!Number.isFinite(before)) throw new ApiError("invalid", "before must be a number.");
    const rows = this.#store.all("SELECT * FROM messages WHERE seq < ? ORDER BY seq DESC LIMIT ?", before, limit + 1);
    return { messages: rows.slice(0, limit).reverse().map((r) => this.#toMessage(r)), hasOlder: rows.length > limit };
  }

  async #changes(q: Record<string, string>) {
    const current = () => ({ rev: this.#store.meta<number>("rev") ?? 0, data: this.#store.meta<number>("data") ?? 0 });
    if (!q.cursor) { const c = current(); return { cursor: `${c.rev}.${c.data}`, messages: [], dataChanged: false }; }
    const m = /^(\d{1,15})\.(\d{1,15})$/.exec(q.cursor);
    if (!m) throw new ApiError("invalid", "Unknown cursor.");
    const rev = Number(m[1]), data = Number(m[2]), until = Date.now() + Math.max(0, Math.min(20, Number(q.wait ?? 0) || 0)) * 1000;
    for (;;) {
      if (!this.#live) throw new ApiError("unauthorized", "Please sign in again.");
      const now = current();
      // A cursor from the future belongs to data that no longer exists, so everything is new.
      const from = rev > now.rev ? 0 : rev;
      const rows = this.#store.all("SELECT * FROM messages WHERE rev > ? ORDER BY rev LIMIT 100", from);
      const left = until - Date.now();
      if (rows.length || data !== now.data || left <= 0) {
        return { cursor: `${rows.length === 100 ? rows.at(-1)!.rev : now.rev}.${now.data}`, messages: rows.map((r) => this.#toMessage(r)), dataChanged: data !== now.data };
      }
      await new Promise<void>((ok) => {
        const done = () => { clearTimeout(timer); this.#waiters.delete(done); ok(); };
        const timer = setTimeout(done, left);
        this.#waiters.add(done);
      });
    }
  }

  #today(): Today {
    this.#store.setMeta("activeOn", this.#journal.today);
    this.#tick(); // after a long pause the first look at Today starts the planning again
    const s = this.#view(45), j = this.#journal, items = j.items(s.today), plan = j.plan(s.today), tomorrow = addDays(s.today, 1), ahead = j.items(tomorrow);
    const planning = this.#store.get("SELECT id FROM jobs WHERE kind = 'plan' AND ref = ?", s.today);
    const synced = this.#store.get("SELECT MAX(updated_at) AS t FROM health_days WHERE source = 'apple_health'")?.t ?? null;
    return {
      date: s.today, weekday: weekdayOf(s.today), planState: !this.#onboarded ? "onboarding" : items.length ? "ready" : planning ? "planning" : "waiting",
      headline: items.length ? (plan?.headline ?? null) : null, reason: items.length ? (plan?.reason ?? null) : null, items,
      next: ahead.length ? { date: tomorrow, headline: j.plan(tomorrow)?.headline ?? null, items: ahead } : null,
      ...todayNumbers(s), causes: causesToday(s, j.constraints(s.today)), course: course(j), health: { connected: synced !== null, lastSync: synced },
    };
  }

  #calendar(q: Record<string, string>) {
    const from = this.#dateParam(q.from, "from"), to = this.#dateParam(q.to, "to"), n = daysBetween(from, to);
    if (n < 0 || n > 400) throw new ApiError("invalid", "The range must be 0 to 400 days.");
    const rows = new Map(this.#store.all("SELECT date, COUNT(*) AS total, SUM(status = 'done') AS done, SUM(status = 'open') AS open FROM plan_items WHERE deleted = 0 AND date BETWEEN ? AND ? GROUP BY date", from, to).map((r) => [r.date as string, r]));
    const first = this.#store.get("SELECT MIN(d) AS d FROM (SELECT MIN(date) AS d FROM plan_items WHERE deleted = 0 UNION ALL SELECT MIN(date) FROM entries WHERE deleted = 0 UNION ALL SELECT MIN(date) FROM health_days)");
    return {
      firstDate: first?.d ?? null,
      days: Array.from({ length: n + 1 }, (_, i) => {
        const date = addDays(from, i), r = rows.get(date), done = (r?.done as number) ?? 0, total = (r?.total as number) ?? 0;
        // A past day with nothing done stays "open": the calendar shows what happened and never says failed.
        const state = !total ? "none" : done === total ? "full" : done > 0 && !(date >= this.#journal.today && r!.open > 0) ? "partial" : "open";
        return { date, done, total, state };
      }),
    };
  }

  #health(body: unknown) {
    const all = parse(HealthIn, body), today = this.#journal.today, tz = this.#settings.timezone, now = new Date().toISOString(), from = addDays(today, -HEALTH_DAYS_BACK), to = addDays(today, 1);
    if (this.#used(this.#usageDay, "health") >= HEALTH_POSTS) throw new ApiError("limit", "Too many health updates today.", { retryAt: this.#resetsAt });
    this.#use(this.#usageDay, "health");
    const nightBefore = this.#store.get("SELECT sleep_min FROM health_days WHERE source = 'apple_health' AND date = ?", today)?.sleep_min ?? null;
    // What lies outside is left out instead of refused, so one odd record cannot block the phone's sync for good.
    const days = all.days.filter((d) => d.date >= from && d.date <= to);
    let accepted = days.length + all.deletedIds.length;
    this.#store.tx(() => {
      // The phone sends whole days, so a value that disappeared in Apple Health disappears here too.
      for (const d of days) this.#store.run("INSERT OR REPLACE INTO health_days (date, source, sleep_min, bedtime, wake, hrv_sdnn, rhr, steps, active_kcal, weight_kg, updated_at) VALUES (?, 'apple_health', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        d.date, d.sleepMinutes != null ? Math.round(d.sleepMinutes) : null, d.bedtime ?? null, d.wake ?? null, d.hrvSdnnMs ?? null, d.restingHr ?? null, d.steps != null ? Math.round(d.steps) : null, d.activeKcal ?? null, d.weightKg ?? null, now);
      for (const id of all.deletedIds) this.#store.run("UPDATE entries SET deleted = 1, rev = rev + 1 WHERE source = 'apple_health' AND external_id = ? AND deleted = 0", id);
      for (const w of all.workouts) {
        if (w.date < from || w.date > to) continue;
        const old = this.#store.get("SELECT * FROM entries WHERE source = 'apple_health' AND external_id = ?", w.id);
        const moves = !old || old.deleted || old.date !== w.date;
        if (moves && (this.#store.get("SELECT COUNT(*) AS n FROM entries WHERE source = 'apple_health' AND date = ? AND deleted = 0", w.date)!.n as number) >= WORKOUTS_A_DAY) continue;
        const data = { title: w.type.charAt(0).toUpperCase() + w.type.slice(1), type: w.type, minutes: Math.round(w.minutes), ...(w.kcal != null ? { kcal: Math.round(w.kcal) } : {}), exercises: [] };
        const time = localParts(tz, new Date(w.start)).time;
        if (old) this.#store.patch("entries", old.id, { date: w.date, time, data: JSON.stringify(data), deleted: 0 });
        else this.#journal.insertEntry({ area: "training", kind: "workout", date: w.date, time, data, source: "apple_health", externalId: w.id });
        accepted++;
      }
      if (days.length || all.workouts.length) this.#store.setMeta("sensorSeen", true);
      this.#touchData();
    });
    const night = days.find((d) => d.date === today)?.sleepMinutes ?? null;
    if (night != null && nightBefore == null) this.#lateNight(today);
    return { accepted };
  }

  /** Last night arrived after the plan was made, or while it is being made: plan once more, quietly. */
  #lateNight(today: string) {
    if (!this.#onboarded || !this.#consent?.healthToAi || this.#store.meta("autoPlan") === false || this.#store.meta("lateReplan") === today) return;
    const busy = this.#store.get("SELECT id FROM jobs WHERE kind = 'plan' AND ref = ?", today);
    if (!busy && !this.#mayReplan(today)) return;
    this.#store.setMeta("lateReplan", today);
    this.#store.setMeta("replan", today); // cleared when a plan that has seen this is published
    this.#store.bump("facts"); // a draft made without last night is refused and made again
    this.#tick();
  }
  /** Not over a plan the user shaped, and not when everything is settled. */
  #mayReplan(date: string) { return Boolean(this.#journal.plan(date)) && !this.#journal.shapedByUser(date) && this.#journal.items(date).some((i) => i.status === "open"); }

  async #export() {
    const all = (t: string, where = "") => this.#store.all(`SELECT * FROM ${t} ${where}`);
    const media: { key: string; size: number }[] = [], prefix = this.#store.meta<string>("mediaPrefix")!;
    let cursor: string | undefined;
    do {
      const page = await this.env.MEDIA.list({ prefix, cursor });
      media.push(...page.objects.map((o) => ({ key: o.key.slice(prefix.length), size: o.size })));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    const plain = (r: Row) => { const { rev: _r, deleted: _d, ...x } = r; return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === "string" && (k === "data" || k === "workout" || k === "regions") ? JSON.parse(v) : v])); };
    return {
      exportedAt: new Date().toISOString(), me: await this.#me(), profile: readProfile(this.#store), goal: this.#store.doc("goal"), createdAt: this.#store.meta("createdAt"),
      messages: all("messages", "ORDER BY seq").map((r) => this.#toMessage(r)), entries: all("entries", "WHERE deleted = 0 ORDER BY date").map(plain),
      healthDays: all("health_days", whoopOn(this.env) ? "ORDER BY date" : "WHERE source <> 'whoop' ORDER BY date"), habits: all("habits", "WHERE deleted = 0").map(plain),
      plans: all("plans", "WHERE deleted = 0 ORDER BY id").map(plain), planItems: all("plan_items", "WHERE deleted = 0 ORDER BY date, sort").map(plain),
      constraints: all("constraints", "WHERE deleted = 0").map(plain), memory: all("memory", "WHERE deleted = 0").map(plain), noticedSince: this.#journal.since(), media,
    };
  }

  // ---------------------------------------------------------------- sending a message

  async #send(body: unknown) {
    const m = parse(MessageIn, body);
    if (!this.#consent) throw new ApiError("consent_required", "Please accept how your messages are processed first.");
    // The phone repeats a request it got no answer to. Only a failed message is run again.
    const settled = () => { const k = this.#message(m.id); return k?.role === "mirror" ? "taken" : k && k.status !== "error" ? new Accepted({ message: this.#toMessage(k) }) : null; };
    const first = settled();
    if (first === "taken") throw new ApiError("invalid", "This id is taken.");
    if (first) return first;

    const files = (m.attachments ?? []).map((a) => ({ ...decodeAttachment(a), kind: a.kind, durationSec: a.durationSec ?? null }));
    if (files.filter((f) => f.kind === "photo").length > LIMITS.photos) throw new ApiError("invalid", "At most 4 photos fit in one message.");
    const text = (m.text ?? "").trim(), prefix = this.#store.meta<string>("mediaPrefix")!, date = this.#journal.today;
    const limit = () => new ApiError("limit", this.#say("limit"), { retryAt: this.#resetsAt });
    const before = this.#message(m.id);
    if (!before && !text && !files.length) throw new ApiError("invalid", "The message is empty.");
    let attachments: Attachment[];
    if (before) {
      if (before.attempt >= MESSAGE_TRIES) throw limit();
      attachments = JSON.parse(before.attachments);
      const same = files.length === attachments.length && files.every((f, n) => f.kind === attachments[n]!.kind && f.mime === attachments[n]!.mime);
      if (files.length && !same) throw new ApiError("invalid", "A repeated message needs the same attachments.");
      // Without the files in the request they have to be here already; a message must never be answered as if it had none.
      if (!files.length && !(await Promise.all(attachments.map((a) => this.env.MEDIA.head(prefix + a.key)))).every(Boolean)) throw new ApiError("invalid", "Some attachments did not arrive. Send the message again with them.");
    } else {
      if (m.about && !aboutIsValid(this.#journal, m.about)) throw new ApiError("invalid", "about.ref: there is no such thing.");
      if (!(await this.#account.takeMessage(m.id))) throw limit();
      attachments = files.map((f, n) => ({ kind: f.kind, key: `${date}/${m.id.toLowerCase()}-${n + 1}.${f.ext}`, mime: f.mime, durationSec: f.durationSec }));
    }
    // Those waits let other requests in: a twin of this one, a deletion, or consent taken back.
    if (!this.#live) throw new ApiError("unauthorized", "Please sign in again.");
    if (!this.#consent) throw new ApiError("consent_required", "Please accept how your messages are processed first.");
    const twin = settled();
    if (twin && twin !== "taken") return twin;

    const id = before?.id ?? m.id, job = newId("j"), abort = new AbortController();
    // The message exists before its files do, so a crash in between leaves something that can be repeated.
    this.#store.tx(() => {
      const activity = this.#say("reading");
      if (before) {
        this.#touchMessage(id, { status: "queued", attempt: before.attempt + 1 });
        this.#touchMessage(this.#store.get("SELECT id FROM messages WHERE reply_to = ?", id)!.id, { status: "working", activity, text: "" });
      } else {
        this.#insertMessage({ id, role: "user", text, attachments, status: "queued", about: m.about ? JSON.stringify(m.about) : null });
        this.#insertMessage({ id: crypto.randomUUID(), role: "mirror", text: "", status: "working", activity, replyTo: id });
      }
      this.#store.run("INSERT INTO jobs (id, kind, ref, state, run_at, created_at, started_at) VALUES (?, 'message', ?, 'uploading', 0, ?, ?)", job, id, Date.now(), Date.now());
      this.#store.setMeta("activeOn", date);
    });
    this.#runs.set(job, abort);
    // The watch starts with the job. waitUntil keeps the rest going when the phone hangs up in the middle.
    const work = this.#arm().then(() => this.#upload(job, id, files.map((f, n) => ({ key: prefix + attachments[n]!.key, bytes: f.bytes, mime: f.mime })), abort));
    this.ctx.waitUntil(work.catch(() => {}));
    await work;
    return new Accepted({ message: this.#toMessage(this.#message(id)!) });
  }

  async #upload(job: string, id: string, files: { key: string; bytes: Uint8Array; mime: string }[], abort: AbortController) {
    const puts = files.map((f) => this.env.MEDIA.put(f.key, f.bytes, { httpMetadata: { contentType: f.mime } }));
    // Every put is followed to its end, also after one of them failed, because a deletion has to wait for all of them.
    const all = Promise.allSettled(puts);
    this.#uploads.add(all);
    void all.finally(() => this.#uploads.delete(all));
    const ok = await within(all.then((r) => r.every((x) => x.status === "fulfilled")), UPLOAD_TIMEOUT, false);
    this.#runs.delete(job);
    if (!this.#live) {
      await all;
      await this.env.MEDIA.delete(files.map((f) => f.key));
      throw new ApiError("unauthorized", "Please sign in again.");
    }
    if (!this.#store.get("SELECT id FROM jobs WHERE id = ?", job)) throw new ApiError("unavailable", "The files took too long. Try again.");
    if (!ok || (abort.signal.aborted && !this.#consent)) {
      this.#store.run("DELETE FROM jobs WHERE id = ?", job);
      this.#failMessage(id, ok ? undefined : this.#say("fileMissing"));
      throw new ApiError("unavailable", "The files could not be saved. Try again.");
    }
    this.#store.run("UPDATE jobs SET state = 'queued', started_at = NULL WHERE id = ?", job);
    this.#tick();
  }

  #failMessage(id: string, why = this.#say("failed")) {
    const reply = this.#store.get("SELECT * FROM messages WHERE reply_to = ?", id);
    const saved = reply && this.#store.get("SELECT COUNT(*) AS n FROM receipts WHERE message_id = ? AND undone = 0", reply.id)?.n > 0;
    this.#store.tx(() => {
      this.#touchMessage(id, { status: "error" });
      if (reply) this.#touchMessage(reply.id, { status: "error", activity: null, text: saved ? this.#say("failedSaved") : why });
    });
    this.#replanAhead(id); // what it saved holds, also when the answer was cut off
  }

  // ---------------------------------------------------------------- jobs

  /** Messages run one after another, so each sees what the last one saved. Planning has its own lane. */
  #pump() {
    for (const kind of ["message", "plan"] as const) {
      if (this.#store.get("SELECT id FROM jobs WHERE kind = ? AND state = 'running'", kind)) continue;
      const job = this.#store.get<Job>("SELECT * FROM jobs WHERE kind = ? AND state = 'queued' AND run_at <= ? ORDER BY created_at, rowid LIMIT 1", kind, Date.now());
      if (!job) continue;
      // A plan made while the user is still being answered would miss what that answer saves.
      if (kind === "plan" && this.#store.get("SELECT id FROM jobs WHERE kind = 'message'")) continue;
      this.#store.run("UPDATE jobs SET state = 'running', started_at = ? WHERE id = ?", Date.now(), job.id);
      const abort = new AbortController();
      this.#runs.set(job.id, abort);
      const timer = setTimeout(() => abort.abort(new Error("timeout")), kind === "message" ? CHAT_TIMEOUT : PLAN_TIMEOUT);
      const work = (kind === "message" ? this.#answer(job.ref, abort.signal) : this.#plan(job.ref, abort.signal))
        .then(() => ({ ok: true, why: undefined }), (e: Error) => {
          console.error(`${kind} run failed:`, e.name, e.message.slice(0, 160));
          return { ok: false, why: e instanceof ShownError ? e.message : undefined };
        })
        .then(({ ok, why }) => {
          clearTimeout(timer);
          this.#runs.delete(job.id);
          if (!this.#live || !this.#store.get("SELECT id FROM jobs WHERE id = ?", job.id)) return; // wiped meanwhile
          if (!ok) abort.abort(new Error("failed")); // late tool calls of this run must not write
          this.#store.run("DELETE FROM jobs WHERE id = ?", job.id);
          if (!ok && kind === "message") this.#failMessage(job.ref, why);
          if (!ok && kind === "plan" && this.#consent) this.#enqueuePlan(job.ref, 5 * 60_000);
          if (kind === "plan") {
            // Given up on this date, so nothing is owed any more either.
            if (!ok && this.#store.meta("replan") === job.ref && !this.#store.get("SELECT id FROM jobs WHERE kind = 'plan' AND ref = ?", job.ref)) this.#store.setMeta("replan", null);
            this.#touchData();
          }
          this.#tick();
        });
      this.ctx.waitUntil(work);
    }
  }

  async #answer(id: string, signal: AbortSignal) {
    const user = this.#message(id)!, reply = this.#store.get("SELECT * FROM messages WHERE reply_to = ?", id)!;
    if (!this.#consent) throw new Error("no consent");
    const alive = () => this.#live && !signal.aborted;
    const activity = (line: string) => { if (alive()) this.#touchMessage(reply.id, { activity: line }); };
    const attachments = JSON.parse(user.attachments) as Attachment[], prefix = this.#store.meta<string>("mediaPrefix")!;
    const load = async (a: Attachment) => {
      const o = await this.env.MEDIA.get(prefix + a.key);
      if (!o) throw new ShownError(this.#say("fileMissing"));
      return new Uint8Array(await o.arrayBuffer());
    };
    this.#touchMessage(id, { status: "working" });

    let transcript = user.transcript as string | null;
    const voice = attachments.filter((a) => a.kind === "audio");
    if (voice.length && transcript === null) {
      activity(this.#say("listening"));
      const parts: string[] = [];
      for (const a of voice) {
        const bytes = await load(a);
        parts.push(await transcribe(this.env, bytes, a.mime, signal).catch((e: Error) => {
          console.error("transcription", e.message.slice(0, 120));
          throw new ShownError(this.#say("notHeard"));
        }));
      }
      if (!alive()) throw new Error("ended");
      transcript = parts.join(" ").trim();
      this.#touchMessage(id, { transcript });
    }
    const said = [user.text, transcript].filter(Boolean).join("\n");
    const images: Image[] = [];
    for (const a of attachments.filter((x) => x.kind === "photo")) images.push({ data: await load(a), mediaType: a.mime, key: a.key });
    const sensor = this.#seesSensors, hidden = this.#journal.hideSensor();
    const finish = (text: string) => this.#store.tx(() => {
      this.#touchMessage(reply.id, { text: tidy(text), status: "done", activity: null, sensor: sensor ? 1 : 0 });
      this.#touchMessage(id, { status: "done" });
    });
    if (!said && !images.length) return finish(this.#say("silence"));

    const about = readAbout(this.#journal, user.about);
    const ctx: RunCtx = { userMessageId: id, replyId: reply.id, attempt: user.attempt, photoKeys: images.map((i) => i.key), alive, said, sensor, claimed: new Set(), aboutRef: about?.ref };
    const onboarding = !this.#onboarded;
    let asked = 0;
    const tools = mirrorTools(this.#journal, ctx, {
      askSpecialist: async (area, question) => {
        if (++asked > 2) return "No more questions for this message. Answer with what you have.";
        activity(specialist(area).activity);
        return this.#consult(area, question, signal);
      },
      finishOnboarding: onboarding ? () => this.#finishOnboarding() : undefined,
    });
    const back = this.#journal.takenBack();
    const recent = this.#store.all("SELECT * FROM messages WHERE seq < ? AND status <> 'error' AND sensor <= ? AND (text <> '' OR transcript IS NOT NULL) ORDER BY seq DESC LIMIT 12", user.seq, hidden ? 0 : 1).filter((r) => !back.has(r.id) && !back.has(r.reply_to)).reverse();
    const saved = this.#store.all("SELECT * FROM receipts WHERE user_message_id = ? ORDER BY sort", id);
    const prompt = [
      factsText(this.#journal),
      recent.length ? `## Conversation so far\n${recent.map((r) => `${r.role === "user" ? "User" : "You"}: ${[r.text, r.transcript].filter(Boolean).join("\n").slice(0, 800)}`).join("\n")}` : "",
      saved.length ? `## Already saved from this message, do not save again\n${saved.map((r) => `- ${hidden && ["change_plan", "save_memory", "forget"].includes(r.tool) ? r.kind : `${r.title}${r.detail ? `, ${r.detail}` : ""}`}${r.undone ? " (undone by the user)" : ""}`).join("\n")}` : "",
      `## The user's message now${about ? ` (asked while looking at ${about.text})` : ""}\n${said || "(photos only)"}`,
    ].filter(Boolean).join("\n\n");
    const text = await this.#agent({
      env: this.env, system: onboarding ? `${MIRROR}\n\n${ONBOARDING}` : MIRROR, prompt, images, tools, signal, maxSteps: 14, bridge: this.#bridgeOpener(), onActivity: activity,
    });
    if (!alive()) throw new Error("ended");
    if (!text && !this.#store.get("SELECT id FROM receipts WHERE message_id = ?", reply.id)) throw new Error("empty answer");
    finish(text || this.#say("done"));
    this.#replanAhead(id);
  }

  /**
   * Sessions that lost exercises to a limit are planned again, once nobody is being answered: the answer may have repaired them.
   * While it is unclear what hurts there is nothing to plan around.
   */
  #refitPlans() {
    const owed = this.#journal.refits();
    if (!owed.length || !this.#consent || this.#store.get("SELECT id FROM jobs WHERE kind = 'message'")) return;
    for (const date of new Set(owed.map((x) => x.date))) if (date >= this.#journal.today && !this.#journal.limitsOn(date).unclear) this.#enqueuePlan(date);
  }

  /** A new or ended constraint, or something known that no longer counts, also concerns tomorrow if it is planned already, so that plan is made again around it. */
  #replanAhead(userMessageId: string) {
    if (this.#store.all("SELECT tool, changes FROM receipts WHERE user_message_id = ? AND undone = 0", userMessageId).some((r) => r.tool === "forget" || this.#changesLimits(r.changes))) this.#replanTomorrow();
  }
  #changesLimits(changes: string) { return (JSON.parse(changes) as { table: string; id: string }[]).some((c) => c.table === "constraints" || (c.table === "docs" && c.id === "profile.body")); }
  #replanTomorrow() {
    const tomorrow = addDays(this.#journal.today, 1), j = this.#journal;
    if (!j.limitsOn(tomorrow).unclear && j.items(tomorrow).some((i) => i.status === "open") && !j.shapedByUser(tomorrow)) this.#enqueuePlan(tomorrow);
  }

  /** Everything an agent writes while it can see sensor data may repeat it, so it is marked. */
  get #seesSensors() { return Boolean(this.#consent?.healthToAi && this.#store.meta("sensorSeen")); }

  /** Every model run goes through here and counts against the account's daily budget, which survives a deletion. */
  async #agent(input: Parameters<typeof runAgent>[0]) {
    if (!(await this.#account.takeRun())) throw new ShownError(this.#say("limit"));
    return runAgent(input);
  }

  async #consult(area: string, question: string, signal: AbortSignal) {
    const s = specialist(area);
    const text = await withDeadline(signal, SPECIALIST_TIMEOUT, (limited) => this.#agent({
      env: this.env, system: `${s.role}\n\n${SPECIALIST}\n\n${s.knowledge}${area === "training" ? `\n\n${TRAINING_MOVES}` : ""}`, prompt: `${factsText(this.#journal)}\n\n## Question from Mirror\n${question}`,
      tools: readTools(this.#journal), signal: limited, maxSteps: 6, bridge: this.#bridgeOpener(),
    })).catch((e: Error) => { console.error("specialist", area, e.message.slice(0, 120)); return ""; });
    return text || "The specialist is not available right now. Answer from the facts and keep it careful.";
  }

  // ---------------------------------------------------------------- planning

  #finishOnboarding() {
    if (this.#onboarded) return { planning: [] };
    this.#store.setMeta("onboardedAt", new Date().toISOString());
    const today = this.#journal.today, now = this.#journal.now, days = now >= "04:00" && now < "14:00" ? [today, addDays(today, 1)] : [addDays(today, 1)];
    this.#store.setMeta("morning", today); // today is decided here; the morning planning starts tomorrow
    for (const d of days) this.#enqueuePlan(d);
    this.#touchData();
    return { planning: days };
  }

  /** Gives up on a date after three failures in a row, makes at most eight plans for it, and keeps one open job. */
  #enqueuePlan(date: string, delay = 0) {
    if (this.#used(date, "plan") >= PLAN_TRIES || this.#used(date, "plans") >= PLANS_A_DAY || this.#store.get("SELECT id FROM jobs WHERE kind = 'plan' AND ref = ?", date)) return;
    this.#store.run("INSERT INTO jobs (id, kind, ref, state, run_at, created_at) VALUES (?, 'plan', ?, 'queued', ?, ?)", newId("j"), date, Date.now() + delay, Date.now());
  }

  /** Telling a running planner that something is gone would leave the old words in front of it, so it starts again. That is no failed try. */
  #restartPlanner() {
    const job = this.#store.get<Job>("SELECT * FROM jobs WHERE kind = 'plan' AND state = 'running'");
    if (!job) return;
    this.#runs.get(job.id)?.abort(new Error("restarted"));
    this.#runs.delete(job.id);
    this.#store.run("DELETE FROM jobs WHERE id = ?", job.id);
    this.#store.run("UPDATE usage SET n = n - 1 WHERE day = ? AND what IN ('plan', 'plans') AND n > 0", job.ref);
    this.#enqueuePlan(job.ref);
  }

  /** Once a day, at the time they usually get up. */
  #morning() {
    const today = this.#journal.today, tz = this.#settings.timezone;
    if (this.#store.meta("autoPlan") === false || this.#store.meta("morning") === today || dayKey(this.#journal.now) < dayKey(this.#wakeTime())) return;
    this.#store.setMeta("morning", today);
    const plan = this.#journal.plan(today);
    // A plan made this morning, or one the user shaped in conversation, stays.
    if (plan && (Date.parse(plan.created_at) >= zonedToUtc(today, "04:00", tz).getTime() || this.#journal.shapedByUser(today))) return;
    this.#enqueuePlan(today);
  }

  async #plan(date: string, signal: AbortSignal) {
    if (!this.#consent || date < this.#journal.today) return;
    // What this job was for may have been settled or undone since.
    if (this.#journal.shapedByUser(date) && !this.#journal.refits().some((x) => x.date === date)) return;
    this.#use(date, "plan");
    this.#use(date, "plans");
    this.#touchData();
    const alive = () => this.#live && !signal.aborted;
    const facts = () => factsText(this.#journal, { planFor: date });
    const p = plannerTools(this.#journal, date, alive, facts, this.#seesSensors);
    const owed = this.#journal.refits().filter((x) => x.date === date).map((x) => x.id);
    const shaped = owed.length && this.#journal.shapedByUser(date) ? ` The user shaped this plan in conversation. Publish every open item again with the same title, time and target, and change only ${owed.join(", ")}: it lost exercises to a limit and needs a workout and a title that fit.` : "";
    const back = this.#journal.takenBack(), said = this.#store.all("SELECT id, text, transcript FROM messages WHERE role = 'user' AND status = 'done' ORDER BY seq DESC LIMIT 8").filter((r) => !back.has(r.id)).reverse().map((r) => `- ${[r.text, r.transcript].filter(Boolean).join(" ").slice(0, 300)}`);
    await this.#agent({
      env: this.env, system: `${PLANNER}\n\n# Evidence notes\n\n${ALL_KNOWLEDGE}`,
      prompt: `${facts()}\n\n## What the user said lately\n${said.join("\n") || "- nothing"}\n\nPlan ${weekdayOf(date)} ${date}${date === this.#journal.today ? `, from now (${this.#journal.now}) on` : ""}.${shaped}`,
      tools: p.tools, signal, maxSteps: 8, bridge: this.#bridgeOpener(),
    });
    if (!p.published()) throw new Error("no plan was published");
    this.#store.run("DELETE FROM usage WHERE day = ? AND what = 'plan'", date); // only failures count as tries
  }

  // ---------------------------------------------------------------- local bridge (development only)

  #bridgeOpener(): BridgeOpener | undefined {
    const { CLAUDE_BRIDGE_URL: url, APP_ORIGIN: origin, DEV_AUTH: dev } = this.env;
    if (!url || !origin || dev !== "1") return undefined;
    return (tools, onActivity) => {
      const id = crypto.randomUUID(), token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
      this.#bridge.set(id, { token, tools, onActivity });
      return { mcpUrl: `${origin}/dev/mcp/${this.#store.meta("userId")}/${id}`, token, close: () => this.#bridge.delete(id) };
    };
  }

  /** Answers the CLI's tool calls for one run, with that run's own token. */
  async mcp(runId: string, token: string, message: unknown): Promise<Reply> {
    const run = this.#bridge.get(runId);
    if (!this.#live || !run || run.token !== token) return { status: 401, body: { error: "unauthorized" } };
    const answer = await answerMcp(run.tools, run.onActivity, message);
    return answer === null ? { status: 202, body: null } : { status: 200, body: answer };
  }

  // ---------------------------------------------------------------- WHOOP, only behind the flag

  async #connections(r: PersonRequest, route: string) {
    const s = this.#store;
    switch (route) {
      case "GET /v1/connections": return { connections: [{ id: "whoop", connected: s.secret("whoop.refresh") !== null, lastSync: s.meta<string>("whoop.lastSync") }] };
      case "POST /v1/connections/whoop/start": {
        const { state } = r.body as { state: string }; // signed by the Worker
        s.setSecret("whoop.state", state);
        return { url: whoopLoginUrl(this.env, `${r.origin}/v1/connections/whoop/callback`, state) };
      }
      case "DELETE /v1/connections/whoop":
        await whoopDisconnect(this.env, s);
        this.#touchData();
        return undefined;
    }
    throw new ApiError("not_found", "There is nothing here.");
  }

  /** The browser comes back from WHOOP without a session; the single-use state proves who asked. */
  async whoopCallback(state: string, code: string, redirectUri: string): Promise<boolean> {
    if (!this.#live || !whoopOn(this.env) || !code || this.#store.secret("whoop.state") !== state) return false;
    this.#store.setSecret("whoop.state", null);
    try {
      const access = await whoopExchange(this.env, this.#store, this.#whoopValid(), code, redirectUri);
      if (!this.#store.secret("whoop.refresh")) return false;
      this.ctx.waitUntil(this.#whoopJob(access));
      return true;
    } catch {
      return false;
    }
  }

  /** True as long as the connection that exists now has not been ended. */
  #whoopValid() {
    const generation = whoopGeneration(this.#store);
    return () => this.#live && whoopGeneration(this.#store) === generation;
  }

  // One sync at a time: two refreshes at once would burn the rotating token.
  #whoopJob(access?: string) {
    const valid = this.#whoopValid();
    this.#whoopBusy ??= whoopSync(this.env, this.#store, valid, access)
      .then(() => { if (valid()) { this.#store.setMeta("sensorSeen", true); this.#touchData(); } })
      .catch((e: Error) => {
        if (e instanceof WhoopRevoked && valid()) this.#store.setSecret("whoop.refresh", null);
        console.error("WHOOP sync failed:", e.name);
      })
      .finally(() => { this.#whoopBusy = null; void this.#arm(); });
    return this.#whoopBusy;
  }
}
