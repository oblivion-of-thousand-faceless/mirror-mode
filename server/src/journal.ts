// All writes to a person's journal and plan. Each one is a transaction that stores the change, what was there before and the receipt.
import { ToolError } from "./agents/run.ts";
import { describeEntry } from "./core/screens.ts";
import { toEntry, type Kind, type Profile, type Snapshot } from "./core/snapshot.ts";
import { addDays, dayKey, isTime, journalDate, localParts } from "./core/time.ts";
import type { Area, PlanItem, Receipt, Source } from "./core/types.ts";
import type { Change, Row, Store } from "./store.ts";

/** The message a run works for. Receipts hang on the reply, repeats are recognised by the user's message. */
export type RunCtx = { userMessageId: string; replyId: string; attempt: number; photoKeys: string[]; alive(): boolean };

export const newId = (prefix: string) => `${prefix}_${Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "0123456789abcdefghijklmnopqrstuv"[b & 31]).join("")}`;
/** The house style has no long dashes, and models like them. */
export const tidy = (s: string) => s.replace(/\s*[\u2014\u2013]\s*(?=\D)/g, ", ").replace(/[\u2014\u2013]/g, "-").trim();
const shorten = (s: string, n: number) => { const t = tidy(s); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };

export const toReceipt = (r: Row): Receipt => ({ id: r.id, area: r.area, kind: r.kind, title: r.title, detail: r.detail, undoable: Boolean(r.undoable), undone: Boolean(r.undone), at: r.at });
export const toPlanItem = (r: Row): PlanItem => ({ id: r.id, date: r.date, area: r.area, title: r.title, target: r.target, why: r.why, when: r.at_time, isMain: Boolean(r.is_main), status: r.status, note: r.note });
export type Constraint = { id: string; text: string; area: Area; blocks: boolean; from: string; until: string };
export const MAX_ITEMS = 4;

export type PlanDraft = { headline: string; reason: string; items: { area: Area; title: string; target?: string; why?: string; when?: string; isMain?: boolean }[] };
export type PlanEdit = {
  date: string;
  set_status?: { id: string; status: PlanItem["status"]; note?: string }[];
  update?: { id: string; title?: string; target?: string; why?: string; when?: string; area?: Area }[];
  remove?: string[];
  add?: PlanDraft["items"];
  headline?: string; reason?: string;
  constraint?: { text: string; area: Area; blocksArea?: boolean; until: string };
  endConstraint?: string;
};

const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1));
function alike(a: string, b: string) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  return [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size) >= 0.5;
}
const canonical = (x: any): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

export class Journal {
  constructor(readonly store: Store, readonly timezone: () => string, readonly snapshot: (days: number) => Snapshot, private onMessage: (id: string) => void, private onData: () => void) {}

  get today() { return journalDate(this.timezone()); }
  get now() { return localParts(this.timezone()).time; }

  // ---------------------------------------------------------------- receipts

  /**
   * Runs one write for a message. `key` names what is being saved: the same thing from the same message is saved once,
   * also when the run was interrupted and repeated.
   */
  save(ctx: RunCtx, o: { tool: string; key: unknown; same?: { date: string; text: string | null }; area: Area; kind: string; undoable?: boolean; write: () => { title: string; detail: string | null; area?: Area } }) {
    if (!ctx.alive()) throw new ToolError("This run has ended.");
    const dedupe = `${o.tool}:${canonical(o.key)}`;
    const repeat = this.store.get("SELECT * FROM receipts WHERE user_message_id = ? AND dedupe = ?", ctx.userMessageId, dedupe) ?? (o.same ? this.#fromEarlierAttempt(ctx, o.tool, o.same) : undefined);
    if (repeat) return { alreadySaved: true, title: repeat.title, detail: repeat.detail };
    return this.store.tx(() => {
      const { result, changes } = this.store.record(o.write);
      const id = newId("r");
      const sort = (this.store.get("SELECT COUNT(*) AS n FROM receipts")?.n as number) + 1;
      this.store.insert("receipts", {
        id, message_id: ctx.replyId, user_message_id: ctx.userMessageId, attempt: ctx.attempt, tool: o.tool, dedupe, area: result.area ?? o.area, kind: o.kind, title: shorten(result.title, 120),
        detail: result.detail && shorten(result.detail, 240), undoable: o.undoable === false ? 0 : 1, undone: 0, changes: JSON.stringify(changes), at: new Date().toISOString(), sort,
      });
      this.onMessage(ctx.replyId);
      this.onData();
      return { saved: true, title: result.title, detail: result.detail };
    });
  }

  /** On a retry the model may word the same meal a little differently, so an exact key is not enough. */
  #fromEarlierAttempt(ctx: RunCtx, tool: string, same: { date: string; text: string | null }) {
    if (ctx.attempt < 2) return undefined;
    return this.store.all("SELECT * FROM receipts WHERE user_message_id = ? AND tool = ? AND attempt < ?", ctx.userMessageId, tool, ctx.attempt).find((r) => {
      const c = (JSON.parse(r.changes) as Change[]).find((x) => x.table === "entries");
      const e = c && this.store.row("entries", c.id);
      return e && e.date === same.date && (same.text === null || alike(r.title, same.text));
    });
  }

