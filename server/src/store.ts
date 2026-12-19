// One person's SQLite. Every change an agent makes goes through `Store.change`, which records what was there before,
// so a receipt can always put it back.

export type Row = Record<string, any>;

// Tables whose rows carry `rev` and `deleted`. `rev` names a version of the content: undo restores the old number together
// with the old content, so undoing a correction makes the original entry undoable again.
export type DocTable = "entries" | "habits" | "plans" | "plan_items" | "constraints" | "docs" | "memory" | "receipts";
export type Change = { table: DocTable; id: string; before: Row | null; rev: number };

const MIGRATIONS = [`
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE docs (id TEXT PRIMARY KEY, data TEXT NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE memory (id TEXT PRIMARY KEY, text TEXT NOT NULL, created_at TEXT NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
CREATE TABLE messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, rev INTEGER NOT NULL, id TEXT UNIQUE NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', transcript TEXT,
  attachments TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL, activity TEXT, reply_to TEXT, about TEXT, attempt INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE INDEX messages_rev ON messages (rev);
CREATE TABLE receipts (
  id TEXT PRIMARY KEY, message_id TEXT NOT NULL, user_message_id TEXT NOT NULL, attempt INTEGER NOT NULL, tool TEXT NOT NULL, dedupe TEXT NOT NULL,
  area TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT, undoable INTEGER NOT NULL, undone INTEGER NOT NULL DEFAULT 0,
  changes TEXT NOT NULL, at TEXT NOT NULL, sort INTEGER NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX receipts_dedupe ON receipts (user_message_id, dedupe);
CREATE INDEX receipts_message ON receipts (message_id);
CREATE TABLE entries (
  id TEXT PRIMARY KEY, area TEXT NOT NULL, kind TEXT NOT NULL, date TEXT NOT NULL, time TEXT, data TEXT NOT NULL, source TEXT NOT NULL, external_id TEXT,
  photo_key TEXT, message_id TEXT, created_at TEXT NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX entries_date ON entries (date);
CREATE UNIQUE INDEX entries_external ON entries (source, external_id) WHERE external_id IS NOT NULL;
CREATE TABLE health_days (
  date TEXT NOT NULL, source TEXT NOT NULL, sleep_min INTEGER, bedtime TEXT, wake TEXT, hrv_sdnn REAL, hrv_rmssd REAL, rhr REAL, steps INTEGER,
  active_kcal REAL, weight_kg REAL, updated_at TEXT NOT NULL, PRIMARY KEY (date, source)
);
CREATE TABLE habits (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, icon TEXT NOT NULL, per_week INTEGER, created_on TEXT NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE plans (
  id TEXT PRIMARY KEY, version INTEGER NOT NULL, headline TEXT, reason TEXT, created_at TEXT NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE plan_items (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, area TEXT NOT NULL, title TEXT NOT NULL, target TEXT, why TEXT, at_time TEXT, is_main INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', note TEXT, sort INTEGER NOT NULL, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX plan_items_date ON plan_items (date);
CREATE TABLE constraints (
  id TEXT PRIMARY KEY, text TEXT NOT NULL, area TEXT NOT NULL, blocks INTEGER NOT NULL DEFAULT 0, from_date TEXT NOT NULL, until TEXT NOT NULL,
  rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE jobs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref TEXT NOT NULL, state TEXT NOT NULL, run_at INTEGER NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE usage (day TEXT NOT NULL, what TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, what));
`, `
-- sensor = 1 marks text an agent wrote while it could see sensor data. It is kept from the agents once that is switched off.
ALTER TABLE messages ADD COLUMN sensor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE memory ADD COLUMN sensor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plans ADD COLUMN sensor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE plan_items ADD COLUMN sensor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE receipts ADD COLUMN content TEXT NOT NULL DEFAULT '';
ALTER TABLE jobs ADD COLUMN started_at INTEGER;
INSERT OR IGNORE INTO meta (key, value) SELECT 'sensorSeen', 'true' WHERE EXISTS (SELECT 1 FROM health_days);
INSERT OR IGNORE INTO meta (key, value) SELECT 'mediaPrefix', '"u/' || json_extract(value, '$') || '/"' FROM meta WHERE key = 'userId';
-- Where older text came from is unknown, so with any sensor data around it counts as derived from it.
UPDATE messages SET sensor = 1 WHERE role = 'mirror' AND EXISTS (SELECT 1 FROM health_days);
UPDATE memory SET sensor = 1 WHERE EXISTS (SELECT 1 FROM health_days);
UPDATE plans SET sensor = 1 WHERE EXISTS (SELECT 1 FROM health_days);
UPDATE plan_items SET sensor = 1 WHERE EXISTS (SELECT 1 FROM health_days);
`, `
-- 1 when a limit (an injury, "no training today") took the item off, so it is not read as something that does not suit the person.
ALTER TABLE plan_items ADD COLUMN limited INTEGER NOT NULL DEFAULT 0;
`, `
-- Ids and numbers of the exercises as JSON; every word the app shows is looked up when it asks.
ALTER TABLE plan_items ADD COLUMN workout TEXT;
-- Which parts of the body a limit is about. NULL in rows from before: then the words are read again.
ALTER TABLE constraints ADD COLUMN regions TEXT;
`];

