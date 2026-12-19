// Fills a development account with ready-made data. Reachable only through /dev/import on localhost with DEV_AUTH=1.
import { z } from "zod";
import { KINDS } from "./core/snapshot.ts";
import { AREAS } from "./core/types.ts";
import { StoredWorkout } from "./core/workout.ts";
import { ApiError } from "./http.ts";
import type { Row, Store } from "./store.ts";

const Import = z.object({
  settings: z.record(z.string(), z.unknown()), profile: z.record(z.string(), z.unknown()), goal: z.record(z.string(), z.unknown()).nullable(),
  habits: z.array(z.object({ id: z.string(), title: z.string(), icon: z.string(), perWeek: z.number().nullable(), createdOn: z.string() })),
  entries: z.array(z.object({ id: z.string(), area: z.enum(AREAS), kind: z.enum(KINDS), date: z.string(), time: z.string().nullable(), data: z.record(z.string(), z.unknown()) })),
  plans: z.array(z.object({
    date: z.string(), headline: z.string(), reason: z.string(),
    items: z.array(z.object({ area: z.enum(AREAS), title: z.string(), target: z.string().nullable(), why: z.string().nullable(), when: z.string().nullable(), isMain: z.boolean(), status: z.enum(["open", "done", "skipped"]), note: z.string().nullable(), workout: StoredWorkout.nullish() })),
  })),
  constraints: z.array(z.object({ text: z.string(), area: z.enum(AREAS), from: z.string(), until: z.string() })), memory: z.array(z.string()),
  messages: z.array(z.object({
    role: z.enum(["user", "mirror"]), text: z.string(), at: z.string(),
    receipts: z.array(z.object({ area: z.enum(AREAS), kind: z.string(), title: z.string(), detail: z.string().nullable(), entryId: z.string().nullable() })).default([]),
  })),
});

export function importDemo(store: Store, body: unknown) {
  const p = Import.safeParse(body);
  if (!p.success) throw new ApiError("invalid", z.prettifyError(p.error).slice(0, 500));
  const d = p.data, now = new Date().toISOString();
  store.tx(() => {
    for (const t of ["entries", "habits", "plans", "plan_items", "constraints", "memory", "messages", "receipts", "jobs"]) store.run(`DELETE FROM ${t}`);
    for (const id of ["settings", "profile", "goal"] as const) if (d[id]) store.setDoc(id, d[id]);
    for (const h of d.habits) store.insert("habits", { id: h.id, title: h.title, icon: h.icon, per_week: h.perWeek, created_on: h.createdOn });
    for (const e of d.entries) store.insert("entries", { id: e.id, area: e.area, kind: e.kind, date: e.date, time: e.time, data: JSON.stringify(e.data), source: "chat", external_id: null, photo_key: null, message_id: null, created_at: now });
    for (const pl of d.plans) {
      store.insert("plans", { id: pl.date, version: 1, headline: pl.headline, reason: pl.reason, created_at: now });
      store.setMeta(`published:${pl.date}`, 1);
      pl.items.forEach((i, n) => store.insert("plan_items", { id: `p_demo${pl.date.replaceAll("-", "")}${n}`, date: pl.date, area: i.area, title: i.title, target: i.target, why: i.why, at_time: i.when, is_main: i.isMain ? 1 : 0, status: i.status, note: i.note, workout: i.workout ? JSON.stringify(i.workout) : null, sort: n }));
    }
    d.constraints.forEach((c, n) => store.insert("constraints", { id: `c_demo${n}`, text: c.text, area: c.area, blocks: 0, from_date: c.from, until: c.until }));
    d.memory.forEach((text, n) => store.insert("memory", { id: `m_demo${n}`, text, created_at: now }));
    let lastUser: string | null = null, sort = 0;
    for (const m of d.messages) {
      const id = crypto.randomUUID();
      store.run("INSERT INTO messages (rev, id, role, text, status, reply_to, created_at) VALUES (?, ?, ?, ?, 'done', ?, ?)", store.bump("rev"), id, m.role, m.text, m.role === "mirror" ? lastUser : null, m.at);
      for (const r of m.receipts) {
        const row: Row & { id: string } = {
          id: `r_demo${++sort}`, message_id: id, user_message_id: lastUser ?? id, attempt: 1, tool: "demo", dedupe: `demo:${sort}`, area: r.area, kind: r.kind, title: r.title, detail: r.detail,
          undoable: r.entryId ? 1 : 0, undone: 0, changes: JSON.stringify(r.entryId ? [{ table: "entries", id: r.entryId, before: null, rev: 1 }] : []), at: m.at, sort,
        };
        store.insert("receipts", row);
      }
      lastUser = m.role === "user" ? id : null;
    }
    store.setMeta("onboardedAt", now);
    store.setMeta("autoPlan", false); // demo plans are fixed; they must not spend model runs
  });
}