  /** "conflict" means something the receipt saved was edited later; nothing is touched then. */
  undo(id: string): Receipt | "missing" | "fixed" | "conflict" {
    const r = this.store.get("SELECT * FROM receipts WHERE id = ? AND deleted = 0", id);
    if (!r) return "missing";
    if (r.undone) return toReceipt(r);
    if (!r.undoable) return "fixed";
    return this.store.tx(() => {
      const changes = JSON.parse(r.changes) as Change[];
      if (!this.store.revert(changes)) return "conflict" as const;
      this.store.patch("receipts", id, { undone: 1 });
      this.onMessage(r.message_id);
      // Undoing a removal brings the first receipt back to life, and its message has to show that.
      for (const c of changes) if (c.table === "receipts" && c.before) this.onMessage(c.before.message_id);
      if (changes.some((c) => c.table === "plan_items" || c.table === "constraints")) this.store.bump("facts");
      this.onData();
      return toReceipt(this.store.row("receipts", id)!);
    });
  }

  // ---------------------------------------------------------------- entries

  get habits() { return this.store.all("SELECT id, title FROM habits WHERE deleted = 0") as { id: string; title: string }[]; }

  insertEntry(e: { area: Area; kind: Kind; date: string; time: string | null; data: object; source?: Source; photoKey?: string | null; messageId?: string | null; externalId?: string | null }) {
    const id = newId("e");
    this.store.insert("entries", {
      id, area: e.area, kind: e.kind, date: e.date, time: e.time, data: JSON.stringify(e.data), source: e.source ?? "chat", external_id: e.externalId ?? null,
      photo_key: e.photoKey ?? null, message_id: e.messageId ?? null, created_at: new Date().toISOString(),
    });
    return { id, ...describeEntry({ kind: e.kind, data: e.data }, this.habits) };
  }

