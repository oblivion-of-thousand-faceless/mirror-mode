// All writes to a person's journal and plan. Each one is a transaction that stores the change, what was there before and the receipt.
import { ToolError } from "./agents/run.ts";
import { COMMON, kindWords, refuses, say, type Lang, type Word } from "./i18n.ts";
import { describeEntry } from "./core/screens.ts";
import { gearOf, lastingLimits, PROFILE_AREAS, readProfile, toEntry, type Kind, type Profile, type Snapshot } from "./core/snapshot.ts";
import { addDays, dayKey, isTime, journalDate, localParts } from "./core/time.ts";
import { dayWords, itemTitle, lowerFirst, settleTimes, shorten, untilWords, upperFirst } from "./core/wording.ts";
import { DROPPABLE, mark } from "./core/known.ts";
import { partOf, type PastItem, type Since } from "./core/patterns.ts";
import { readLimit, type Limits } from "./core/limits.ts";
import type { Region } from "./core/moves.ts";
import { checkWorkout, isOtherSport, isStrength, lifts, showWorkout, underLimits, type Rules, type StoredWorkout, type WorkoutInput } from "./core/workout.ts";
import { AREAS, type Area, type PlanItem, type Receipt, type Source } from "./core/types.ts";
import type { Change, Row, Store } from "./store.ts";

/** The message a run works for. Receipts hang on the reply, repeats are recognised by the user's message. */
export type RunCtx = {
  userMessageId: string; replyId: string; attempt: number; photoKeys: string[]; alive(): boolean;
  /** The user's own words in this message. */
  said: string;
  /** True when this run can see sensor data, so whatever it writes may carry some of it. */
  sensor: boolean;
  /** Receipts of earlier attempts this attempt has already been matched with. */
  claimed: Set<string>;
  /** The line of what is known that the message was sent about. */
  aboutRef?: string | null;
};
/** Deletes and corrections one message may cause. The user only talks, so this is the fence against a misread or planted text. */
const MAX_DESTRUCTIVE = 3;
const MEMORIES = 40; // how many of the newest the agents read

export const newId = (prefix: string) => `${prefix}_${Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "0123456789abcdefghijklmnopqrstuv"[b & 31]).join("")}`;
export const toReceipt = (r: Row): Receipt => ({ id: r.id, area: r.area, kind: r.kind, title: r.title, detail: r.detail, undoable: Boolean(r.undoable), undone: Boolean(r.undone), at: r.at });
export const toPlanItem = (r: Row): PlanItem => ({ id: r.id, date: r.date, area: r.area, title: r.title, target: r.target, why: r.why, when: r.at_time, isMain: Boolean(r.is_main), status: r.status, note: r.note, workout: null });
export type Constraint = { id: string; text: string; area: Area; blocks: boolean; from: string; until: string; regions: Region[]; unclear: boolean };
/** An item that lost exercises to a limit and needs a plan that fits. */
type Refit = { id: string; date: string; /** Its workout before any limit, and what is left of it now, both as stored. */ before: string; now: string | null };
type TakenOut = { id: string; date: string; title: string; out: string[]; left: number; sensor: boolean };
export const MAX_ITEMS = 4;

export type PlanDraft = { headline: string; reason: string; items: { area: Area; title: string; target?: string; why?: string; when?: string; isMain?: boolean; workout?: WorkoutInput }[] };
export type PlanEdit = {
  date: string;
  set_status?: { id: string; status: PlanItem["status"]; note?: string }[];
  update?: { id: string; title?: string; target?: string; why?: string; when?: string; area?: Area; workout?: { do: "keep" | "replace" | "clear"; new?: WorkoutInput } }[];
  remove?: string[];
  add?: PlanDraft["items"];
  headline?: string; reason?: string;
  constraint?: { text: string; area: Area; blocksArea?: boolean; until: string; regions?: Region[] };
  endConstraint?: string;
};

/** The first few sentences that fit a receipt; a list of everything would not be read. */
function sentences(xs: string[]) {
  let out = "";
  for (const x of xs.map(upperFirst)) if (!out || out.length + x.length < 230) out += out ? `. ${x}` : x;
  return out || null;
}

const words = (s: string) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1));
function alike(a: string, b: string) {
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase();
  return [...x].filter((w) => y.has(w)).length / Math.min(x.size, y.size) >= 0.5;
}
/** The words and longer numbers of a text that can point at something. */
const pointers = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}'\u02bc]+/u).filter((w) => (/^\d+$/.test(w) ? w.length >= 2 : w.length >= 3) && !COMMON.has(w));
/** Equal, or the same word with another ending ("egg" and "eggs"). */
function sameWord(a: string, b: string) {
  if (a === b) return true;
  if (/\d/.test(a + b)) return false;
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n >= 3 && n >= 0.7 * Math.max(a.length, b.length);
}
const stored = (w: StoredWorkout | null) => (w ? JSON.stringify(w) : null);
const canonical = (x: any): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

export class Journal {
  constructor(readonly store: Store, readonly timezone: () => string, readonly snapshot: (days: number) => Snapshot, private onMessage: (id: string) => void, private onData: () => void, readonly lang: () => Lang, readonly hideSensor: () => boolean) {}

  #t(key: Word, ...args: (string | number)[]) { return say(this.lang(), key, ...args); }

  get today() { return journalDate(this.timezone()); }
  get now() { return localParts(this.timezone()).time; }

  // ---------------------------------------------------------------- receipts

