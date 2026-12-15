// One Home agent per user. Its SQLite holds the journal (meals, sets, weights, sleep), the chat, coach memory and settings.
import { Agent, callable } from "agents";
import journalSchema from "./core/schema.sql?raw";
import { durableDb, type Db, type Row } from "./core/db.ts";
import { buildProfile, headlines } from "./core/profile.ts";
import { defaultSettings, type Settings } from "./core/settings.ts";
import { briefText, checkOutlook, type OutlookState } from "./jobs.ts";
import { journalDate, localParts } from "./core/time.ts";
import { COACH_TITLES, runCoach, type BridgeHost, type RunOutput } from "./coaches/run.ts";
import { coachTools, describeTool } from "./coaches/tools.ts";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { defaultModel, type ModelChoice, type ModelEnv } from "./coaches/models.ts";
import type { CoachNote, CoachSlug, Task, TaskInput, ToolHost } from "./coaches/tools.ts";
import { indexMemory, RAG_SCHEMA, searchMemory } from "./rag.ts";
import { exchangeCode, loginUrl, sleepNeedBreakdown, syncWhoop, verifyWebhook, type TokenStore } from "./whoop.ts";

export type Attachment = { kind: "photo" | "audio"; key: string; mime: string; durationSec?: number };
export type Step = { id: string; label: string; state: "running" | "done" | "error"; detail?: string };
export type Message = {
  seq: number; id: string; role: "user" | "coach" | "system"; coach: string | null; text: string; transcript: string | null;
  attachments: Attachment[]; status: "queued" | "processing" | "done" | "error"; steps: Step[]; replyTo: string | null; createdAt: string;
};

/** Pushed to every open app, so the chat and the Me tab update without polling. */
export type HomeState = { lastMessageSeq: number; profileVersion: number; chatVersion: number };

/** What the app sends: text, an optional /coach, and photos or voice notes as base64. */
export type Incoming = { id?: string; text?: string; coach?: string | null; attachments?: { kind: "photo" | "audio"; mime: string; data: string }[] };

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/webp": "webp", "audio/mp4": "m4a", "audio/m4a": "m4a", "audio/webm": "webm", "audio/mpeg": "mp3" };

const APP_TABLES = `
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memory (coach TEXT NOT NULL, path TEXT NOT NULL, content TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (coach, path));
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, coach TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, target TEXT, why TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'missed')), note TEXT, sort INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tasks_date ON tasks (date);
CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, role TEXT NOT NULL, coach TEXT, text TEXT NOT NULL DEFAULT '',
  transcript TEXT, attachments TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]', reply_to TEXT, created_at TEXT NOT NULL
);
`;

const toMessage = (r: Row): Message => ({
  seq: r.seq, id: r.id, role: r.role, coach: r.coach ?? null, text: r.text, transcript: r.transcript ?? null,
  attachments: JSON.parse(r.attachments), status: r.status, steps: JSON.parse(r.steps), replyTo: r.reply_to ?? null, createdAt: r.created_at,
});