  #chatEntry(id: string) {
    const r = this.store.get("SELECT * FROM entries WHERE id = ? AND deleted = 0", id);
    if (!r) throw new ToolError(`There is no entry ${id}. Use find_entries to get the right id.`);
    if (r.source !== "chat") throw new ToolError("This came from a sensor and cannot be changed here. The user can change it in the app that recorded it.");
    return toEntry(r);
  }

  correctEntry(ctx: RunCtx, input: { id: string; date?: string; time?: string }, clean: (kind: Kind, merged: object) => object, changes: Record<string, unknown>) {
    const e = this.#chatEntry(input.id);
    return this.save(ctx, {
      tool: "correct_entry", key: { ...input, changes }, area: e.area, kind: "corrected",
      write: () => {
        const data = clean(e.kind, { ...e.data, ...changes });
        this.store.patch("entries", e.id, { data: JSON.stringify(data), date: input.date ?? e.date, time: input.time ?? e.time });
        const d = describeEntry({ kind: e.kind, data }, this.habits);
        return { title: `Changed: ${d.title}`, detail: d.detail };
      },
    });
  }

  deleteEntry(ctx: RunCtx, id: string) {
    const e = this.#chatEntry(id);
    return this.save(ctx, {
      tool: "delete_entry", key: id, area: e.area, kind: "removed",
      write: () => {
        this.store.remove("entries", id);
        // The receipt that first saved it now shows as undone, so the chat never offers to undo it twice.
        for (const r of this.store.all("SELECT id, message_id, changes FROM receipts WHERE undone = 0 AND kind <> 'removed' AND changes LIKE ?", `%"id":"${id}"%`)) {
          if (!(JSON.parse(r.changes) as Change[]).every((c) => c.id === id)) continue;
          this.store.patch("receipts", r.id, { undone: 1 });
          this.onMessage(r.message_id);
        }
        return { title: `Removed: ${describeEntry(e, this.habits).title}`, detail: null };
      },
    });
  }

  // ---------------------------------------------------------------- plan

  items(date: string): PlanItem[] {
    return this.store.all("SELECT * FROM plan_items WHERE date = ? AND deleted = 0 ORDER BY sort, id", date).map(toPlanItem)
      .sort((a, b) => Number(b.isMain) - Number(a.isMain) || dayKey(a.when).localeCompare(dayKey(b.when)));
  }
  plan(date: string) { return this.store.get("SELECT * FROM plans WHERE id = ? AND deleted = 0", date) as { id: string; version: number; headline: string | null; reason: string | null; created_at: string } | undefined; }

  /** True when the user changed this plan in conversation after it was published, or built it themselves. */
  shapedByUser(date: string) {
    const p = this.plan(date);
    return Boolean(p) && p!.version !== this.store.meta<number>(`published:${date}`);
  }

  constraints(date: string, to = date): Constraint[] {
    return this.store.all("SELECT * FROM constraints WHERE deleted = 0 AND from_date <= ? AND until >= ? ORDER BY until, id", to, date)
      .map((r) => ({ id: r.id, text: r.text, area: r.area, blocks: Boolean(r.blocks), from: r.from_date, until: r.until }));
  }

  #checkWhen(date: string, when: string | undefined) {
    if (!when) return;
    if (!isTime(when)) throw new ToolError(`"${when}" is not a time; use HH:MM or null.`);
    const now = this.now;
    if (date === this.today && dayKey(when) < dayKey(now)) throw new ToolError(`${when} has already passed; it is ${now}. Use a later time or null.`);
    const p = this.store.doc<Profile>("profile");
    if (p?.wakeTime && p.wakeTime > "04:00" && when >= "04:00" && when < p.wakeTime) throw new ToolError(`They usually get up at ${p.wakeTime}; ${when} is too early.`);
  }

  #insertItem(date: string, i: PlanDraft["items"][number], sort: number) {
    this.store.insert("plan_items", {
      id: newId("p"), date, area: i.area, title: shorten(i.title, 60), target: i.target ? shorten(i.target, 40) : null, why: i.why ? shorten(i.why, 120) : null, at_time: i.when ?? null,
      is_main: i.isMain ? 1 : 0, status: "open", note: null, sort,
    });
  }

  /** Exactly one main item among those that still count. */
  #oneMain(date: string, prefer?: string) {
    const live = this.items(date).filter((i) => i.status !== "skipped");
    if (!live.length) return;
    const main = live.find((i) => i.id === prefer) ?? live.find((i) => i.isMain) ?? live.find((i) => i.status === "open") ?? live[0]!;
    for (const i of this.items(date)) if (i.isMain !== (i.id === main.id)) this.store.patch("plan_items", i.id, { is_main: i.id === main.id ? 1 : 0 });
  }

  /**
   * Publishes a whole day at once. Finished and skipped items stay. `seen` is the state the planner read: if the user said
   * something about the plan meanwhile, the old draft must not win.
   */
  publishPlan(date: string, draft: PlanDraft, seen: number) {
    if ((this.store.meta<number>("facts") ?? 0) !== seen) throw new ToolError("STALE");
    const kept = this.items(date).filter((i) => i.status !== "open");
    const room = MAX_ITEMS - kept.filter((i) => i.status === "done").length;
    if (draft.items.length > room) throw new ToolError(`Only ${room} items fit; ${kept.length} are already settled.`);
    if (draft.items.length + kept.length === 0) throw new ToolError("The plan is empty.");
    const blocked = this.constraints(date).filter((c) => c.blocks);
    for (const i of draft.items) {
      const c = blocked.find((b) => b.area === i.area);
      if (c) throw new ToolError(`"${i.title}" is not allowed: ${c.text}.`);
      this.#checkWhen(date, i.when);
    }
    this.store.tx(() => {
      for (const i of this.items(date)) if (i.status === "open") this.store.remove("plan_items", i.id);
      const mains = draft.items.filter((i) => i.isMain);
      const keptMain = kept.some((i) => i.isMain && i.status === "done");
      draft.items.forEach((i, n) => this.#insertItem(date, { ...i, isMain: !keptMain && i === (mains[0] ?? draft.items[0]) }, 100 + n));
      this.#oneMain(date);
      this.#setPlan(date, { headline: draft.headline, reason: draft.reason });
      this.store.setMeta(`published:${date}`, this.plan(date)!.version);
      this.store.bump("facts");
      this.onData();
    });
  }

  #setPlan(date: string, p: { headline?: string; reason?: string }) {
    const row = this.store.row("plans", date);
    const text = { ...(p.headline ? { headline: shorten(p.headline, 120) } : {}), ...(p.reason ? { reason: shorten(p.reason, 220) } : {}) };
    if (row) this.store.patch("plans", date, { ...text, version: row.version + 1, deleted: 0, created_at: new Date().toISOString() });
    else this.store.insert("plans", { id: date, version: 1, headline: null, reason: null, created_at: new Date().toISOString(), ...text });
  }

  changePlan(ctx: RunCtx, e: PlanEdit) {
    const item = (id: string) => {
      const r = this.store.get("SELECT * FROM plan_items WHERE id = ? AND deleted = 0", id);
      if (!r) throw new ToolError(`There is no plan item ${id}.`);
      return toPlanItem(r);
    };
    return this.save(ctx, {
      tool: "change_plan", key: e, area: e.constraint?.area ?? "focus", kind: "plan",
      write: () => {
        const said: string[] = [], touched = new Set<string>([e.date]);
        let area: Area | undefined = e.constraint?.area;
        for (const s of e.set_status ?? []) {
          const i = item(s.id);
          if (i.status === s.status) continue;
          this.store.patch("plan_items", s.id, { status: s.status, note: s.note ? shorten(s.note, 100) : null });
          said.push(s.status === "done" ? `${i.title}: done` : s.status === "skipped" ? `${i.title}: not today` : `${i.title}: open again`);
          area ??= i.area; touched.add(i.date);
        }
        for (const u of e.update ?? []) {
          const i = item(u.id);
          this.#checkWhen(i.date, u.when);
          this.store.patch("plan_items", u.id, {
            title: u.title ? shorten(u.title, 60) : i.title, target: u.target !== undefined ? shorten(u.target, 40) : i.target, why: u.why !== undefined ? shorten(u.why, 120) : i.why,
            at_time: u.when ?? i.when, area: u.area ?? i.area,
          });
          said.push(u.title && u.title !== i.title ? `${i.title} is now ${u.title}` : `${i.title} adjusted`);
          area ??= i.area; touched.add(i.date);
        }
        for (const id of e.remove ?? []) {
          const i = item(id);
          if (i.status === "done") throw new ToolError(`"${i.title}" is already done and stays.`);
          this.store.remove("plan_items", id);
          said.push(`${i.title} removed`);
          area ??= i.area; touched.add(i.date);
        }
        if (e.endConstraint) {
          const c = this.store.get("SELECT * FROM constraints WHERE id = ? AND deleted = 0", e.endConstraint);
          if (!c) throw new ToolError(`There is no constraint ${e.endConstraint}.`);
          this.store.remove("constraints", c.id);
          said.push(`No longer: ${c.text}`);
          area ??= c.area;
        }
        if (e.constraint) {
          const c = e.constraint;
          this.store.insert("constraints", { id: newId("c"), text: shorten(c.text, 160), area: c.area, blocks: c.blocksArea ? 1 : 0, from_date: this.today, until: c.until });
          said.push(`Until ${c.until}: ${tidy(c.text)}`);
          // Nothing open may stand against a block, on any day already planned.
          if (c.blocksArea) for (const r of this.store.all("SELECT * FROM plan_items WHERE deleted = 0 AND status = 'open' AND area = ? AND date BETWEEN ? AND ?", c.area, this.today, c.until)) {
            this.store.patch("plan_items", r.id, { status: "skipped", note: shorten(c.text, 80) });
            touched.add(r.date);
          }
        }
        let main: string | undefined;
        const blocked = this.constraints(e.date).filter((c) => c.blocks);
        for (const [n, a] of (e.add ?? []).entries()) {
          const c = blocked.find((b) => b.area === a.area);
          if (c) throw new ToolError(`"${a.title}" is not allowed: ${c.text}.`);
          if (this.items(e.date).some((i) => i.status === "open" && i.title.toLowerCase() === a.title.toLowerCase())) continue;
          this.#checkWhen(e.date, a.when);
          this.#insertItem(e.date, a, 200 + n);
          if (a.isMain) main = this.items(e.date).find((i) => i.title === shorten(a.title, 60))?.id;
          said.push(`Added ${a.title}`);
          area ??= a.area;
        }
        for (const d of touched) {
          const live = this.items(d).filter((i) => i.status !== "skipped");
          if (live.length > MAX_ITEMS) throw new ToolError(`A day has at most ${MAX_ITEMS} items. Replace or remove one.`);
          this.#oneMain(d, d === e.date ? main : undefined);
        }
        if (!said.length && !e.headline && !e.reason) throw new ToolError("Nothing to change was given.");
        if (this.items(e.date).length) this.#setPlan(e.date, e);
        this.store.bump("facts");
        const onlyStatus = !e.update && !e.remove && !e.add && !e.constraint && !e.endConstraint && e.set_status?.length;
        const day = e.date === this.today ? "Plan" : e.date === addDays(this.today, 1) ? "Tomorrow's plan" : `Plan for ${e.date}`;
        return { title: onlyStatus && said.length === 1 ? said[0]! : `${day} changed`, detail: onlyStatus && said.length === 1 ? null : said.join(". ") || null, area };
      },
    });
  }

  // ---------------------------------------------------------------- what is known about the person

  setDoc(ctx: RunCtx, o: { tool: string; id: "profile" | "goal" | "settings"; patch: object; area: Area; kind: string; title: string; detail: string | null }) {
    return this.save(ctx, {
      tool: o.tool, key: o.patch, area: o.area, kind: o.kind,
      write: () => {
        this.store.setDoc(o.id, { ...(this.store.doc<object>(o.id) ?? {}), ...o.patch });
        return { title: o.title, detail: o.detail };
      },
    });
  }
}