  /**
   * Runs one write for a message. `key` names the operation inside the message and stays the same when the message is run again:
   * for a log it is the entry's place in the message, for the rest what is being changed. `content` is what it wants to save.
   */
  save(ctx: RunCtx, o: { tool: string; key: unknown; content?: unknown; nth?: boolean; about?: { date: string; text: string }; area: Area; kind: string; undoable?: boolean; write: () => { title: string; detail: string | null; area?: Area } }) {
    if (!ctx.alive()) throw new ToolError("This run has ended.");
    const dedupe = `${o.tool}:${canonical(o.key)}`, content = canonical(o.content ?? null);
    const repeat = this.store.get("SELECT * FROM receipts WHERE user_message_id = ? AND dedupe = ?", ctx.userMessageId, dedupe) ?? this.#fromEarlierAttempt(ctx, o);
    if (repeat) {
      if (o.nth && repeat.attempt === ctx.attempt && repeat.content !== content) throw new ToolError(`Not saved: entry number ${(o.key as { nth: number }).nth} of this message is already "${repeat.title}". If this is another one, call again with its own nth.`);
      ctx.claimed.add(repeat.id);
      return { alreadySaved: true, title: repeat.title, note: "Saved from this message before; nothing was added. Only if this is something else the user said in the same message, call again with the next free nth or only what is missing." };
    }
    return this.store.tx(() => {
      const { result, changes } = this.store.record(o.write);
      const id = newId("r");
      const sort = (this.store.get("SELECT COUNT(*) AS n FROM receipts")?.n as number) + 1;
      this.store.insert("receipts", {
        id, message_id: ctx.replyId, user_message_id: ctx.userMessageId, attempt: ctx.attempt, tool: o.tool, dedupe, content, area: result.area ?? o.area, kind: o.kind, title: shorten(result.title, 120),
        detail: result.detail && shorten(result.detail, 240), undoable: o.undoable === false ? 0 : 1, undone: 0, changes: JSON.stringify(changes), at: new Date().toISOString(), sort,
      });
      ctx.claimed.add(id);
      this.onMessage(ctx.replyId);
      this.onData();
      return { saved: true, title: result.title };
    });
  }

  /**
   * A repeated run may number or word things differently. What an earlier attempt saved is matched once: a log by day and similar
   * words, a plan change or a memory by being the same tool. A second, different one is then saved normally.
   */
  #fromEarlierAttempt(ctx: RunCtx, o: { tool: string; about?: { date: string; text: string } }) {
    if (ctx.attempt < 2 || (!o.about && o.tool !== "change_plan" && o.tool !== "save_memory")) return undefined;
    return this.store.all("SELECT * FROM receipts WHERE user_message_id = ? AND tool = ? AND attempt < ? ORDER BY sort", ctx.userMessageId, o.tool, ctx.attempt).find((r) => {
      if (ctx.claimed.has(r.id)) return false;
      if (!o.about) return true;
      const c = (JSON.parse(r.changes) as Change[]).find((x) => x.table === "entries"), e = c && this.store.row("entries", c.id);
      return Boolean(e) && e!.date === o.about.date && alike(r.title, o.about.text);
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
      // Taking back a new habit must not orphan what was logged for it since.
      for (const c of changes) if (c.table === "habits" && !c.before) {
        const own = new Set(changes.map((x) => x.id));
        if (this.store.all("SELECT id, data FROM entries WHERE kind = 'habit' AND deleted = 0").some((e) => !own.has(e.id) && JSON.parse(e.data).habitId === c.id)) return "conflict" as const;
      }
      if (!(r.tool === "change_plan" ? this.#revertPlan(changes) : r.tool === "forget" ? this.#revertForget(r, changes) : this.store.revert(changes))) return "conflict" as const;
      for (const d of new Set(changes.filter((c) => c.table === "plan_items").map((c) => this.store.row("plan_items", c.id)!.date as string))) this.#skipBlocked(d);
      this.refit(); // exercises come back with a limit gone, and go with one that returns
      this.store.patch("receipts", id, { undone: 1 });
      this.onMessage(r.message_id);
      // Undoing a removal brings the first receipt back to life, and its message has to show that.
      for (const c of changes) if (c.table === "receipts" && c.before) this.onMessage(c.before.message_id);
      if (r.tool === "forget" || changes.some((c) => c.table === "plan_items" || c.table === "constraints")) this.store.bump("facts");
      this.onData();
      return toReceipt(this.store.row("receipts", id)!);
    });
  }

  /** A plan that is being made has already read what was just dropped. */
  onForget: () => void = () => {};
  /** Days whose plan was replaced since, so that the last undo left the present one in place. */
  keptPlans: string[] = [];
  /**
   * A limit and the plan built around it are taken back separately. The limit always goes, or comes back; a day's plan only if it is
   * still the one this receipt left behind. Otherwise the present plan stays, which is valid, and may be made again.
   */
  #revertPlan(changes: Change[]): boolean {
    this.keptPlans = [];
    let done = false;
    for (const c of changes.filter((x) => x.table === "constraints")) {
      const now = this.store.row("constraints", c.id);
      // A limit that has ended in the meantime is already what undoing its start would give.
      done = this.store.revert([c]) || (!c.before && Boolean(now?.deleted)) || done;
    }
    const day = (c: Change) => (c.table === "plans" ? c.id : (this.store.row(c.table, c.id)?.date as string));
    for (const [date, own] of Map.groupBy(changes.filter((x) => x.table !== "constraints"), day)) {
      if (this.store.revert(own)) done = true;
      else this.keptPlans.push(date);
    }
    return done;
  }

  // ---------------------------------------------------------------- entries

  get habits() { return this.store.all("SELECT id, title FROM habits WHERE deleted = 0") as { id: string; title: string }[]; }

