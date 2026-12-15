// Memory search by meaning (RAG): diary, meals, chat and coach notes become vectors; questions find the closest ones.
// Exact numbers stay with SQL (query_journal); this is for "when did I…", "what did I say about…", feelings and patterns.
import type { Db, Row } from "./core/db.ts";

const MODEL = "@cf/baai/bge-m3"; // multilingual (Ukrainian and English), 1024 dimensions
const CHUNK = 900; // characters; one diary entry or reply rarely needs more than one chunk
const BATCH = 32;

export const RAG_SCHEMA = `
CREATE TABLE IF NOT EXISTS rag (
  id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, ref TEXT NOT NULL, part INTEGER NOT NULL DEFAULT 0,
  date TEXT, text TEXT NOT NULL, vec BLOB NOT NULL, UNIQUE (source, ref, part)
);
`;

type Item = { source: string; ref: string; date: string | null; text: string };

/** Everything worth finding by meaning. New sources only need a query here. */
function collect(db: Db): Item[] {
  const items: Item[] = [];
  for (const r of db.prepare("SELECT id, date, time, mood, energy, text FROM diary").all())
    items.push({ source: "diary", ref: String(r.id), date: r.date, text: `${r.date} ${r.time ?? ""} diary${r.mood ? `, mood ${r.mood}` : ""}${r.energy ? `, energy ${r.energy}/5` : ""}: ${r.text ?? ""}` });
  for (const r of db.prepare("SELECT id, date, time, name, kcal, protein_g, source FROM meals").all())
    items.push({ source: "meal", ref: String(r.id), date: r.date, text: `${r.date} ${r.time ?? ""} meal: ${r.name} (${Math.round(r.kcal ?? 0)} kcal, ${Math.round(r.protein_g ?? 0)} g protein, ${r.source})` });
  for (const r of db.prepare("SELECT id, role, coach, text, transcript, created_at FROM messages WHERE status = 'done'").all()) {
    const text = [r.text, r.transcript].filter(Boolean).join("\n").trim();
    if (text.length < 8) continue;
    items.push({ source: "chat", ref: r.id, date: String(r.created_at).slice(0, 10), text: `${String(r.created_at).slice(0, 16).replace("T", " ")} ${r.role === "user" ? "user" : r.coach ?? "coach"}: ${text}` });
  }
  for (const r of db.prepare("SELECT coach, path, content, updated_at FROM memory WHERE coach != 'shared'").all())
    items.push({ source: "note", ref: `${r.coach}/${r.path}`, date: /(\d{4}-\d{2}-\d{2})/.exec(r.path)?.[1] ?? String(r.updated_at).slice(0, 10), text: `${r.coach} coach note ${r.path}:\n${r.content}` });
  return items;
}

const chunks = (text: string) => {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += CHUNK) out.push(text.slice(i, i + CHUNK));
  return out.length ? out : [""];
};

async function embed(ai: Ai, texts: string[]): Promise<Float32Array[]> {
  const res = (await ai.run(MODEL, { text: texts, truncate_inputs: true })) as { data?: number[][]; response?: number[][] };
  const rows = res.data ?? res.response ?? [];
  return rows.map((v) => {
    const f = new Float32Array(v);
    let n = 0;
    for (const x of f) n += x * x;
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < f.length; i++) f[i] /= n; // unit length, so a dot product is the cosine
    return f;
  });
}

/** Embeds whatever is new or changed. Returns how many chunks were written. */
export async function indexMemory(db: Db, ai: Ai): Promise<number> {
  const have = new Map<string, string>();
  for (const r of db.prepare("SELECT source, ref, part, text FROM rag").all()) have.set(`${r.source}|${r.ref}|${r.part}`, r.text);
  const todo: { source: string; ref: string; part: number; date: string | null; text: string }[] = [];
  const live = new Set<string>();
  for (const it of collect(db)) {
    chunks(it.text).forEach((text, part) => {
      const key = `${it.source}|${it.ref}|${part}`;
      live.add(key);
      if (have.get(key) !== text) todo.push({ source: it.source, ref: it.ref, part, date: it.date, text });
    });
  }
  // Rows whose source was deleted or shortened are dropped, so search never returns something that is gone.
  for (const key of have.keys()) {
    if (live.has(key)) continue;
    const [source, ref, part] = key.split("|");
    db.prepare("DELETE FROM rag WHERE source = ? AND ref = ? AND part = ?").run(source, ref, Number(part));
  }
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const vecs = await embed(ai, batch.map((b) => b.text));
    batch.forEach((b, j) => {
      db.prepare("INSERT INTO rag (source, ref, part, date, text, vec) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(source, ref, part) DO UPDATE SET date = excluded.date, text = excluded.text, vec = excluded.vec")
        .run(b.source, b.ref, b.part, b.date, b.text, vecs[j].buffer as ArrayBuffer);
    });
  }
  return todo.length;
}

export type Hit = { source: string; date: string | null; text: string; score: number };

/** The k entries closest in meaning to the query, optionally limited to sources and a date range. */
export async function searchMemory(db: Db, ai: Ai, query: string, opts: { k?: number; sources?: string[]; from?: string; to?: string } = {}): Promise<Hit[]> {
  const [q] = await embed(ai, [query]);
  const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const hits: Hit[] = [];
  for (const r of db.prepare("SELECT source, date, text, vec FROM rag").all() as Row[]) {
    if (opts.sources?.length && !opts.sources.includes(r.source)) continue;
    if (opts.from && r.date && r.date < opts.from) continue;
    if (opts.to && r.date && r.date > opts.to) continue;
    const v = new Float32Array(r.vec as ArrayBuffer);
    let s = 0;
    for (let i = 0; i < v.length; i++) s += v[i] * q[i];
    // A small bonus for exact words keeps names and rare terms ("Snickers", "RDL") from losing to near-synonyms.
    const lower = String(r.text).toLowerCase();
    s += 0.03 * words.filter((w) => lower.includes(w)).length;
    hits.push({ source: r.source, date: r.date, text: r.text, score: Math.round(s * 1000) / 1000 });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, opts.k ?? 8);
}
