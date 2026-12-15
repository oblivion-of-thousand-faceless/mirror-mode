// The tools a coach can call. Writes are limited to the journal tables and to the coach's own memory.
import { tool } from "ai";
import { z } from "zod";
import type { Db } from "../core/db.ts";

export const JOURNAL_TABLES = ["meals", "workouts", "sets", "weights", "diary", "health_daily", "body_estimates"] as const;
const MUSCLES = ["chest", "shoulders", "biceps", "triceps", "forearms", "traps", "upper_back", "lats", "lower_back", "abs", "obliques", "glutes", "quads", "hamstrings", "adductors", "calves"] as const;

export type CoachSlug = "orchestrator" | "gym" | "food";
export const TASK_KINDS = ["train", "move", "food", "sleep", "recover", "other"] as const;
export type TaskInput = { kind: (typeof TASK_KINDS)[number]; title: string; target: string | null; why: string | null };
export type Task = TaskInput & { id: number; date: string; coach: string; status: "open" | "done" | "missed"; note: string | null; sort: number; updated_at: string };
export type Handoff = { coaches: CoachSlug[]; goal: boolean };
export type CoachNote = { from: CoachSlug; to: CoachSlug; why: string; ask: string };

/** What the tools act on. Implemented by the Home agent. */
export type ToolHost = {
  db: Db;
  memoryRead(coach: string, path: string): string | null;
  memoryWrite(coach: string, path: string, content: string): void;
  memoryList(coach: string): string[];
  setGoal(goal: { target_kg: number | null; look: string; focus: string[]; photo: string | null; set_on: string }): void;
  setSummary(text: string): void;
  /** Replaces the coach's still-open tasks for a day; tasks already marked done or missed stay. */
  setTasks(coach: string, date: string, tasks: TaskInput[]): Task[];
  /** Marks one task done, missed or open again, with a short reason the user sees. */
  markTask(id: number, status: Task["status"], note: string | null): Task | null;
  /** Memory search by meaning (RAG); null when no embedding model is available. */
  searchMemory: ((query: string, opts: { k?: number; sources?: string[]; from?: string; to?: string }) => Promise<{ source: string; date: string | null; text: string; score: number }[]>) | null;
};

const single = (sql: string) => !/;\s*\S/.test(sql.trim().replace(/;\s*$/, "")) ;

/** True when `sql` is one statement that only reads. */
export function isReadOnly(sql: string) {
  return single(sql) && /^\s*(SELECT|WITH)\b/i.test(sql) && !/\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH|PRAGMA)\b/i.test(sql);
}

/** The journal table a single write statement targets, or null if it is not an allowed write. */
export function writeTarget(sql: string): string | null {
  if (!single(sql)) return null;
  const m = /^\s*(?:INSERT(?:\s+OR\s+(?:REPLACE|IGNORE))?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z_]+)/i.exec(sql);
  const table = m?.[1]?.toLowerCase() ?? null;
  return table && (JOURNAL_TABLES as readonly string[]).includes(table) ? table : null;
}

