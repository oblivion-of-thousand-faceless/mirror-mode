import { DatabaseSync } from "node:sqlite";
import { paths } from "./config.ts";

export type Attachment = { kind: "photo" | "audio"; file: string; mime: string; durationSec?: number };
export type Step = { id: string; label: string; state: "running" | "done" | "error"; detail?: string };
export type Message = {
  seq: number;
  id: string;
  thread: string;
  role: "user" | "coach" | "system";
  coach: string | null;
  text: string;
  transcript: string | null;
  attachments: Attachment[];
  status: "queued" | "processing" | "done" | "error";
  steps: Step[];
  replyTo: string | null;
  createdAt: string;
  updatedAt: string;
};

const db = new DatabaseSync(paths.commDb);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT UNIQUE NOT NULL,
  thread TEXT NOT NULL DEFAULT 'main',
  role TEXT NOT NULL,
  coach TEXT,
  text TEXT NOT NULL DEFAULT '',
  transcript TEXT,
  attachments TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL,
  steps TEXT NOT NULL DEFAULT '[]',
  reply_to TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  key TEXT PRIMARY KEY,          -- coach:date
  session_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`);

type Row = Record<string, unknown>;
const toMessage = (r: Row): Message => ({
  seq: r.seq as number,
  id: r.id as string,
  thread: r.thread as string,
  role: r.role as Message["role"],
  coach: (r.coach as string) ?? null,
  text: r.text as string,
  transcript: (r.transcript as string) ?? null,
  attachments: JSON.parse(r.attachments as string),
  status: r.status as Message["status"],
  steps: JSON.parse(r.steps as string),
  replyTo: (r.reply_to as string) ?? null,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string,
});

export function insertMessage(m: Omit<Message, "seq" | "createdAt" | "updatedAt">): Message {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO messages (id, thread, role, coach, text, transcript, attachments, status, steps, reply_to, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(m.id, m.thread, m.role, m.coach, m.text, m.transcript, JSON.stringify(m.attachments), m.status, JSON.stringify(m.steps), m.replyTo, now, now);
  return getMessage(m.id)!;
}

export function getMessage(id: string): Message | null {
  const r = db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as Row | undefined;
  return r ? toMessage(r) : null;
}

export function updateMessage(id: string, patch: Partial<Pick<Message, "text" | "transcript" | "status" | "steps" | "coach" | "attachments">>): Message {
  const cur = getMessage(id);
  if (!cur) throw new Error(`message ${id} not found`);
  const next = { ...cur, ...patch };
  db.prepare(
    `UPDATE messages SET text = ?, transcript = ?, status = ?, steps = ?, coach = ?, attachments = ?, updated_at = ?, seq = seq WHERE id = ?`,
  ).run(next.text, next.transcript, next.status, JSON.stringify(next.steps), next.coach, JSON.stringify(next.attachments), new Date().toISOString(), id);
  return getMessage(id)!;
}

export function listMessages(thread: string, afterSeq: number, limit: number): Message[] {
  const rows = db
    .prepare("SELECT * FROM messages WHERE thread = ? AND seq > ? ORDER BY seq ASC LIMIT ?")
    .all(thread, afterSeq, limit) as Row[];
  return rows.map(toMessage);
}

export function lastMessages(thread: string, limit: number): Message[] {
  const rows = db
    .prepare("SELECT * FROM (SELECT * FROM messages WHERE thread = ? ORDER BY seq DESC LIMIT ?) ORDER BY seq ASC")
    .all(thread, limit) as Row[];
  return rows.map(toMessage);
}

export function getSession(key: string): string | null {
  const r = db.prepare("SELECT session_id FROM sessions WHERE key = ?").get(key) as Row | undefined;
  return r ? (r.session_id as string) : null;
}

export function setSession(key: string, sessionId: string) {
  db.prepare("INSERT OR REPLACE INTO sessions (key, session_id, created_at) VALUES (?, ?, ?)").run(key, sessionId, new Date().toISOString());
}

export function markInterruptedAsError() {
  const rows = db.prepare("SELECT id, steps FROM messages WHERE status IN ('queued','processing')").all() as Row[];
  for (const r of rows) {
    const steps = (JSON.parse(r.steps as string) as Step[]).map((s) => (s.state === "running" ? { ...s, state: "error" as const } : s));
    db.prepare("UPDATE messages SET status = 'error', steps = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(steps), new Date().toISOString(), r.id as string);
  }
}