export class Store {
  #tx = 0;
  #changes: Change[] | null = null;

  constructor(private storage: DurableObjectStorage) {}

  migrate() {
    const sql = this.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS schema_version (v INTEGER NOT NULL)");
    const have = (sql.exec("SELECT MAX(v) AS v FROM schema_version").one().v as number | null) ?? 0;
    for (let v = have; v < MIGRATIONS.length; v++) {
      this.storage.transactionSync(() => {
        sql.exec(MIGRATIONS[v]!);
        sql.exec("INSERT INTO schema_version (v) VALUES (?)", v + 1);
      });
    }
  }

  all<T = Row>(q: string, ...args: unknown[]): T[] { return this.storage.sql.exec(q, ...(args as SqlStorageValue[])).toArray() as T[]; }
  get<T = Row>(q: string, ...args: unknown[]): T | undefined { return this.all<T>(q, ...args)[0]; }
  run(q: string, ...args: unknown[]) { this.storage.sql.exec(q, ...(args as SqlStorageValue[])).toArray(); }

  tx<T>(fn: () => T): T {
    // Nested calls join the outer transaction.
    if (this.#tx > 0) return fn();
    this.#tx++;
    try {
      return this.storage.transactionSync(fn);
    } finally {
      this.#tx--;
    }
  }

  // ---- small values the agents cannot reach through tools
  meta<T>(key: string): T | null {
    const r = this.get<{ value: string }>("SELECT value FROM meta WHERE key = ?", key);
    return r ? (JSON.parse(r.value) as T) : null;
  }
  setMeta(key: string, value: unknown) {
    this.run("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, JSON.stringify(value));
  }
  secret(key: string) { return this.get<{ value: string }>("SELECT value FROM secrets WHERE key = ?", key)?.value ?? null; }
  setSecret(key: string, value: string | null) {
    if (value === null) this.run("DELETE FROM secrets WHERE key = ?", key);
    else this.run("INSERT INTO secrets (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
  }
  /** Next value of a counter that survives restarts. */
  bump(key: "rev" | "data" | "facts") {
    const n = (this.meta<number>(key) ?? 0) + 1;
    this.setMeta(key, n);
    return n;
  }

  /** Runs writes that the surrounding receipt does not own, because they follow from it and are made again whenever it changes. */
  unrecorded<T>(fn: () => T): T {
    const outer = this.#changes;
    this.#changes = null;
    try { return fn(); } finally { this.#changes = outer; }
  }
  /** Whether the receipt being written has already touched this row. */
  touches(table: DocTable, id: string) { return Boolean(this.#changes?.some((c) => c.table === table && c.id === id)); }

  // ---- reversible rows

  /** Runs writes in one transaction and returns what they replaced. */
  record<T>(fn: () => T): { result: T; changes: Change[] } {
    return this.tx(() => {
      const outer = this.#changes;
      this.#changes = [];
      try {
        const result = fn();
        return { result, changes: this.#changes };
      } finally {
        this.#changes = outer;
      }
    });
  }

  row(table: DocTable, id: string) { return this.get(`SELECT * FROM ${table} WHERE id = ?`, id); }

  insert(table: DocTable, row: Row & { id: string }) {
    this.#write(table, { ...row, rev: 1, deleted: 0 });
    this.#changes?.push({ table, id: row.id, before: null, rev: 1 });
  }
  patch(table: DocTable, id: string, patch: Row) {
    const before = this.row(table, id);
    if (!before) throw new Error(`no ${table} row`);
    const rev = (before.rev as number) + 1;
    this.#write(table, { ...before, ...patch, rev });
    this.#changes?.push({ table, id, before, rev });
  }
  remove(table: DocTable, id: string) { this.patch(table, id, { deleted: 1 }); }

  doc<T>(id: string): T | null {
    const r = this.row("docs", id);
    return r && !r.deleted ? (JSON.parse(r.data) as T) : null;
  }
  setDoc(id: string, data: unknown) {
    if (this.row("docs", id)) this.patch("docs", id, { data: JSON.stringify(data), deleted: 0 });
    else this.insert("docs", { id, data: JSON.stringify(data) });
  }

  /** Puts everything back, or returns false and touches nothing when any row was edited since. */
  revert(changes: Change[]): boolean {
    return this.tx(() => {
      // A row changed twice in one receipt must match its last change only.
      const last = new Map(changes.map((c) => [`${c.table}/${c.id}`, c]));
      for (const c of last.values()) if (this.row(c.table, c.id)?.rev !== c.rev) return false;
      for (const c of [...changes].reverse()) {
        if (c.before) this.#write(c.table, c.before);
        else this.run(`UPDATE ${c.table} SET deleted = 1, rev = rev + 1 WHERE id = ?`, c.id);
      }
      return true;
    });
  }

  // Column names come from this code and from rows it read, never from a request or a model.
  #write(table: DocTable, row: Row) {
    const cols = Object.keys(row);
    this.run(`INSERT OR REPLACE INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`, ...cols.map((c) => row[c]));
  }
}