  insertEntry(e: { area: Area; kind: Kind; date: string; time: string | null; data: object; source?: Source; photoKey?: string | null; messageId?: string | null; externalId?: string | null }) {
    const id = newId("e");
    this.store.insert("entries", {
      id, area: e.area, kind: e.kind, date: e.date, time: e.time, data: JSON.stringify(e.data), source: e.source ?? "chat", external_id: e.externalId ?? null,
      photo_key: e.photoKey ?? null, message_id: e.messageId ?? null, created_at: new Date().toISOString(),
    });
    return { id, ...describeEntry({ kind: e.kind, data: e.data }, this.habits, this.lang()) };
  }

  #chatEntry(id: string) {
    const r = this.store.get("SELECT * FROM entries WHERE id = ? AND deleted = 0", id);
    if (!r) throw new ToolError(`There is no entry ${id}. Use find_entries to get the right id.`);
    if (r.source !== "chat") throw new ToolError("This came from a sensor and cannot be changed here. The user can change it in the app that recorded it.");
    return toEntry(r);
  }

  /** At most a few changes of existing entries per message, and only of entries the user's words point at. */
  #allowChange(ctx: RunCtx, e: ReturnType<typeof toEntry>) {
    this.#allowAnother(ctx);
    if (!this.#refersTo(ctx, e)) throw new ToolError("The user's own words do not point at this entry, so it stays as it is. If they seem to mean it, ask which one, naming it.");
  }

  #allowAnother(ctx: RunCtx) {
    const n = this.store.get("SELECT COUNT(*) AS n FROM receipts WHERE user_message_id = ? AND tool IN ('delete_entry', 'correct_entry', 'forget')", ctx.userMessageId)!.n as number;
    if (n >= MAX_DESTRUCTIVE) throw new ToolError(`One message changes at most ${MAX_DESTRUCTIVE} existing things. Tell the user what is done and ask about the rest.`);
  }

  /**
   * Plausible means: words or numbers in this message that match the entry. Without a photo, something they said moments ago, a kind
   * of thing ("my breakfast") or an entry Mirror just asked about count too; a photo can carry planted text, so there only a match does.
   */
  #refersTo(ctx: RunCtx, e: ReturnType<typeof toEntry>) {
    const said = pointers(ctx.said);
    if (!ctx.said.trim()) return false;
    const recent = this.store.all("SELECT id FROM messages WHERE role = 'user' ORDER BY seq DESC LIMIT 4").map((m) => m.id as string);
    const origin = this.store.row("entries", e.id)?.message_id as string | null;
    if (!ctx.photoKeys.length && origin && recent.includes(origin)) return true;
    const shown = describeEntry(e, this.habits, this.lang()), entry = pointers(`${shown.title} ${shown.detail ?? ""} ${e.time ?? ""} ${JSON.stringify(Object.values(e.data))}`);
    if (said.some((w) => entry.some((x) => sameWord(w, x)))) return true;
    const kind = [...kindWords(e.kind)];
    if (!ctx.photoKeys.length && said.some((w) => kind.some((x) => sameWord(w, x)))) return true;
    const asked = this.store.get("SELECT text FROM messages WHERE role = 'mirror' AND status = 'done' AND seq < (SELECT seq FROM messages WHERE id = ?) ORDER BY seq DESC LIMIT 1", ctx.userMessageId)?.text as string | undefined;
    const title = pointers(shown.title);
    return !ctx.photoKeys.length && Boolean(asked?.includes("?")) && pointers(asked!).some((w) => title.some((x) => sameWord(w, x)));
  }

  correctEntry(ctx: RunCtx, input: { id: string; date?: string; time?: string }, clean: (kind: Kind, merged: object) => object, changes: Record<string, unknown>) {
    const e = this.#chatEntry(input.id);
    return this.save(ctx, {
      tool: "correct_entry", key: { ...input, changes }, area: e.area, kind: "corrected",
      write: () => {
        this.#allowChange(ctx, e);
        const data = clean(e.kind, { ...e.data, ...changes });
        this.store.patch("entries", e.id, { data: JSON.stringify(data), date: input.date ?? e.date, time: input.time ?? e.time });
        const d = describeEntry({ kind: e.kind, data }, this.habits, this.lang());
        return { title: this.#t("changed", d.title), detail: d.detail };
      },
    });
  }

  deleteEntry(ctx: RunCtx, id: string) {
    // On a repeat the entry may be gone already; the receipt answers then.
    const row = this.store.row("entries", id);
    const e = row?.deleted && this.store.get("SELECT id FROM receipts WHERE user_message_id = ? AND dedupe = ?", ctx.userMessageId, `delete_entry:${canonical(id)}`) ? toEntry(row) : this.#chatEntry(id);
    return this.save(ctx, {
      tool: "delete_entry", key: id, area: e.area, kind: "removed",
      write: () => {
        this.#allowChange(ctx, e);
        this.store.remove("entries", id);
        // The receipt that first saved it now shows as undone, so the chat never offers to undo it twice.
        this.#settleReceipts(id);
        return { title: this.#t("removed", describeEntry(e, this.habits, this.lang()).title), detail: null };
      },
    });
  }

  #settleReceipts(id: string) {
    for (const r of this.store.all("SELECT id, message_id, changes FROM receipts WHERE undone = 0 AND kind <> 'removed' AND changes LIKE ?", `%"id":"${id}"%`)) {
      if (!(JSON.parse(r.changes) as Change[]).every((c) => c.id === id)) continue;
      this.store.patch("receipts", r.id, { undone: 1 });
      this.onMessage(r.message_id);
    }
  }

  // ---------------------------------------------------------------- plan

  items(date: string): PlanItem[] {
    return this.store.all("SELECT * FROM plan_items WHERE date = ? AND deleted = 0 ORDER BY sort, id", date).map((r): PlanItem => ({ ...toPlanItem(r), workout: this.#shown(r) }))
      .sort((a, b) => Number(b.isMain) - Number(a.isMain) || dayKey(a.when).localeCompare(dayKey(b.when)));
  }
  /** Items as an agent may see them: texts written from sensor data stay out while the user does not allow it. */
  itemsForAi(date: string): PlanItem[] {
    const hidden = this.hideSensor() ? new Set(this.store.all("SELECT id FROM plan_items WHERE date = ? AND sensor = 1", date).map((r) => r.id)) : new Set();
    return this.items(date).map((i) => (hidden.has(i.id) ? { ...i, title: `${i.area} item, text withheld`, target: null, why: null, note: null, workout: null } : i));
  }
  #shown(r: Row) {
    const spec = r.workout ? (JSON.parse(r.workout) as StoredWorkout) : null;
    return spec && showWorkout(spec, this.lang(), lifts(this.store, r.date), this.today);
  }
  /** The catalogue moves planned for a day, to know which one a logged lift was. */
  plannedMoves(date: string): string[] {
    return this.store.all("SELECT workout FROM plan_items WHERE date = ? AND deleted = 0 AND workout IS NOT NULL", date).flatMap((r) => (JSON.parse(r.workout) as StoredWorkout).exercises.map((e) => e.move));
  }

  // ---------------------------------------------------------------- limits and workouts

  /** Everything that rules out moves on a day: limits with an end and lasting injuries. */
  limitsOn(date: string): Limits {
    const lasting = lastingLimits(readProfile(this.store)), regions = new Map(lasting.regions);
    let unclear = lasting.unclear;
    for (const c of this.constraints(date)) {
      for (const x of c.regions) regions.set(x, c.text);
      if (c.unclear) unclear = c.text;
    }
    return { regions, unclear };
  }
  rules(date: string): Rules { return { limits: this.limitsOn(date), gear: gearOf(readProfile(this.store)), history: lifts(this.store, addDays(this.today, 1)), today: this.today }; }

  refits(): Refit[] { return this.store.meta<Refit[]>("refit") ?? []; }
  #settleRefit(id: string) { this.store.setMeta("refit", this.refits().filter((x) => x.id !== id)); }

  /**
   * Fits every open workout from today on to the limits that hold now, always starting from what it was before any limit: moves that
   * do not fit are taken out, they come back when the limit is gone, and fewer than two left clears the workout. Runs inside the
   * transaction that changed a limit or the plan. What it writes follows from the limits, so it belongs to no receipt and is no new
   * version of the item: undoing anything never stumbles over it.
   */
  refit(): TakenOut[] {
    const news: TakenOut[] = [], owed: Refit[] = [], earlier = this.refits();
    for (const r of this.store.all("SELECT * FROM plan_items WHERE deleted = 0 AND status = 'open' AND date >= ?", this.today)) {
      const before = earlier.find((x) => x.id === r.id && x.now === r.workout)?.before ?? (r.workout as string | null);
      if (!before) continue;
      const cut = underLimits(JSON.parse(before), this.limitsOn(r.date)), now = cut ? stored(cut.left) : before;
      if (cut) owed.push({ id: r.id, date: r.date, before, now });
      if (now === r.workout) continue;
      this.store.run("UPDATE plan_items SET workout = ? WHERE id = ?", now, r.id);
      if (cut) news.push({ id: r.id, date: r.date, title: r.title, out: cut.out, left: cut.left?.exercises.length ?? 0, sensor: Boolean(r.sensor) });
      this.store.bump("facts");
      this.onData();
    }
    this.store.setMeta("refit", owed);
    return news;
  }

  /** What a training title promises has to be there: a gym session without exercises is an empty page. */
  #workoutFor(date: string, i: { area: Area; title: string; workout?: WorkoutInput }): StoredWorkout | null {
    const rules = this.rules(date);
    if (!i.workout) {
      if (i.area === "training" && isStrength(i.title) && !rules.limits.unclear) throw new ToolError(`"${i.title}" needs its exercises: give a workout with moves from the catalogue.`);
      return null;
    }
    if (i.area !== "training" || isOtherSport(i.title)) throw new ToolError(`"${i.title}" is not strength training and takes no exercises. Leave the workout out or name the item after the session.`);
    return checkWorkout(i.workout, rules);
  }

  /**
   * Settled and open items of earlier days, for patterns. With health sharing off, items planned from sensor data are left out
   * completely: their times and areas were chosen by looking at it.
   */
  pastForAi(from: string): PastItem[] {
    return this.store.all("SELECT * FROM plan_items WHERE deleted = 0 AND date >= ? AND date < ? AND sensor <= ? ORDER BY date, sort", from, this.today, this.hideSensor() ? 0 : 1)
      .map((r): PastItem => ({ ...toPlanItem(r), limited: Boolean(r.limited), moved: false })).concat(this.#turnedDown(from));
  }
  /** What the person had taken off the plan or put to another part of the day. The plan keeps only the result, the receipts know. */
  #turnedDown(from: string): PastItem[] {
    const out: PastItem[] = [];
    for (const r of this.store.all("SELECT dedupe, changes FROM receipts WHERE tool = 'change_plan' AND undone = 0 AND deleted = 0 AND at >= ? ORDER BY sort", from)) {
      const e = JSON.parse(r.dedupe.slice("change_plan:".length)) as PlanEdit;
      if (e.constraint) continue; // a limit, not a taste
      for (const c of JSON.parse(r.changes) as Change[]) {
        const b = c.table === "plan_items" ? c.before : null;
        if (!b || b.deleted || b.date < from || b.date >= this.today || (b.sensor && this.hideSensor())) continue;
        const when = e.update?.find((u) => u.id === c.id)?.when, removed = e.remove?.includes(c.id) && b.status === "open";
        const moved = Boolean(when && b.at_time && partOf(when) !== partOf(b.at_time));
        if (removed || moved) out.push({ ...toPlanItem(b), status: "skipped", limited: this.#limitedOn(b.area, b.date), moved });
      }
    }
    return out;
  }
  #limitedOn(area: Area, date: string) { return this.constraints(date).some((c) => c.area === area); }
  headlineForAi(date: string) {
    const p = this.plan(date);
    return !p || (p.sensor && this.hideSensor()) ? null : p.headline;
  }

  #blocked(date: string) { return this.constraints(date).filter((c) => c.blocks); }
  #skipBlocked(date: string) {
    for (const c of this.#blocked(date)) for (const i of this.items(date)) if (i.area === c.area && i.status === "open") this.store.patch("plan_items", i.id, { status: "skipped", limited: 1, note: shorten(c.text, 80) });
  }

  plan(date: string) { return this.store.get("SELECT * FROM plans WHERE id = ? AND deleted = 0", date) as { id: string; version: number; headline: string | null; reason: string | null; created_at: string; sensor: number } | undefined; }

  /** True when the user changed this plan in conversation after it was published, or built it themselves. */
  shapedByUser(date: string) {
    const p = this.plan(date);
    return Boolean(p) && p!.version !== this.store.meta<number>(`published:${date}`);
  }

  constraints(date: string, to = date): Constraint[] {
    return this.store.all("SELECT * FROM constraints WHERE deleted = 0 AND from_date <= ? AND until >= ? ORDER BY until, id", to, date)
      .map((r) => ({ id: r.id, text: r.text, area: r.area, blocks: Boolean(r.blocks), from: r.from_date, until: r.until, ...this.#regionsOf(r) }));
  }

  #regionsOf(r: Row): { regions: Region[]; unclear: boolean } {
    const body = r.area === "training" || r.area === "body", read = readLimit(r.text, body), given = r.regions ? (JSON.parse(r.regions) as Region[]) : [];
    const regions = [...new Set([...given, ...read.regions])];
    return { regions, unclear: body && read.unclear && !regions.length };
  }

  #checkWhen(date: string, when: string | undefined) {
    if (!when) return;
    if (!isTime(when)) throw new ToolError(`"${when}" is not a time; use HH:MM or null.`);
    const now = this.now;
    if (date === this.today && dayKey(when) < dayKey(now)) throw new ToolError(`${when} has already passed; it is ${now}. Use a later time or null.`);
    const p = readProfile(this.store);
    if (p.wakeTime && p.wakeTime > "04:00" && when >= "04:00" && when < p.wakeTime) throw new ToolError(`They usually get up at ${p.wakeTime}; ${when} is too early.`);
  }

  #insertItem(date: string, given: PlanDraft["items"][number], sort: number, sensor: boolean) {
    const i = settleTimes(given, "target");
    this.#checkWhen(date, i.when ?? undefined);
    this.store.insert("plan_items", {
      id: newId("p"), date, area: i.area, title: shorten(itemTitle(i.title), 60), target: i.target ? shorten(i.target, 40) : null, why: i.why ? shorten(i.why, 120) : null, at_time: i.when ?? null,
      is_main: i.isMain ? 1 : 0, status: "open", note: null, sort, sensor: sensor ? 1 : 0, workout: stored(this.#workoutFor(date, { ...given, title: itemTitle(i.title) })),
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
  publishPlan(date: string, draft: PlanDraft, seen: number, sensor: boolean) {
    if ((this.store.meta<number>("facts") ?? 0) !== seen) throw new ToolError("STALE");
    const kept = this.items(date).filter((i) => i.status !== "open");
    const room = MAX_ITEMS - kept.filter((i) => i.status === "done").length;
    if (draft.items.length > room) throw new ToolError(`Only ${room} items fit; ${kept.length} are already settled.`);
    if (draft.items.length + kept.length === 0) throw new ToolError("The plan is empty.");
    const blocked = this.#blocked(date);
    for (const i of draft.items) {
      const c = blocked.find((b) => b.area === i.area);
      if (c) throw new ToolError(`"${i.title}" is not allowed: ${c.text}.`);
    }
    this.store.tx(() => {
      for (const i of this.items(date)) if (i.status === "open") this.store.remove("plan_items", i.id);
      const mains = draft.items.filter((i) => i.isMain);
      const keptMain = kept.some((i) => i.isMain && i.status === "done");
      draft.items.forEach((i, n) => this.#insertItem(date, { ...i, isMain: !keptMain && i === (mains[0] ?? draft.items[0]) }, 100 + n, sensor));
      this.#oneMain(date);
      this.#setPlan(date, { headline: draft.headline, reason: draft.reason }, sensor);
      this.store.setMeta(`published:${date}`, this.plan(date)!.version);
      if (this.store.meta("replan") === date) this.store.setMeta("replan", null); // this draft has seen everything there is
      this.refit();
      this.store.bump("facts");
      this.onData();
    });
  }

  #setPlan(date: string, p: { headline?: string; reason?: string }, sensor: boolean) {
    const row = this.store.row("plans", date);
    // Text that stays keeps its origin.
    const from = sensor || (row?.sensor && !(p.headline && p.reason)) ? 1 : 0;
    const text = { ...(p.headline ? { headline: shorten(p.headline, 120) } : {}), ...(p.reason ? { reason: shorten(p.reason, 220) } : {}) };
    if (row) this.store.patch("plans", date, { ...text, sensor: from, version: row.version + 1, deleted: 0, created_at: new Date().toISOString() });
    else this.store.insert("plans", { id: date, version: 1, headline: null, reason: null, sensor: from, created_at: new Date().toISOString(), ...text });
  }

  changePlan(ctx: RunCtx, e: PlanEdit) {
    const item = (id: string) => {
      const r = this.store.get("SELECT * FROM plan_items WHERE id = ? AND deleted = 0", id);
      if (!r) throw new ToolError(`There is no plan item ${id}.`);
      return toPlanItem(r);
    };
    let takenOut: TakenOut[] = [];
    const saved = this.save(ctx, {
      tool: "change_plan", key: e, area: e.constraint?.area ?? "focus", kind: "plan",
      write: () => {
        let edited = false;
        const said: string[] = [], touched = new Set<string>([e.date]);
        let area: Area | undefined = e.constraint?.area;
        for (const s of e.set_status ?? []) {
          const i = item(s.id);
          if (i.status === s.status) continue;
          const limited = s.status === "skipped" && (e.constraint?.area === i.area || this.#limitedOn(i.area, i.date)) ? 1 : 0;
          // Whether it was done may have been read from a sensor, so that counts as derived from it too.
          this.store.patch("plan_items", s.id, { status: s.status, limited, note: s.note ? shorten(s.note, 100) : null, ...(ctx.sensor ? { sensor: 1 } : {}) });
          said.push(this.#t(s.status === "done" ? "itemDone" : s.status === "skipped" ? "itemSkipped" : "itemOpen", i.title));
          area ??= i.area; touched.add(i.date);
        }
        // Limits come first, so that everything else in this change is checked against them.
        const limits: string[] = [];
        if (e.endConstraint) {
          const c = this.store.get("SELECT * FROM constraints WHERE id = ? AND deleted = 0", e.endConstraint);
          if (!c) throw new ToolError(`There is no constraint ${e.endConstraint}.`);
          this.store.remove("constraints", c.id);
          limits.push(this.#t("noLonger", c.text));
          area ??= c.area;
        }
        if (e.constraint) {
          const c = e.constraint;
          if (this.constraints(this.today, "9999-12-31").length >= 20) throw new ToolError("There are already 20 constraints. End one that no longer holds first.");
          this.store.insert("constraints", { id: newId("c"), text: shorten(c.text, 160), area: c.area, blocks: c.blocksArea ? 1 : 0, from_date: this.today, until: c.until, regions: c.regions ? JSON.stringify(c.regions) : null });
          limits.push(`${shorten(c.text, 100).replace(/[.,;]+$/, "")}, ${untilWords(c.until, this.today, this.lang())}`);
          // Nothing open may stand against a new block, on any day already planned.
          if (c.blocksArea) for (const r of this.store.all("SELECT DISTINCT date FROM plan_items WHERE deleted = 0 AND status = 'open' AND area = ? AND date BETWEEN ? AND ?", c.area, this.today, c.until)) {
            this.#skipBlocked(r.date);
            touched.add(r.date);
          }
        }
        for (const u of e.update ?? []) {
          const i = item(u.id);
          const next = settleTimes({ area: u.area ?? i.area, target: u.target ?? i.target, when: u.when ?? i.when }, u.target !== undefined || u.when === undefined ? "target" : "when");
          if (next.when !== i.when) this.#checkWhen(i.date, next.when ?? undefined);
          const title = u.title ? shorten(itemTitle(u.title), 60) : i.title, target = next.target ? shorten(next.target, 40) : null;
          const had = this.store.row("plan_items", u.id)!.workout as string | null, workout = this.#changedWorkout(i, { area: next.area, title, renamed: title !== i.title, moved: next.area !== i.area, op: u.workout }, had);
          this.store.patch("plan_items", u.id, {
            workout, title, target, why: u.why !== undefined ? shorten(u.why, 120) : i.why, at_time: next.when, area: next.area,
            ...(ctx.sensor ? { sensor: 1 } : u.title && u.target !== undefined && u.why !== undefined && (!workout || workout !== had) ? { sensor: 0 } : {}), // kept exercises keep their origin
          });
          edited = true;
          // Only the change that matters most, in as few words as possible.
          if (title !== i.title) said.push(this.#t("itemNow", title, lowerFirst(itemTitle(i.title))));
          else if (next.when && next.when !== i.when) said.push(this.#t("itemTime", title, next.when));
          else if (target && target !== i.target) said.push(this.#t("itemTarget", title, target));
          else if (workout && workout !== had) said.push(this.#t("itemMoves", title));
          if (u.workout || title !== i.title || next.area !== i.area) this.#settleRefit(u.id); // what it was before no longer counts
          area ??= i.area; touched.add(i.date);
        }
        for (const id of e.remove ?? []) {
          const i = item(id);
          if (i.status === "done") throw new ToolError(`${id} is already done and stays.`);
          this.store.remove("plan_items", id);
          said.push(this.#t("itemRemoved", i.title));
          area ??= i.area; touched.add(i.date);
        }
        said.push(...limits);
        let main: string | undefined;
        for (const [n, a] of (e.add ?? []).entries()) {
          if (this.items(e.date).some((i) => i.status === "open" && i.title.toLowerCase() === itemTitle(a.title).toLowerCase())) continue;
          this.#insertItem(e.date, a, 200 + n, ctx.sensor);
          if (a.isMain) main = this.items(e.date).find((i) => i.title === shorten(itemTitle(a.title), 60))?.id;
          said.push(this.#t("added", itemTitle(a.title)));
          area ??= a.area;
        }
        for (const d of touched) {
          // Checked on the result, so reopening or relabelling an item cannot get around a block either.
          for (const c of this.#blocked(d)) {
            const bad = this.items(d).find((i) => i.status === "open" && i.area === c.area);
            if (bad) throw new ToolError(`Nothing in ${c.area} is allowed on ${d}: ${c.text}. End that constraint first if the user says it no longer holds.`);
          }
          const live = this.items(d).filter((i) => i.status !== "skipped");
          if (live.length > MAX_ITEMS) throw new ToolError(`A day has at most ${MAX_ITEMS} items. Replace or remove one.`);
          this.#oneMain(d, d === e.date ? main : undefined);
        }
        if (!said.length && !edited && !e.headline && !e.reason) throw new ToolError("Nothing to change was given.");
        if (this.items(e.date).length) this.#setPlan(e.date, e, ctx.sensor);
        takenOut = this.refit();
        this.store.bump("facts");
        const onlyStatus = !e.update && !e.remove && !e.add && !e.constraint && !e.endConstraint && e.set_status?.length;
        return { title: onlyStatus && said.length === 1 ? said[0]! : e.date === this.today ? this.#t("planToday") : e.date === addDays(this.today, 1) ? this.#t("planTomorrow") : this.#t("planOther", dayWords(e.date, this.today, this.lang())), detail: onlyStatus && said.length === 1 ? null : sentences(said), area };
      },
    });
    // The receipt's title may name an item whose text is withheld from agents.
    const { title, ...plain } = saved;
    return { ...(this.hideSensor() ? plain : { title, ...plain }), ...this.limitNews(takenOut, e.date) };
  }

  /** Keep, replace or clear: the exercises never change silently and never stay under a title they do not fit. */
  #changedWorkout(i: PlanItem, to: { area: Area; title: string; renamed: boolean; moved: boolean; op?: { do: "keep" | "replace" | "clear"; new?: WorkoutInput } }, had: string | null): string | null {
    const other = to.area !== "training" || (to.renamed && isOtherSport(to.title));
    if (to.op?.do === "replace") {
      if (!to.op.new) throw new ToolError("replace needs the new workout.");
      return stored(this.#workoutFor(i.date, { ...to, workout: to.op.new }));
    }
    if (other || to.op?.do === "clear") {
      if (!other && isStrength(to.title)) this.#workoutFor(i.date, to); // says what is missing
      return null;
    }
    if (had && to.renamed && !to.op) throw new ToolError(`${i.id} still has the exercises from before. Say with workout whether to keep them, replace them with ones that fit, or clear them.`);
    if (!had && (to.renamed || to.moved)) this.#workoutFor(i.date, to); // there is nothing to keep
    return had;
  }

  /** What an agent has to know after limits changed. */
  limitNews(out: TakenOut[], date = this.today) {
    const { unclear } = this.limitsOn(date);
    return {
      ...(unclear ? { ask: `It is not clear which part of the body "${unclear}" is about, so no exercises are shown. Ask one short question about where it is.` } : {}),
      ...(out.length ? { takenOut: out.map((o) => ({ item: o.id, date: o.date, left: o.left, ...(o.sensor && this.hideSensor() ? {} : { title: o.title, moves: o.out }) })), ...(unclear ? {} : { note: "These moves load the limited part and are gone from the plan. If the item is today's, replace its workout now and reword its title; other days are planned again by themselves." }) } : {}),
    };
  }

  // ---------------------------------------------------------------- what is known about the person

  /** Keeps something that is not worth a receipt. */
  keepQuietly(ctx: RunCtx, id: string, patch: object) {
    if (!ctx.alive()) throw new ToolError("This run has ended.");
    this.store.tx(() => {
      this.store.setDoc(id, { ...(this.store.doc<object>(id) ?? {}), ...patch });
      this.refit();
    });
    this.onData();
  }
  /** Newest first. Only "used" ones reach the agents. */
  memories(): { id: string; text: string; createdAt: string; state: "used" | "withheld" | "old" }[] {
    let n = 0;
    return this.store.all("SELECT id, text, created_at, sensor FROM memory WHERE deleted = 0 ORDER BY created_at DESC, id").map((r) => {
      const withheld = Boolean(r.sensor) && this.hideSensor();
      return { id: r.id, text: r.text, createdAt: r.created_at, state: withheld ? "withheld" : ++n > MEMORIES ? "old" : "used" };
    });
  }
  since(): Since {
    return Object.fromEntries(AREAS.flatMap((a) => { const d = this.store.doc<{ since: string }>(`noticed.${a}`); return d ? [[a, d.since]] : []; }));
  }

  /**
   * Stops using one thing: a memory, a harmless profile field or what was noticed in an area. The messages it came from are noted in
   * `content`, and the agents no longer read them in the conversation, otherwise it would go on working from there.
   */
  forget(ctx: RunCtx, given: string) {
    const ref = given.split("~")[0]!, fixed = "This cannot be dropped, only corrected. Injuries, limits, allergies and what they avoid change when they say how it is now: save_profile with the full text, or endConstraint. A goal changes with set_goal.";
    if (!/^((noticed|profile)\.[A-Za-z]+|m_\w+)$/.test(ref)) throw new ToolError(fixed);
    const [group, key = ""] = ref.split("."), about = ctx.aboutRef?.split("~");
    const base = { tool: "forget", key: ref, kind: "forgotten" };
    const aimed = (...shown: string[]) => {
      this.#allowAnother(ctx);
      if (!refuses(ctx.said)) throw new ToolError("They did not say to stop using it, so it stays. Answer what they asked, or ask what is right.");
      // Looking at a line chooses the target only for plain words: a question about it is no order, and a photo may carry planted text.
      const looked = about?.[0] === ref && !ctx.photoKeys.length && !ctx.said.includes("?"), said = pointers(ctx.said);
      if (!looked && !said.some((w) => shown.flatMap(pointers).some((x) => sameWord(w, x)))) throw new ToolError("The user's own words do not point at this, so it stays. If they seem to mean it, ask which one, naming it.");
    };
    const hidden = (r: ReturnType<Journal["save"]>) => { if ("saved" in r) this.onForget(); const { title, ...plain } = r; return this.hideSensor() ? plain : { title, ...plain }; };
    if (group === "noticed" && (AREAS as readonly string[]).includes(key)) {
      const name = this.#t(`a.${key as Area}`);
      return hidden(this.save(ctx, { ...base, area: key as Area, write: () => {
        aimed(name, key);
        this.store.setDoc(ref, { since: this.today });
        this.store.bump("facts");
        return { title: this.#t("k.fresh", name), detail: null };
      } }));
    }
    if (group === "profile" && DROPPABLE.includes(key as keyof Profile)) {
      const k = key as keyof Profile, area = Object.entries(PROFILE_AREAS).find(([, keys]) => (keys as readonly string[]).includes(k))![0], label = this.#t(`l.${k}` as Word);
      return hidden(this.save(ctx, { ...base, area: area as Area, content: { messages: this.#saidIn((r) => r.tool === "save_profile" && k in JSON.parse(r.dedupe.slice("save_profile:".length))) }, write: () => {
        const value = readProfile(this.store)[k];
        if (value === undefined) throw new ToolError("There is nothing saved there.");
        if (about?.[0] === ref && about[1] && about[1] !== mark(value)) throw new ToolError("This has changed since they looked at it. Tell them what it says now and ask.");
        aimed(String(value), label);
        // An explicit null also covers the same field in the oldest profile document.
        this.store.setDoc(`profile.${area}`, { ...(this.store.doc<object>(`profile.${area}`) ?? {}), [k]: null });
        this.store.bump("facts");
        return { title: this.#t("k.noLonger", lowerFirst(label)), detail: String(value) };
      } }));
    }
    if (group!.startsWith("m_")) {
      return hidden(this.save(ctx, { ...base, area: "mind", content: { messages: this.#saidIn((r) => r.tool === "save_memory" && (JSON.parse(r.changes) as Change[]).some((c) => c.id === ref)) }, write: () => {
        const m = this.store.row("memory", ref);
        if (!m || m.deleted) throw new ToolError("There is no such memory.");
        aimed(...(m.sensor && this.hideSensor() ? [] : [m.text as string]));
        this.store.remove("memory", ref);
        this.#settleReceipts(ref);
        this.store.bump("facts");
        return { title: this.#t("k.noLonger", m.text), detail: null };
      } }));
    }
    throw new ToolError(fixed);
  }
  #saidIn(from: (r: Row) => boolean): string[] {
    return this.store.all("SELECT * FROM receipts WHERE tool IN ('save_profile', 'save_memory') AND deleted = 0").filter(from).map((r) => r.user_message_id as string);
  }
  /** Messages whose content the person took back, as long as that was not undone. */
  takenBack(): Set<string> {
    return new Set(this.store.all("SELECT content FROM receipts WHERE tool = 'forget' AND undone = 0 AND deleted = 0").flatMap((r) => (JSON.parse(r.content) as { messages?: string[] } | null)?.messages ?? []));
  }
  /** A profile field comes back on its own, also when its neighbours in the same document changed since. */
  #revertForget(r: Row, changes: Change[]): boolean {
    const ref = JSON.parse(r.dedupe.slice("forget:".length)) as string;
    if (!ref.startsWith("profile.")) return this.store.revert(changes);
    const key = ref.slice("profile.".length), c = changes[0]!, { [key]: now, ...rest } = this.store.doc<Record<string, unknown>>(c.id) ?? {};
    // They said something new since, or dropped a newer value: then only the latest of these can be taken back.
    if (now !== null || this.store.get("SELECT id FROM receipts WHERE tool = 'forget' AND dedupe = ? AND undone = 0 AND deleted = 0 AND sort > ?", r.dedupe, r.sort)) return false;
    // Untouched since: the row goes back as it was, so that earlier receipts can be undone as well.
    if (this.store.row("docs", c.id)!.rev === c.rev) return this.store.revert(changes);
    const was = c.before && !c.before.deleted ? JSON.parse(c.before.data)[key] : null;
    this.store.setDoc(c.id, was == null ? rest : { ...rest, [key]: was }); // without one, the oldest document shows again
    return true;
  }
  setDoc(ctx: RunCtx, o: { tool: string; id: "goal" | "settings" | `profile.${string}`; patch: object; area: Area; kind: string; title: string; detail: string | null }) {
    return this.save(ctx, {
      tool: o.tool, key: o.patch, area: o.area, kind: o.kind,
      write: () => {
        this.store.setDoc(o.id, { ...(this.store.doc<object>(o.id) ?? {}), ...o.patch });
        this.refit();
        return { title: o.title, detail: o.detail };
      },
    });
  }
}