const prevOrNext = (d: string, days: number) => new Date(Date.parse(`${d}T12:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

export class Home extends Agent<Env, HomeState> {
  initialState: HomeState = { lastMessageSeq: 0, profileVersion: 0, chatVersion: 0 };
  #db: Db | null = null;

  get db(): Db {
    if (!this.#db) {
      this.#db = durableDb(this.ctx.storage.sql);
      this.#db.exec(journalSchema);
      this.#db.exec(APP_TABLES);
      this.#db.exec(RAG_SCHEMA);
    }
    return this.#db;
  }

  // ---------------------------------------------------------------- key-value and memory

  kvGet<T>(key: string): T | null {
    const r = this.db.prepare("SELECT value FROM kv WHERE key = ?").get(key);
    return r ? (JSON.parse(r.value) as T) : null;
  }
  kvSet(key: string, value: unknown) {
    this.db.prepare("INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
      .run(key, JSON.stringify(value), new Date().toISOString());
  }
  get settings(): Settings {
    return { ...defaultSettings(), ...(this.kvGet<Partial<Settings>>("settings") ?? {}) };
  }

  memoryRead(coach: string, path: string): string | null {
    return this.db.prepare("SELECT content FROM memory WHERE coach = ? AND path = ?").get(coach, path)?.content ?? null;
  }
  memoryWrite(coach: string, path: string, content: string) {
    this.db.prepare("INSERT INTO memory (coach, path, content, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(coach, path) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at")
      .run(coach, path, content, new Date().toISOString());
  }

  memoryList(coach: string): string[] {
    return this.db.prepare("SELECT path FROM memory WHERE coach = ? ORDER BY path").all(coach).map((r) => r.path as string);
  }

  /** The tools' view of this agent. */
  get toolHost(): ToolHost {
    return {
      db: this.db,
      memoryRead: (c, p) => this.memoryRead(c, p),
      memoryWrite: (c, p, t) => this.memoryWrite(c, p, t),
      memoryList: (c) => this.memoryList(c),
      setGoal: (g) => this.kvSet("goal", g),
      setSummary: (text) => this.kvSet("summary", { text, at: new Date().toISOString() }),
      setTasks: (coach, date, tasks) => this.setTasks(coach, date, tasks),
      markTask: (id, status, note) => this.markTask(id, status, note),
      searchMemory: this.ai ? (q, o) => searchMemory(this.db, this.ai!, q, o) : null,
    };
  }

  // ---------------------------------------------------------------- day tasks (set and ticked only by coaches)

  setTasks(coach: string, date: string, tasks: TaskInput[]): Task[] {
    const now = new Date().toISOString();
    this.db.prepare("DELETE FROM tasks WHERE coach = ? AND date = ? AND status = 'open'").run(coach, date);
    const base = (this.db.prepare("SELECT COALESCE(MAX(sort), -1) AS m FROM tasks WHERE date = ?").get(date)?.m ?? -1) as number;
    tasks.forEach((t, i) => this.db.prepare("INSERT INTO tasks (date, coach, kind, title, target, why, sort, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(date, coach, t.kind, t.title, t.target, t.why ?? "", base + 1 + i, now));
    this.touchProfile();
    return this.tasksBetween(date, date).filter((t) => t.coach === coach);
  }

  markTask(id: number, status: Task["status"], note: string | null): Task | null {
    const r = this.db.prepare("UPDATE tasks SET status = ?, note = ?, updated_at = ? WHERE id = ? RETURNING *").get(status, note, new Date().toISOString(), id);
    if (r) this.touchProfile();
    return (r as Task | undefined) ?? null;
  }

  tasksBetween(from: string, to: string): Task[] {
    return this.db.prepare("SELECT * FROM tasks WHERE date BETWEEN ? AND ? ORDER BY date, sort, id").all(from, to) as Task[];
  }

  /** Tasks for a date range (the calendar and Today). */
  @callable()
  getTasks(from: string, to: string) {
    return this.tasksBetween(from, to);
  }

  /** The first day the coaches planned; the calendar treats earlier days as before the plan, not as failures. */
  @callable()
  firstPlanDate(): string | null {
    return (this.db.prepare("SELECT MIN(date) AS d FROM tasks").get()?.d as string | null) ?? null;
  }

  /** Morning: each coach closes yesterday's open tasks from the journal, then sets today's from last night's sleep and recovery. */
  async planDay(date = journalDate(this.settings.timezone)) {
    if (this.#planning) return false;
    this.#planning = true;
    try {
      const yesterday = new Date(new Date(`${date}T12:00:00Z`).getTime() - 864e5).toISOString().slice(0, 10);
      const st = this.settings;
      const now = localParts(st.timezone);
      const context = [
        `Now: ${now.weekday} ${now.date} ${now.time} (${st.timezone}). Journal date: ${date}.`,
        `Settings: plan ${st.plan.kcal} kcal / ${st.plan.proteinG} g protein, height ${st.heightCm} cm, age ${st.age}.`,
        `Goal: ${JSON.stringify(this.kvGet("goal"))}`,
      ].join("\n");
      const base = { host: this.toolHost, env: this.env as unknown as ModelEnv, model: this.model, journalDate: date, context, bridge: this.bridge };
      const ask = (c: CoachSlug) => `Plan the user's day ${date}.
1. Close ${yesterday}: read its open tasks (query_journal: SELECT * FROM tasks WHERE date = '${yesterday}' AND coach = '${c}' AND status = 'open') and mark each done or missed from the journal (mark_task with a short note). Skip if none.
2. Read last night (health_daily for ${date}: recovery, hrv_ms, rhr, sleep_min, sleep_need_min, bedtime), the last 7 days, yesterday's ${c === "gym" ? "training, strain and steps" : "intake and weight"}, and your next.md / ${c === "gym" ? "program.md" : "targets.md"}.
3. Call set_day_tasks for ${date} with 1–3 tasks. ${c === "gym" ? "You own training, steps and sleep/recovery (bedtime target when sleep was short or late)." : "You own food: kcal and protein for the day, and one food habit only if the data shows a real gap."} Size them to last night: short sleep or low recovery → lighter, never punishment.
4. Make sure next.md agrees with the tasks. Reply with one dry line.`;
      const results = await Promise.allSettled((["gym", "food"] as CoachSlug[]).map((c) => runCoach({ ...base, coach: c, prompt: ask(c) })));
      for (const r of results) if (r.status === "rejected") console.error("planDay", String(r.reason).slice(0, 200));
      // Planned means both coaches finished; otherwise a later attempt retries.
      if (results.some((r) => r.status === "rejected")) return false;
      // The orchestrator turns the night and the tasks into the one-line state the user sees first.
      await this.planHeadline(date);
      this.kvSet("plan.date", date);
      this.touchProfile();
      return true;
    } finally {
      this.#planning = false;
    }
  }
  #planning = false;

  /** Past days with tasks still open (e.g. a bedtime only last night's sleep can confirm) are closed once the data is in. */
  async closeOpenDays(today: string) {
    const open = this.db.prepare("SELECT DISTINCT date FROM tasks WHERE status = 'open' AND date < ? ORDER BY date").all(today).map((r) => r.date as string);
    const night = this.db.prepare("SELECT 1 FROM health_daily WHERE date = ? AND sleep_min IS NOT NULL").get(today);
    for (const date of open) {
      // Once per day and only after last night's sleep arrived; a day older than a week is closed with what is known.
      const old = Date.parse(today) - Date.parse(date) > 7 * 864e5;
      if (this.kvGet<string>(`closed.${date}`) === today || (!night && !old)) continue;
      this.kvSet(`closed.${date}`, today);
      const st = this.settings, now = localParts(st.timezone);
      const base = { host: this.toolHost, env: this.env as unknown as ModelEnv, model: this.model, journalDate: today, context: `Now: ${now.weekday} ${now.date} ${now.time}. Journal date: ${today}.`, bridge: this.bridge };
      await Promise.allSettled((["gym", "food"] as CoachSlug[]).map((c) => runCoach({ ...base, coach: c, prompt: `Close ${date}: read its open tasks (SELECT * FROM tasks WHERE date = '${date}' AND coach = '${c}' AND status = 'open'). The night after it is health_daily for ${prevOrNext(date, 1)} (bedtime, sleep_min). Mark each task done or missed from the journal with mark_task and a short note, numbers first. Do not change other days. Reply with one dry line.` })));
    }
  }

  /** The orchestrator turns last night and the coaches' tasks into the day's decision: the headline the user sees first, kept until tomorrow. */
  async planHeadline(date: string) {
    const night = this.db.prepare("SELECT recovery, sleep_min, sleep_need_min, bedtime FROM health_daily WHERE date = ? ORDER BY source = 'whoop' DESC LIMIT 1").get(date);
    const tasks = this.tasksBetween(date, date).map((t) => `- ${t.title}${t.target ? ` (${t.target})` : ""}: ${t.why}`).join("\n");
    const st = this.settings, now = localParts(st.timezone);
    const context = `Now: ${now.weekday} ${now.date} ${now.time}. Journal date: ${date}.`;
    const facts = night ? `Recovery ${night.recovery ?? "?"}%, slept ${night.sleep_min ?? "?"} min of ${night.sleep_need_min ?? "?"} needed, in bed at ${night.bedtime ?? "?"}.` : "No sleep data for last night.";
    const head = await runCoach({
      host: this.toolHost, env: this.env as unknown as ModelEnv, model: this.model, journalDate: date, context, bridge: this.bridge, coach: "orchestrator",
      prompt: `Write today's headline for the app. Last night: ${facts}\nThe coaches' tasks for today:\n${tasks || "(none)"}\n\nReply with exactly two lines, no quotes, no tools.\nLine 1, the headline: the day's decision these tasks add up to, under 40 characters, plain words, no numbers. Lead with the training call (train, train light, skip lifting, rest), then at most one more action (e.g. "Skip lifting today. Get to bed early.", "Train hard today", "Light session, then sleep early").\nLine 2, the reason: one plain sentence under 80 characters about the body's state that explains the decision, no numbers, no times, and do not repeat the actions from line 1 (e.g. "You recovered well, but you were well short on sleep.").`,
    }).catch((e) => { console.error("planHeadline", String(e).slice(0, 200)); return null; });
    const clean = (l: string | undefined) => l?.replace(/^(line \d:\s*|headline:\s*|reason:\s*)/i, "").replace(/^["'*\s]+|["'*\s]+$/g, "").trim() || null;
    const lines = (head?.text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
    const text = clean(lines[0])?.slice(0, 60) ?? null;
    if (text) this.kvSet("dayline", { date, text, why: clean(lines[1])?.slice(0, 140) ?? null });
    this.touchProfile();
    return text ?? null;
  }

  /** Tells open apps that the journal changed, so they refetch the profile. */
  touchProfile() {
    this.setState({ ...this.state, profileVersion: this.state.profileVersion + 1 });
  }

  // ---------------------------------------------------------------- WHOOP

  get whoopToken(): TokenStore {
    return { get: () => this.kvGet<string>("whoop.refresh"), set: (t) => this.kvSet("whoop.refresh", t) };
  }

  async onStart() {
    // Webhooks bring sleep and recovery within a minute once deployed; this hourly pull is the safety net and covers day strain.
    await this.scheduleEvery(3600, "whoopJob");
    await this.scheduleEvery(300, "tick");
    await this.scheduleEvery(3600, "indexJob");
  }

  /** Workers AI, when the binding is configured (it needs a Cloudflare login even in local dev). */
  get ai(): Ai | null {
    return (this.env as unknown as { AI?: Ai }).AI ?? null;
  }

  /** Keeps the memory search index up to date; also runs after every chat message. */
  async indexJob() {
    if (!this.ai) return 0;
    try {
      const n = await indexMemory(this.db, this.ai);
      if (n) console.log(`rag indexed ${n} chunks`);
      return n;
    } catch (e) {
      console.error("rag index", (e as Error).message);
      return -1;
    }
  }

  @callable()
  async searchHistory(query: string) {
    if (!this.ai) throw new Error("Memory search needs Workers AI (log in to Cloudflare).");
    return searchMemory(this.db, this.ai, query, { k: 8 });
  }

  /** Every 5 minutes: send the morning brief once the user's local morning time has passed. */
  async tick() {
    // The test and demo copies never plan on their own: that would spend coach runs every morning.
    if (this.name === "test" || this.name === "demo" || this.#morning) return;
    // Coach runs take minutes; an alarm handler must return at once, so the work is detached and guarded by a flag.
    this.#morning = true;
    this.ctx.waitUntil(this.morning().catch((e) => console.error("morning", String(e).slice(0, 200))).finally(() => { this.#morning = false; }));
  }
  #morning = false;

  /** At most three planning attempts a day, 20 minutes apart, so a failing run cannot loop. */
  mayPlan(today: string) {
    const t = this.kvGet<{ date: string; n: number; at: number }>("plan.tries");
    const n = t?.date === today ? t.n : 0;
    if (n >= 3 || (n > 0 && Date.now() - t!.at < 20 * 60_000)) return false;
    this.kvSet("plan.tries", { date: today, n: n + 1, at: Date.now() });
    return true;
  }

  async morning() {
    const st = this.settings;
    const today = journalDate(st.timezone);
    const now = localParts(st.timezone).time;
    if (now < st.morningTime) return;
    if (this.kvGet<string>("plan.date") !== today) {
      // Plan from last night's sleep: with WHOOP connected, wait for the night to sync (pull it now), up to 10:00.
      const hasNight = () => Boolean(this.db.prepare("SELECT 1 FROM health_daily WHERE date = ? AND sleep_min IS NOT NULL").get(today));
      if (this.kvGet<string>("whoop.refresh") && !hasNight() && now < "10:00") {
        await this.whoopJob();
        if (!hasNight()) return;
      }
      if (!this.mayPlan(today)) return;
      const night = hasNight();
      if (!(await this.planDay(today))) return;
      if (night) this.kvSet("plan.night", today);
    } else if (this.kvGet<string>("plan.night") !== today && this.db.prepare("SELECT 1 FROM health_daily WHERE date = ? AND sleep_min IS NOT NULL").get(today)) {
      // The plan was made before last night's sleep synced: redo it once with the real night, and say so.
      if (!this.mayPlan(today)) return;
      if (!(await this.planDay(today))) return;
      this.kvSet("plan.night", today);
      if (this.kvGet<string>("brief.date") === today) this.postMessage(this.planMessage(today, "Plan updated now that last night's sleep is in."));
    }
    await this.closeOpenDays(today);
    if (this.kvGet<string>("brief.date") === today) return;
    this.kvSet("brief.date", today);
    // The morning message repeats the coaches' plan, so the chat and Today say the same thing.
    this.postMessage(this.planMessage(today));
  }

  /** The day's decision and tasks as a chat message, so the chat and Today say the same thing. */
  planMessage(today: string, lead?: string) {
    const dayline = this.kvGet<{ date: string; text: string; why?: string | null }>("dayline");
    const tasks = this.tasksBetween(today, today);
    if (dayline?.date !== today || !tasks.length) return briefText(this.getProfile());
    return [lead ?? null, `**${dayline.text}**`, dayline.why ?? null, ...tasks.map((t) => `· ${t.title}${t.target ? ` · ${t.target}` : ""}${t.status === "done" ? " ✓" : ""}`)].filter(Boolean).join("\n");
  }

  /** After the journal changes: tell the user if the 6-month outlook moved, either way. */
  outlookCheck() {
    const { text, state } = checkOutlook(this.getProfile(), this.kvGet<OutlookState>("outlook") ?? {}, this.settings.plan.kcal);
    this.kvSet("outlook", state);
    if (text) this.postMessage(text);
  }

  /** A message from the app itself (orchestrator voice), shown in the chat. */
  postMessage(text: string, coach = "orchestrator", replyTo: string | null = null, status: Message["status"] = "done") {
    const id = crypto.randomUUID();
    this.db.prepare("INSERT INTO messages (id, role, coach, text, status, reply_to, created_at) VALUES (?, 'coach', ?, ?, ?, ?, ?)")
      .run(id, coach, text, status, replyTo, new Date().toISOString());
    this.chatChanged();
    return id;
  }

  updateMessage(id: string, patch: Partial<Pick<Message, "text" | "status" | "steps" | "transcript" | "coach">>) {
    for (const [k, v] of Object.entries(patch)) {
      this.db.prepare(`UPDATE messages SET ${k} = ? WHERE id = ?`).run(k === "steps" ? JSON.stringify(v) : (v as string | null), id);
    }
    this.chatChanged();
  }

  chatChanged() {
    const seq = (this.db.prepare("SELECT MAX(seq) AS s FROM messages").get()?.s ?? 0) as number;
    this.setState({ ...this.state, lastMessageSeq: seq, chatVersion: this.state.chatVersion + 1 });
  }

  // ---------------------------------------------------------------- the chat pipeline

  /** Stores the message and its files, then works on it in the background so the app gets an answer at once. */
  @callable()
  async sendMessage(inc: Incoming) {
    const id = inc.id ?? crypto.randomUUID();
    const existing = this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id);
    if (existing) return toMessage(existing); // the app may retry the same message
    const date = journalDate(this.settings.timezone);
    const attachments: Attachment[] = [];
    for (const [n, a] of (inc.attachments ?? []).entries()) {
      const key = `media/inbox/${date}/${id}-${n + 1}.${EXT[a.mime] ?? (a.kind === "photo" ? "jpg" : "m4a")}`;
      await this.env.MEDIA.put(key, Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0)), { httpMetadata: { contentType: a.mime } });
      attachments.push({ kind: a.kind, key, mime: a.mime });
    }
    this.db.prepare("INSERT INTO messages (id, role, coach, text, attachments, status, created_at) VALUES (?, 'user', ?, ?, ?, 'processing', ?)")
      .run(id, inc.coach ?? null, (inc.text ?? "").trim(), JSON.stringify(attachments), new Date().toISOString());
    const replyId = this.postMessage("", "orchestrator", id, "processing");
    await this.queue("processMessage", { id, replyId, date });
    return toMessage(this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id)!);
  }

  /** Runs whose tools are open to the local Claude CLI bridge, by run id. */
  #bridgeRuns = new Map<string, { coach: CoachSlug; journalDate: string; out: RunOutput; onStep?: (label: string) => ((ok: boolean) => void) | void }>();

  /** Set only in local development (CLAUDE_BRIDGE_URL in .dev.vars). */
  get bridge(): BridgeHost | undefined {
    const url = (this.env as unknown as { CLAUDE_BRIDGE_URL?: string }).CLAUDE_BRIDGE_URL;
    const origin = (this.env as unknown as { APP_ORIGIN?: string }).APP_ORIGIN;
    if (!url || !origin || !this.env.IMPORT_TOKEN) return undefined;
    return {
      url,
      open: (run) => {
        const id = crypto.randomUUID();
        this.#bridgeRuns.set(id, run);
        return { mcpUrl: `${origin}/agents/home/${this.name}/mcp/${id}`, token: this.env.IMPORT_TOKEN, close: () => this.#bridgeRuns.delete(id) };
      },
    };
  }

  /** The same tools as the API path, served over MCP to the local Claude CLI for one run. */
  async bridgeMcp(request: Request, runId: string, route: string) {
    const run = this.#bridgeRuns.get(runId);
    if (!run) return new Response("run not found", { status: 404 });
    const tools = coachTools(this.toolHost, run.coach, run.journalDate, run.out) as unknown as Record<string, { description?: string; inputSchema: any; execute?: (input: any, opts: any) => Promise<unknown> }>;
    const handler = createMcpHandler(() => {
      const server = new McpServer({ name: "mirror-mode", version: "1.0.0" });
      for (const [name, t] of Object.entries(tools)) {
        server.registerTool(name, { description: t.description, inputSchema: t.inputSchema }, async (input: any) => {
          const label = describeTool(name, input);
          const settle = label ? run.onStep?.(label) : undefined;
          const result = await t.execute!(input, { toolCallId: crypto.randomUUID(), messages: [] });
          // The chat shows "✓ Meal logged" only when the write really succeeded.
          settle?.(!(result && typeof result === "object" && "error" in result));
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        });
      }
      return server;
    }, { route });
    return handler(request, this.env, { waitUntil: (p: Promise<unknown>) => this.ctx.waitUntil(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext);
  }

  get model(): ModelChoice {
    return this.kvGet<ModelChoice>("model") ?? defaultModel;
  }

  async processMessage({ id, replyId, date }: { id: string; replyId: string; date: string }) {
    const user = toMessage(this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id)!);
    const steps: Step[] = [];
    const save = () => this.updateMessage(replyId, { steps });
    const start = (label: string, detail?: string) => {
      for (const s of steps) if (s.state === "running") s.state = "done";
      steps.push({ id: crypto.randomUUID(), label, state: "running", detail });
      save();
      return steps.at(-1)!;
    };
    const finish = (text: string, status: Message["status"] = "done") => {
      for (const s of steps) if (s.state === "running") s.state = status === "error" ? "error" : "done";
      this.updateMessage(replyId, { text, status, steps });
      this.updateMessage(id, { status });
    };

    try {
      const slash = /^\/\s*([a-z0-9-]+)\s*([\s\S]*)$/i.exec(user.text);
      const coach = (slash?.[1]?.toLowerCase() ?? user.coach ?? "orchestrator") as CoachSlug;
      if (!(coach in COACH_TITLES)) return finish(`No coach /${coach}. Try /gym or /food.`, "error");
      this.updateMessage(replyId, { coach });
      const typed = slash ? slash[2] : user.text;
      let transcript = "";
      // Text and the voice transcript together are what the user said.
      if (user.attachments.some((a) => a.kind === "audio")) {
        if (!this.ai) return finish("Voice notes need Workers AI, which turns on after the Cloudflare login. Type it for now.", "error");
        start("Transcribing voice note");
        const parts: string[] = [];
        for (const a of user.attachments.filter((x) => x.kind === "audio")) {
          const obj = await this.env.MEDIA.get(a.key);
          if (!obj) continue;
          const bytes = new Uint8Array(await obj.arrayBuffer());
          let bin = "";
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          const r = (await this.ai.run("@cf/openai/whisper-large-v3-turbo", {
            audio: btoa(bin),
            initial_prompt: "Gym, bench press, RDL, kcal, protein, WHOOP, skyr. Ukrainian or English.",
          })) as { text?: string };
          if (r.text?.trim()) parts.push(r.text.trim());
        }
        transcript = parts.join(" ");
        this.updateMessage(id, { transcript });
      }
      const body = [typed, transcript].filter(Boolean).join("\n");
      const images = [];
      for (const a of user.attachments.filter((x) => x.kind === "photo")) {
        const obj = await this.env.MEDIA.get(a.key);
        if (obj) images.push({ data: new Uint8Array(await obj.arrayBuffer()), mediaType: a.mime, key: a.key });
      }

      const st = this.settings;
      const now = localParts(st.timezone);
      const context = [
        `Now: ${now.weekday} ${now.date} ${now.time} (${st.timezone}). Journal date: ${date}. Message id: ${id}.`,
        `Settings: plan ${st.plan.kcal} kcal / ${st.plan.proteinG} g protein, height ${st.heightCm} cm, age ${st.age}.`,
        `Goal: ${JSON.stringify(this.kvGet("goal"))}`,
      ].join("\n");
      // Model keys are optional secrets, so they are not part of the generated Env type.
      const base = { host: this.toolHost, env: this.env as unknown as ModelEnv, model: this.model, journalDate: date, context, bridge: this.bridge };

      start(coach === "orchestrator" ? "Reading your message" : `Asking ${COACH_TITLES[coach]}`);
      const res = await runCoach({ ...base, coach, prompt: body || "(photos only)", images, onStep: (l) => { const st = start(l); return (ok: boolean) => { st.state = ok ? "done" : "error"; save(); }; } });
      if (res.wrote.size) this.touchProfile();
      if (!res.handoff) {
        finish(res.text);
        this.outlookCheck();
        void this.indexJob();
        return;
      }

      // Hand-offs: coaches update their memory in parallel; the reply is already readable meanwhile.
      this.updateMessage(replyId, { text: res.text });
      const task = res.handoff.goal
        ? "A new goal was set (see Goal in context). Rebuild your plan for it (gym: program.md with weekly split, sets, reps, loads, steps; food: targets.md with kcal, protein, pace to the target weight). Then update day/" + date + ".md and next.md."
        : `Read today's rows in the journal, update your day/${date}.md and next.md.`;
      const notes: CoachNote[] = [];
      await Promise.all(res.handoff.coaches.map(async (c) => {
        const s = start(`${COACH_TITLES[c]} updating memory`);
        try {
          const r = await runCoach({ ...base, coach: c, prompt: `Hand-off from the orchestrator for message ${id} (journal date ${date}). The user said:\n${body || "(photos only)"}\n\n${task}\nIf the other coach should react, use note_to_coach. Reply with one dry line.` });
          // Name the result by what really happened: notes written, or nothing to update.
          s.label = r.wrote.has("memory") ? `${COACH_TITLES[c]} notes updated` : `${COACH_TITLES[c]} had nothing to update`;
          s.state = "done"; s.detail = r.text.split("\n")[0].slice(0, 120); save();
          notes.push(...r.notes);
        } catch (e) {
          s.state = "error"; s.detail = (e as Error).message.slice(0, 120); save();
        }
      }));

      // Coach-to-coach notes, e.g. food tells gym about an over-plan week. The adjusted plan lands in the chat.
      for (const n of notes) {
        const s = start(`${COACH_TITLES[n.from]} → ${COACH_TITLES[n.to]}`, n.why.slice(0, 120));
        try {
          const r = await runCoach({ ...base, coach: n.to, prompt: `Note from the ${COACH_TITLES[n.from]} (journal date ${date}).\nWhy: ${n.why}\nAsk: ${n.ask}\n\nAdjust next.md so it stays comfortable, as your instructions say. Then write the message the user will read in the chat: at most 3 dry lines, numbers first, starting with what changed.` });
          s.state = "done"; save();
          this.postMessage(r.text, n.to);
        } catch (e) {
          s.state = "error"; s.detail = (e as Error).message.slice(0, 120); save();
        }
      }
      finish(res.text);
      this.touchProfile();
      this.outlookCheck();
      void this.indexJob();
    } catch (e) {
      finish(`Failed: ${(e as Error).message.slice(0, 200)}`, "error");
    }
  }

  async whoopJob() {
    try {
      const r = await syncWhoop(this.db, this.env, this.whoopToken);
      if (r) {
        this.kvSet("whoop.lastSync", { at: new Date().toISOString(), ...r });
        this.touchProfile();
      }
      return r;
    } catch (e) {
      console.error("whoop sync", (e as Error).message);
      return null;
    }
  }

  // ---------------------------------------------------------------- what the app calls

  @callable()
  getProfile() {
    // The summary describes one journal day; yesterday's sentence is not shown today.
    const saved = this.kvGet<{ text: string; at: string | null }>("summary");
    const tz = this.settings.timezone;
    const summary = saved?.at && journalDate(tz, new Date(saved.at)) === journalDate(tz) ? (saved as { text: string; at: string }) : null;
    const profile = buildProfile(this.db, this.settings, {
      goal: this.kvGet("goal"),
      summary,
      gymNext: headlines.lines(this.memoryRead("gym", "next.md"), 6),
      foodNext: headlines.lines(this.memoryRead("food", "next.md"), 3),
      mediaUrl: (key) => (key ? `/${key}` : null),
    });
    const dayline = this.kvGet<{ date: string; text: string; why?: string | null }>("dayline");
    profile.dayline = dayline?.date === profile.date ? dayline.text : null;
    profile.daylineWhy = dayline?.date === profile.date ? dayline.why ?? null : null;
    profile.wearables = { whoop: Boolean(this.kvGet<string>("whoop.refresh")), appleHealth: false };
    return profile;
  }

  @callable()
  getMessages(afterSeq = 0, limit = 100, beforeSeq = 0) {
    // beforeSeq pages back through older history for "Load older messages".
    if (beforeSeq) return this.db.prepare("SELECT * FROM (SELECT * FROM messages WHERE seq < ? ORDER BY seq DESC LIMIT ?) ORDER BY seq").all(beforeSeq, limit).map(toMessage);
    const rows = afterSeq
      ? this.db.prepare("SELECT * FROM messages WHERE seq > ? ORDER BY seq LIMIT ?").all(afterSeq, limit)
      : this.db.prepare("SELECT * FROM (SELECT * FROM messages ORDER BY seq DESC LIMIT ?) ORDER BY seq").all(limit);
    return rows.map(toMessage);
  }

  @callable()
  getSettings() {
    return this.settings;
  }

  // ---------------------------------------------------------------- one-time import from the laptop version

  /** Loads rows exported from the old laptop journal. Tables are cleared first, so the import can be repeated. */
  async onRequest(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const redirectUri = `${url.origin}${url.pathname.replace(/\/whoop\/(login|callback)$/, "/whoop/callback")}`;
    if (url.pathname.endsWith("/whoop/login")) {
      const state = crypto.randomUUID();
      this.kvSet("whoop.state", state);
      return Response.redirect(loginUrl(this.env, redirectUri, state), 302);
    }
    if (url.pathname.endsWith("/whoop/callback")) {
      if (!url.searchParams.get("state") || url.searchParams.get("state") !== this.kvGet<string>("whoop.state")) return new Response("WHOOP login state did not match; start again", { status: 400 });
      await exchangeCode(this.env, this.whoopToken, url.searchParams.get("code") ?? "", redirectUri);
      const r = await this.whoopJob();
      return new Response(`WHOOP connected. Synced ${r?.days ?? 0} days. You can close this tab.`);
    }
    if (url.pathname.endsWith("/whoop/webhook") && request.method === "POST") {
      const raw = await request.text();
      const ok = await verifyWebhook(this.env.WHOOP_CLIENT_SECRET ?? "", request.headers.get("X-WHOOP-Signature-Timestamp"), request.headers.get("X-WHOOP-Signature"), raw);
      if (!ok) return new Response("bad signature", { status: 401 });
      // The payload only says something changed; pull the latest days a moment later.
      await this.schedule(30, "whoopJob");
      return new Response("ok");
    }
    if (url.pathname.endsWith("/whoop/sync") && request.method === "POST") {
      if (request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      return Response.json(await this.whoopJob());
    }
    const mcp = /\/mcp\/([0-9a-f-]{36})$/.exec(url.pathname);
    if (mcp) {
      if (!this.env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      return this.bridgeMcp(request, mcp[1], url.pathname);
    }
    if (url.pathname.endsWith("/send") && request.method === "POST") {
      // Scripted test messages (the app itself uses the sendMessage RPC).
      if (!this.env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      return Response.json(await this.sendMessage((await request.json()) as Incoming));
    }
    if (url.pathname.endsWith("/plan") && request.method === "POST") {
      // Runs the morning planning now (scripted tests; normally the 5-minute tick does it).
      if (!this.env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      const d = url.searchParams.get("date") ?? journalDate(this.settings.timezone);
      if (url.searchParams.get("only") === "headline") return Response.json({ dayline: await this.planHeadline(d) });
      await this.planDay(d);
      return Response.json({ summary: this.kvGet("summary"), tasks: this.tasksBetween(d, d) });
    }
    if (url.pathname.endsWith("/whoop/need") && request.method === "GET") {
      if (!this.env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      return Response.json(await sleepNeedBreakdown(this.env, this.whoopToken));
    }
    if (url.pathname.endsWith("/tasks") && request.method === "GET") {
      if (!this.env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      return Response.json(this.tasksBetween(url.searchParams.get("from") ?? "0000", url.searchParams.get("to") ?? "9999"));
    }
    if (url.pathname.endsWith("/profile") && request.method === "GET") {
      if (!this.env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      return Response.json(this.getProfile());
    }
    if (url.pathname.endsWith("/messages") && request.method === "GET") {
      if (!this.env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      return Response.json(this.getMessages(Number(url.searchParams.get("after") ?? 0)));
    }
    if (url.pathname.endsWith("/import") && request.method === "POST") {
      if (!this.env.IMPORT_TOKEN || request.headers.get("authorization") !== `Bearer ${this.env.IMPORT_TOKEN}`) return new Response("unauthorized", { status: 401 });
      const body = (await request.json()) as { tables: Record<string, Row[]>; kv?: Record<string, unknown>; memory?: { coach: string; path: string; content: string }[] };
      const counts: Record<string, number> = {};
      const tables = Object.keys(body.tables).filter((t) => /^[a-z_]+$/.test(t));
      // Children before parents (sets → workouts), then insert parents first.
      for (const table of [...tables].reverse()) this.db.prepare(`DELETE FROM ${table}`).run();
      for (const table of tables) {
        const rows = body.tables[table];
        for (const r of rows) {
          const cols = Object.keys(r);
          this.db.prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map((c) => r[c]));
        }
        counts[table] = rows.length;
      }
      for (const [k, v] of Object.entries(body.kv ?? {})) this.kvSet(k, v);
      for (const m of body.memory ?? []) this.memoryWrite(m.coach, m.path, m.content);
      this.touchProfile();
      return Response.json({ ok: true, counts, kv: Object.keys(body.kv ?? {}).length, memory: body.memory?.length ?? 0 });
    }
    return new Response("not found", { status: 404 });
  }
}
