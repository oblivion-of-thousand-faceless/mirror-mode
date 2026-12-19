// One Durable Object per person: their journal, chat, plans and the agents' work. Only the Worker talks to it, after it has
// checked the session. Model runs are detached from requests and alarms: a job row says what is being done, the alarm only
// wakes the object, and a job left over from a dead instance is marked as failed so it can be repeated.
import { DurableObject } from "cloudflare:workers";
import { factsText } from "./agents/facts.ts";
import { providerTitle } from "./agents/models.ts";
import { MIRROR, ONBOARDING, PLANNER, SPECIALIST } from "./agents/prompts.ts";
import { ALL_KNOWLEDGE, specialist } from "./agents/registry.ts";
import { answerMcp, runAgent, type AgentTool, type BridgeOpener, type Image } from "./agents/run.ts";
import { mirrorTools, plannerTools, readTools } from "./agents/tools.ts";
import { bodyScreen, causesToday, entriesOn, todayNumbers, trends } from "./core/screens.ts";
import { loadSnapshot, median, type Profile, type Settings } from "./core/snapshot.ts";
import { addDays, dayKey, daysBetween, isDate, journalInstant, localParts, weekdayOf, zonedToUtc } from "./core/time.ts";
import type { Attachment, Message, Source, Today } from "./core/types.ts";
import { importDemo } from "./dev.ts";
import { whoopOn, type Env } from "./env.ts";
import { Accepted, ApiError, toReply, type Reply } from "./http.ts";
import { ConsentIn, decodeAttachment, HealthIn, LIMITS, MePatch, MessageIn, parse } from "./input.ts";
import { Journal, newId, tidy, toReceipt, type RunCtx } from "./journal.ts";
import { Store, type Row } from "./store.ts";
import { WhoopRevoked, whoopExchange, whoopForget, whoopLoginUrl, whoopRevoke, whoopSync } from "./whoop.ts";

const GREETING = "Hi, I'm Mirror. You just talk to me, and I keep track of your food, training, sleep and work and plan your days around you. So, what would you most like to change right now?";
const CHAT_TIMEOUT = 4 * 60_000, PLAN_TIMEOUT = 4 * 60_000, SPECIALIST_TIMEOUT = 90_000;
const WATCH = 20_000; // how often the alarm looks after running work; this also keeps the object awake
const PLAN_TRIES = 3, MESSAGE_TRIES = 5, PAUSE_AFTER_DAYS = 7;

type Job = { id: string; kind: "message" | "plan"; ref: string; state: "uploading" | "queued" | "running"; run_at: number };
type Consent = { version: number; acceptedAt: string; healthToAi: boolean };
export type PersonRequest = { epoch: string; method: string; path: string; query: Record<string, string>; body: unknown; origin: string };

/** A failure the user can do something about; the text is shown in the chat. */
class ShownError extends Error {}

export class Person extends DurableObject<Env> {
  #store: Store;
  #journal: Journal;
  #live = false; // false until the account is opened, and again after it was wiped
  #runs = new Map<string, AbortController>();
  #bridge = new Map<string, { token: string; tools: AgentTool[]; onActivity?: (line: string) => void }>();
  #waiters = new Set<() => void>();
  #whoopBusy: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#store = new Store(ctx.storage);
    this.#journal = new Journal(this.#store, () => this.#settings.timezone, (days) => loadSnapshot(this.#store, this.#settings.timezone, { days, sources: this.#sources(true) }), (id) => this.#touchMessage(id), () => this.#touchData());
    void ctx.blockConcurrencyWhile(async () => {
      if (!ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'schema_version'").toArray().length) return;
      this.#store.migrate();
      this.#live = true;
      this.#recover();
    });
  }

  // ---------------------------------------------------------------- lifecycle

  /** Called by the sign-in routes only. */
  async open(userId: string, epoch: string, name: string | null) {
    this.#store.migrate();
    this.#live = true;
    const s = this.#store;
    s.setMeta("epoch", epoch);
    if (s.meta("userId")) return;
    s.tx(() => {
      s.setMeta("userId", userId);
      s.setMeta("createdAt", new Date().toISOString());
      s.setDoc("settings", { timezone: "UTC" } satisfies Settings);
      if (name?.trim()) s.setDoc("profile", { name: name.trim().slice(0, 40) } satisfies Profile);
      this.#insertMessage({ id: crypto.randomUUID(), role: "mirror", text: GREETING, status: "done" });
    });
  }