export function coachTools(host: ToolHost, coach: CoachSlug, journalDate: string, out: { handoff: Handoff | null; notes: CoachNote[]; wrote: Set<string> }) {
  const common = {
    query_journal: tool({
      description: "Run one read-only SQL query (SELECT or WITH) on the journal. Returns up to 200 rows.",
      inputSchema: z.object({ sql: z.string(), params: z.array(z.union([z.string(), z.number(), z.null()])).optional() }),
      execute: async ({ sql, params }) => {
        if (!isReadOnly(sql)) return { error: "Only one SELECT or WITH statement is allowed here." };
        try {
          return { rows: host.db.prepare(sql).all(...(params ?? [])).slice(0, 200) };
        } catch (e) {
          return { error: (e as Error).message };
        }
      },
    }),
    write_journal: tool({
      description: `Run one INSERT, UPDATE or DELETE on a journal table (${JOURNAL_TABLES.join(", ")}). Use ? placeholders with params. INSERTs return the new row id.`,
      inputSchema: z.object({ sql: z.string(), params: z.array(z.union([z.string(), z.number(), z.null()])).optional() }),
      execute: async ({ sql, params }) => {
        const table = writeTarget(sql);
        if (!table) return { error: `Only one INSERT/UPDATE/DELETE on ${JOURNAL_TABLES.join(", ")} is allowed.` };
        const q = /^\s*(INSERT|REPLACE)/i.test(sql) && !/\bRETURNING\b/i.test(sql) ? `${sql.trim().replace(/;\s*$/, "")} RETURNING rowid AS id` : sql;
        try {
          const rows = host.db.prepare(q).all(...(params ?? []));
          out.wrote.add(table);
          return { ok: true, table, rows };
        } catch (e) {
          return { error: (e as Error).message };
        }
      },
    }),
    search_memory: tool({
      description: "Find past diary entries, meals, chat messages and coach notes by meaning (any language). Use it for 'when did I…', 'what did I say about…', feelings, habits and patterns. For exact totals and counts use query_journal instead.",
      inputSchema: z.object({
        query: z.string(),
        k: z.number().int().min(1).max(20).optional(),
        sources: z.array(z.enum(["diary", "meal", "chat", "note"])).optional(),
        from: z.string().optional().describe("YYYY-MM-DD"),
        to: z.string().optional().describe("YYYY-MM-DD"),
      }),
      execute: async ({ query, ...opts }) => {
        if (!host.searchMemory) return { error: "Memory search is not available here; use query_journal." };
        try {
          return { hits: await host.searchMemory(query, opts) };
        } catch (e) {
          return { error: (e as Error).message };
        }
      },
    }),
    mark_task: tool({
      description: "Tick off one of the user's day tasks (table tasks) when the journal or the user's words show it was done, or mark it missed once the day is over and it clearly was not. The user cannot tick tasks themselves, so do this whenever new facts settle a task. note: one short line the user sees, numbers first (e.g. '162 g by 20:10', 'bed 01:40, 85 min late').",
      inputSchema: z.object({ id: z.number().int(), status: z.enum(["done", "missed", "open"]), note: z.string().max(80).nullable() }),
      execute: async ({ id, status, note }) => {
        const t = host.markTask(id, status, note);
        return t ? { ok: true, task: t } : { error: `No task ${id}.` };
      },
    }),
    read_memory: tool({
      description: "Read a memory note. coach is your own slug, another coach's, or 'shared' (ABOUT_ME.md, boxes.md). Omit path to list files.",
      inputSchema: z.object({ coach: z.string(), path: z.string().optional() }),
      execute: async ({ coach: c, path }) => (path ? { path, content: host.memoryRead(c, path) ?? "(empty)" } : { files: host.memoryList(c) }),
    }),
  };
  if (coach === "orchestrator") {
    return {
      ...common,
      hand_off: tool({
        description: "Tell coaches to update their memory after this message. goal = true when a new goal was set.",
        inputSchema: z.object({ coaches: z.array(z.enum(["gym", "food"])).min(1), goal: z.boolean().optional() }),
        execute: async ({ coaches, goal }) => {
          out.handoff = { coaches: [...new Set([...(out.handoff?.coaches ?? []), ...coaches])] as CoachSlug[], goal: Boolean(goal || out.handoff?.goal) };
          return { ok: true };
        },
      }),
      set_goal: tool({
        description: "Save the user's goal: target weight, the look in a short phrase, focus muscles and the goal photo key.",
        inputSchema: z.object({ target_kg: z.number().nullable(), look: z.string(), focus: z.array(z.enum(MUSCLES)), photo_key: z.string().nullable() }),
        execute: async ({ target_kg, look, focus, photo_key }) => {
          host.setGoal({ target_kg, look, focus, photo: photo_key, set_on: journalDate });
          return { ok: true };
        },
      }),
      set_summary: tool({
        description: "Replace the one-sentence summary of today shown at the top of the app (under 90 characters).",
        inputSchema: z.object({ text: z.string().max(140) }),
        execute: async ({ text }) => {
          host.setSummary(text);
          return { ok: true };
        },
      }),
    };
  }
  return {
    ...common,
    write_memory: tool({
      description: "Overwrite one of your own memory notes (e.g. next.md, program.md, targets.md, day/YYYY-MM-DD.md).",
      inputSchema: z.object({ path: z.string().regex(/^[a-z0-9_\-/.]+\.md$/i), content: z.string() }),
      execute: async ({ path, content }) => {
        host.memoryWrite(coach, path, content);
        out.wrote.add("memory"); // the chat says "notes updated" only after a real write
        return { ok: true };
      },
    }),
    set_day_tasks: tool({
      description: "Set your 1–3 tasks for the user's day (date YYYY-MM-DD). This is the most visible thing in the app: the user opens it and sees only their state and these tasks. Each task is one concrete, checkable action for that day, sized to last night's recovery and sleep and yesterday's data. title: a plain imperative about the body, under 36 characters, no numbers (e.g. 'Light pull session', 'Eat your protein', 'Be in bed early'). Never an app chore such as logging: the user only talks to the coach. Everyday words only ('meals', not 'boxes'; 'protein', not 'macros'). target: the checkable number or time (e.g. '10 sets · RIR 3', '160 g', 'by 00:30 tonight', '9 000 steps'), or null. why: one short plain clause, under 60 characters, that sharpens the action (e.g. 'Normal meals, no extra cuts or catch-up'), no dates, no exact numbers, no jargon; null when it would only restate last night's sleep or recovery, which the app already shows above the plan. Replaces your open tasks for that date.",
      inputSchema: z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        tasks: z.array(z.object({ kind: z.enum(TASK_KINDS), title: z.string().max(40), target: z.string().max(24).nullable(), why: z.string().max(80).nullable() })).min(1).max(3),
      }),
      execute: async ({ date, tasks }) => ({ ok: true, tasks: host.setTasks(coach, date, tasks) }),
    }),
    note_to_coach: tool({
      description: "Leave a short note for another coach (e.g. food → gym after an over-plan day). At most one per message.",
      inputSchema: z.object({ to: z.enum(["gym", "food"]), why: z.string(), ask: z.string() }),
      execute: async ({ to, why, ask }) => {
        if (to === coach) return { error: "Notes go to the other coach." };
        if (out.notes.some((n) => n.from === coach)) return { error: "Only one note per message." };
        out.notes.push({ from: coach, to, why, ask });
        return { ok: true };
      },
    }),
  };
}

/** A short line for the chat's step list, or null for quiet tools. */
export function describeTool(name: string, input: any): string | null {
  if (name === "write_journal") {
    const t = writeTarget(String(input?.sql ?? ""));
    return ({ meals: "Logging meal", workouts: "Logging workout", sets: "Logging sets", weights: "Logging weight", diary: "Saving a note", health_daily: "Logging sleep and recovery", body_estimates: "Estimating body" } as Record<string, string>)[t ?? ""] ?? "Updating journal";
  }
  if (name === "query_journal") return "Checking the journal";
  if (name === "search_memory") return "Searching your history";
  if (name === "hand_off") return "Handing off to coaches";
  if (name === "set_goal") return "Setting the goal";
  if (name === "set_day_tasks") return "Setting today's tasks";
  if (name === "mark_task") return input?.status === "done" ? "Ticking off a task" : input?.status === "missed" ? "Marking a task missed" : "Updating a task";
  if (name === "write_memory") return `Updating ${String(input?.path ?? "notes").replace(/\.md$/, "")}`;
  return null;
}
