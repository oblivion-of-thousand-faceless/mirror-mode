// A tiny prepared-statement interface, so the journal logic runs the same on Durable Object SQLite and in tests.

export type Row = Record<string, any>;
export type Stmt = { all(...args: unknown[]): Row[]; get(...args: unknown[]): Row | undefined; run(...args: unknown[]): number };
export type Db = { prepare(sql: string): Stmt; exec(sql: string): void };

/** Wraps a Durable Object's `ctx.storage.sql`. `run` returns rows written. */
export function durableDb(sql: SqlStorage): Db {
  const cursor = (q: string, args: unknown[]) => sql.exec(q, ...(args as (string | number | null | ArrayBuffer)[]));
  return {
    prepare: (q) => ({
      all: (...args) => cursor(q, args).toArray() as Row[],
      get: (...args) => (cursor(q, args).toArray()[0] as Row | undefined),
      run: (...args) => cursor(q, args).rowsWritten,
    }),
    // Runs a script of several statements (schema). SqlStorage.exec runs them one by one when separated by semicolons.
    exec: (script) => {
      for (const stmt of script.split(/;\s*(?:\n|$)/).map((s) => s.replace(/--[^\n]*/g, "").trim()).filter(Boolean)) sql.exec(stmt);
    },
  };
}