  async wipe(userId: string) {
    this.#live = false;
    for (const run of this.#runs.values()) run.abort(new Error("deleted"));
    this.#runs.clear();
    this.#bridge.clear();
    this.#notify();
    await this.ctx.storage.deleteAlarm();
    const exists = this.ctx.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'secrets'").toArray().length > 0;
    if (exists && whoopOn(this.env)) await whoopRevoke(this.env, this.#store);
    const prefix = `u/${userId}/`;
    for (;;) {
      const page = await this.env.MEDIA.list({ prefix, limit: 1000 });
      if (page.objects.length) await this.env.MEDIA.delete(page.objects.map((o) => o.key));
      if (!page.truncated) break;
    }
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
      if (this.#runs.has(j.id)) continue;
      if (j.kind === "message") this.#failMessage(j.ref);
      this.#store.run("DELETE FROM jobs WHERE id = ?", j.id);
      if (j.kind === "plan") this.#enqueuePlan(j.ref, 60_000);
    }
    void this.#arm();
  }

  /** Starts whatever is due. Never waits for a model. */
  #tick() {
    if (this.#onboarded && this.#consent && this.#active) this.#morning();
    this.#pump();
    if (whoopOn(this.env) && this.#store.secret("whoop.refresh") && Date.now() - Date.parse(this.#store.meta<string>("whoop.lastSync") ?? "2000-01-01") > 3_600_000) this.ctx.waitUntil(this.#whoopJob());
    void this.#arm();
  }

  async #arm() {
    if (!this.#live) return;
    const now = Date.now(), times: number[] = [];
    if (this.#runs.size) times.push(now + WATCH);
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
    const said = this.#store.doc<Profile>("profile")?.wakeTime;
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
        return { date, headline: this.#journal.plan(date)?.headline ?? null, items: this.#journal.items(date), entries: entriesOn(this.#view(Math.max(1, daysBetween(date, this.#journal.today))), date) };
      }
      case "GET /v1/body": return bodyScreen(this.#view(120));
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
      const res = this.#journal.undo(undo[1]!);
      if (res === "missing") throw new ApiError("not_found", "There is no such receipt.");
      if (res === "fixed") throw new ApiError("conflict", "This cannot be undone.");
      if (res === "conflict") throw new ApiError("conflict", "This was changed later, so it cannot be undone. Tell Mirror what is right.");
      return { receipt: res };
    }
    if (r.path.startsWith("/v1/connections") && whoopOn(this.env)) return this.#connections(r, route);
    throw new ApiError("not_found", "There is nothing here.");
  }

  #dateParam(v: string | undefined, name: string) {
    if (!v || !isDate(v)) throw new ApiError("invalid", `${name} must be YYYY-MM-DD.`);
    return v;
  }

  // Counted by UTC day, so changing the time zone cannot refill it.
  get #usageDay() { return new Date().toISOString().slice(0, 10); }
  #used(day: string, what: string) { return (this.#store.get("SELECT n FROM usage WHERE day = ? AND what = ?", day, what)?.n as number | undefined) ?? 0; }
  #use(day: string, what: string) { this.#store.run("INSERT INTO usage (day, what, n) VALUES (?, ?, 1) ON CONFLICT (day, what) DO UPDATE SET n = n + 1", day, what); }
  get #resetsAt() { return new Date(`${addDays(this.#usageDay, 1)}T00:00:00.000Z`).toISOString(); }

  #me() {
    const st = this.#settings, c = this.#consent;
    return {
      userId: this.#store.meta<string>("userId"), name: this.#store.doc<Profile>("profile")?.name ?? null, onboarded: this.#onboarded, timezone: st.timezone, language: st.language ?? null, theme: st.theme ?? null,
      consent: { version: c?.version ?? null, acceptedAt: c?.acceptedAt ?? null, healthToAi: c?.healthToAi ?? false },
      limits: { messagesLeft: Math.max(0, LIMITS.messagesPerDay - this.#used(this.#usageDay, "messages")), resetsAt: this.#resetsAt }, aiProvider: providerTitle(this.env), features: { whoop: whoopOn(this.env) },
    };
  }
  #patchMe(body: unknown) {
    const p = Object.fromEntries(Object.entries(parse(MePatch, body)).filter(([, v]) => v != null));
    if (Object.keys(p).length) {
      this.#store.setDoc("settings", { ...this.#settings, ...p });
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
      ...todayNumbers(s), causes: causesToday(s, j.constraints(s.today)), health: { connected: synced !== null, lastSync: synced },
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
    const h = parse(HealthIn, body), today = this.#journal.today, tz = this.#settings.timezone, now = new Date().toISOString();
    const nightBefore = this.#store.get("SELECT sleep_min FROM health_days WHERE source = 'apple_health' AND date = ?", today)?.sleep_min ?? null;
    this.#store.tx(() => {
      // The phone sends whole days, so a value that disappeared in Apple Health disappears here too.
      for (const d of h.days) this.#store.run("INSERT OR REPLACE INTO health_days (date, source, sleep_min, bedtime, wake, hrv_sdnn, rhr, steps, active_kcal, weight_kg, updated_at) VALUES (?, 'apple_health', ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        d.date, d.sleepMinutes != null ? Math.round(d.sleepMinutes) : null, d.bedtime ?? null, d.wake ?? null, d.hrvSdnnMs ?? null, d.restingHr ?? null, d.steps != null ? Math.round(d.steps) : null, d.activeKcal ?? null, d.weightKg ?? null, now);
      for (const w of h.workouts) {
        const data = JSON.stringify({ title: w.type.charAt(0).toUpperCase() + w.type.slice(1), type: w.type, minutes: Math.round(w.minutes), ...(w.kcal != null ? { kcal: Math.round(w.kcal) } : {}), exercises: [] });
        const time = localParts(tz, new Date(w.start)).time, old = this.#store.get("SELECT * FROM entries WHERE source = 'apple_health' AND external_id = ?", w.id);
        if (old) this.#store.patch("entries", old.id, { date: w.date, time, data, deleted: 0 });
        else this.#journal.insertEntry({ area: "training", kind: "workout", date: w.date, time, data: JSON.parse(data), source: "apple_health", externalId: w.id });
      }
      for (const id of h.deletedIds) this.#store.run("UPDATE entries SET deleted = 1, rev = rev + 1 WHERE source = 'apple_health' AND external_id = ? AND deleted = 0", id);
      this.#touchData();
    });
    const night = h.days.find((d) => d.date === today)?.sleepMinutes ?? null;
    if (night != null && nightBefore == null) this.#lateNight(today);
    return { accepted: h.days.length + h.workouts.length + h.deletedIds.length };
  }

  /** Last night arrived after the plan was made: plan once more, quietly, unless the user already shaped the day. */
  #lateNight(today: string) {
    if (!this.#onboarded || !this.#consent?.healthToAi || this.#store.meta("autoPlan") === false || this.#store.meta("lateReplan") === today) return;
    if (!this.#journal.plan(today) || this.#journal.shapedByUser(today) || !this.#journal.items(today).some((i) => i.status === "open")) return;
    this.#store.setMeta("lateReplan", today);
    this.#enqueuePlan(today);
    this.#tick();
  }

  async #export() {
    const all = (t: string, where = "") => this.#store.all(`SELECT * FROM ${t} ${where}`);
    const media: { key: string; size: number }[] = [], prefix = `u/${this.#store.meta("userId")}/`;
    let cursor: string | undefined;
    do {
      const page = await this.env.MEDIA.list({ prefix, cursor });
      media.push(...page.objects.map((o) => ({ key: o.key.slice(prefix.length), size: o.size })));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    const plain = (r: Row) => { const { rev: _r, deleted: _d, ...x } = r; return typeof x.data === "string" ? { ...x, data: JSON.parse(x.data) } : x; };
    return {
      exportedAt: new Date().toISOString(), me: this.#me(), profile: this.#store.doc("profile"), goal: this.#store.doc("goal"), createdAt: this.#store.meta("createdAt"),
      messages: all("messages", "ORDER BY seq").map((r) => this.#toMessage(r)), entries: all("entries", "WHERE deleted = 0 ORDER BY date").map(plain),
      healthDays: all("health_days", whoopOn(this.env) ? "ORDER BY date" : "WHERE source <> 'whoop' ORDER BY date"), habits: all("habits", "WHERE deleted = 0").map(plain),
      plans: all("plans", "WHERE deleted = 0 ORDER BY id").map(plain), planItems: all("plan_items", "WHERE deleted = 0 ORDER BY date, sort").map(plain),
      constraints: all("constraints", "WHERE deleted = 0").map(plain), memory: all("memory", "WHERE deleted = 0").map(plain), media,
    };
  }

  // ---------------------------------------------------------------- sending a message

  async #send(body: unknown) {
    const m = parse(MessageIn, body);
    if (!this.#consent) throw new ApiError("consent_required", "Please accept how your messages are processed first.");
    const known = this.#message(m.id);
    if (known?.role === "mirror") throw new ApiError("invalid", "This id is taken.");
    if (known && known.status !== "error") return new Accepted({ message: this.#toMessage(known) }); // the phone repeats a request it got no answer to

    const files = (m.attachments ?? []).map((a) => ({ ...decodeAttachment(a), kind: a.kind, durationSec: a.durationSec ?? null }));
    if (files.filter((f) => f.kind === "photo").length > LIMITS.photos) throw new ApiError("invalid", "At most 4 photos fit in one message.");
    const text = (m.text ?? "").trim();
    if (!known && !text && !files.length) throw new ApiError("invalid", "The message is empty.");
    const day = this.#usageDay;
    if (known ? known.attempt >= MESSAGE_TRIES : this.#used(day, "messages") >= LIMITS.messagesPerDay) throw new ApiError("limit", "That is all for today. Mirror is back tomorrow.", { retryAt: this.#resetsAt });

    const id = known?.id ?? m.id, date = this.#journal.today, job = newId("j");
    const attachments: Attachment[] = known ? JSON.parse(known.attachments) : files.map((f, n) => ({ kind: f.kind, key: `${date}/${id.toLowerCase()}-${n + 1}.${f.ext}`, mime: f.mime, durationSec: f.durationSec }));
    // The message exists before its files do, so a crash in between leaves something that can be repeated.
    this.#store.tx(() => {
      const activity = "Reading your message", replyId = known && this.#store.get("SELECT id FROM messages WHERE reply_to = ?", id)?.id;
      if (known) {
        this.#touchMessage(id, { status: "queued", attempt: known.attempt + 1 });
        this.#touchMessage(replyId, { status: "working", activity, text: "" });
      } else {
        this.#insertMessage({ id, role: "user", text, attachments, status: "queued", about: m.about });
        this.#insertMessage({ id: crypto.randomUUID(), role: "mirror", text: "", status: "working", activity, replyTo: id });
        this.#use(day, "messages");
      }
      this.#store.run("INSERT INTO jobs (id, kind, ref, state, run_at, created_at) VALUES (?, 'message', ?, 'uploading', 0, ?)", job, id, Date.now());
      this.#store.setMeta("activeOn", date);
    });
    const uploading = new AbortController();
    this.#runs.set(job, uploading);
    const owner = this.#store.meta<string>("userId")!;
    try {
      await Promise.all(files.slice(0, attachments.length).map((f, n) => this.env.MEDIA.put(`u/${owner}/${attachments[n]!.key}`, f.bytes, { httpMetadata: { contentType: f.mime } })));
    } catch {
      if (this.#live && !uploading.signal.aborted) { this.#failMessage(id); this.#store.run("DELETE FROM jobs WHERE id = ?", job); }
      throw new ApiError("unavailable", "The files could not be saved. Try again.");
    } finally {
      this.#runs.delete(job);
    }
    if (!this.#live || uploading.signal.aborted && !this.#consent) {
      if (!this.#live) await this.env.MEDIA.delete(attachments.map((a) => `u/${owner}/${a.key}`)); // deleted while uploading
      else { this.#failMessage(id); this.#store.run("DELETE FROM jobs WHERE id = ?", job); }
      throw new ApiError("unauthorized", "Please sign in again.");
    }
    this.#store.run("UPDATE jobs SET state = 'queued' WHERE id = ?", job);
    this.#tick();
    return new Accepted({ message: this.#toMessage(this.#message(id)!) });
  }

  #failMessage(id: string, why = "That did not go through on my side. Please send it again.") {
    const reply = this.#store.get("SELECT * FROM messages WHERE reply_to = ?", id);
    const saved = reply && this.#store.get("SELECT COUNT(*) AS n FROM receipts WHERE message_id = ? AND undone = 0", reply.id)?.n > 0;
    this.#store.tx(() => {
      this.#touchMessage(id, { status: "error" });
      if (reply) this.#touchMessage(reply.id, { status: "error", activity: null, text: saved ? "I saved what you see below, but could not finish my answer. Send it again and I will pick up from there." : why });
    });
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
      this.#store.run("UPDATE jobs SET state = 'running' WHERE id = ?", job.id);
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
          if (kind === "plan") this.#touchData();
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
    const attachments = JSON.parse(user.attachments) as Attachment[], owner = this.#store.meta<string>("userId")!;
    const load = async (a: Attachment) => { const o = await this.env.MEDIA.get(`u/${owner}/${a.key}`); return o ? new Uint8Array(await o.arrayBuffer()) : null; };
    this.#touchMessage(id, { status: "working" });

    let transcript = user.transcript as string | null;
    const voice = attachments.filter((a) => a.kind === "audio");
    if (voice.length && transcript === null) {
      activity("Listening");
      const parts: string[] = [];
      for (const a of voice) { const bytes = await load(a); if (bytes) parts.push(await this.#transcribe(bytes, signal).catch((e: Error) => { console.error("transcription", e.message.slice(0, 120)); throw new ShownError("I could not listen to that recording. Send it again, or type it for me."); })); }
      if (!alive()) throw new Error("ended");
      transcript = parts.join(" ").trim();
      this.#touchMessage(id, { transcript });
    }
    const said = [user.text, transcript].filter(Boolean).join("\n");
    const images: Image[] = [];
    for (const a of attachments.filter((x) => x.kind === "photo")) { const data = await load(a); if (data) images.push({ data, mediaType: a.mime, key: a.key }); }
    const finish = (text: string) => this.#store.tx(() => {
      this.#touchMessage(reply.id, { text: tidy(text), status: "done", activity: null });
      this.#touchMessage(id, { status: "done" });
    });
    if (!said && !images.length) return finish("I could not hear anything in that recording. Could you say it again?");

    const ctx: RunCtx = { userMessageId: id, replyId: reply.id, attempt: user.attempt, photoKeys: images.map((i) => i.key), alive };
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
    const recent = this.#store.all("SELECT * FROM messages WHERE seq < ? AND status <> 'error' AND (text <> '' OR transcript IS NOT NULL) ORDER BY seq DESC LIMIT 12", user.seq).reverse();
    const saved = this.#store.all("SELECT * FROM receipts WHERE user_message_id = ? ORDER BY sort", id);
    const prompt = [
      factsText(this.#journal),
      recent.length ? `## Conversation so far\n${recent.map((r) => `${r.role === "user" ? "User" : "You"}: ${[r.text, r.transcript].filter(Boolean).join("\n").slice(0, 800)}`).join("\n")}` : "",
      saved.length ? `## Already saved from this message, do not save again\n${saved.map((r) => `- ${r.title}${r.detail ? `, ${r.detail}` : ""}${r.undone ? " (undone by the user)" : ""}`).join("\n")}` : "",
      `## The user's message now${user.about ? ` (asked while looking at: ${user.about})` : ""}\n${said || "(photos only)"}`,
    ].filter(Boolean).join("\n\n");
    const text = await runAgent({
      env: this.env, system: onboarding ? `${MIRROR}\n\n${ONBOARDING}` : MIRROR, prompt, images, tools, signal, maxSteps: 14, bridge: this.#bridgeOpener(), onActivity: activity,
    });
    if (!alive()) throw new Error("ended");
    if (!text && !this.#store.get("SELECT id FROM receipts WHERE message_id = ?", reply.id)) throw new Error("empty answer");
    finish(text || "Done.");
    this.#replanAhead(id);
  }

  /** A new or ended constraint also concerns tomorrow if it is planned already, so that plan is made again around it. */
  #replanAhead(userMessageId: string) {
    const tomorrow = addDays(this.#journal.today, 1), j = this.#journal;
    const changed = this.#store.all("SELECT changes FROM receipts WHERE user_message_id = ? AND undone = 0", userMessageId).some((r) => (JSON.parse(r.changes) as { table: string }[]).some((c) => c.table === "constraints"));
    if (changed && j.items(tomorrow).some((i) => i.status === "open") && !j.shapedByUser(tomorrow)) this.#enqueuePlan(tomorrow);
  }

  async #transcribe(bytes: Uint8Array, signal: AbortSignal): Promise<string> {
    if (!this.env.AI) throw new Error("no speech model");
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const run = this.env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: btoa(bin) }) as Promise<{ text?: string }>;
    // The binding takes no signal, so the wait is limited here.
    const limit = new Promise<never>((_, no) => { AbortSignal.any([signal, AbortSignal.timeout(60_000)]).addEventListener("abort", () => no(new Error("transcription timeout"))); });
    return (await Promise.race([run, limit])).text?.trim() ?? "";
  }

  async #consult(area: string, question: string, signal: AbortSignal) {
    const s = specialist(area);
    const text = await runAgent({
      env: this.env, system: `${s.role}\n\n${SPECIALIST}\n\n${s.knowledge}`, prompt: `${factsText(this.#journal)}\n\n## Question from Mirror\n${question}`,
      tools: readTools(this.#journal), signal: AbortSignal.any([signal, AbortSignal.timeout(SPECIALIST_TIMEOUT)]), maxSteps: 6, bridge: this.#bridgeOpener(),
    }).catch((e: Error) => { console.error("specialist", area, e.message.slice(0, 120)); return ""; });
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

  /** At most three tries a day and date, and one open job for it. */
  #enqueuePlan(date: string, delay = 0) {
    if (this.#used(date, "plan") >= PLAN_TRIES || this.#store.get("SELECT id FROM jobs WHERE kind = 'plan' AND ref = ?", date)) return;
    this.#store.run("INSERT INTO jobs (id, kind, ref, state, run_at, created_at) VALUES (?, 'plan', ?, 'queued', ?, ?)", newId("j"), date, Date.now() + delay, Date.now());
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
    this.#use(date, "plan");
    this.#touchData();
    const alive = () => this.#live && !signal.aborted;
    const facts = () => factsText(this.#journal, { planFor: date });
    const p = plannerTools(this.#journal, date, alive, facts);
    const said = this.#store.all("SELECT text, transcript FROM messages WHERE role = 'user' AND status = 'done' ORDER BY seq DESC LIMIT 8").reverse().map((r) => `- ${[r.text, r.transcript].filter(Boolean).join(" ").slice(0, 300)}`);
    await runAgent({
      env: this.env, system: `${PLANNER}\n\n# Evidence notes\n\n${ALL_KNOWLEDGE}`,
      prompt: `${facts()}\n\n## What the user said lately\n${said.join("\n") || "- nothing"}\n\nPlan ${weekdayOf(date)} ${date}${date === this.#journal.today ? `, from now (${this.#journal.now}) on` : ""}.`,
      tools: p.tools, signal, maxSteps: 8, bridge: this.#bridgeOpener(),
    });
    if (!p.published()) throw new Error("no plan was published");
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
        await whoopRevoke(this.env, s);
        whoopForget(s);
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
      const access = await whoopExchange(this.env, this.#store, code, redirectUri);
      if (!this.#store.secret("whoop.refresh")) return false;
      this.ctx.waitUntil(this.#whoopJob(access));
      return true;
    } catch {
      return false;
    }
  }

  // One sync at a time: two refreshes at once would burn the rotating token.
  #whoopJob(access?: string) {
    this.#whoopBusy ??= whoopSync(this.env, this.#store, () => this.#live && this.#store.secret("whoop.refresh") !== null, access)
      .then(() => { if (this.#live) this.#touchData(); })
      .catch((e: Error) => {
        if (e instanceof WhoopRevoked && this.#live) this.#store.setSecret("whoop.refresh", null);
        console.error("WHOOP sync failed:", e.name);
      })
      .finally(() => { this.#whoopBusy = null; void this.#arm(); });
    return this.#whoopBusy;
  }
}
