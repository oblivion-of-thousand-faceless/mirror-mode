// Runs the user's own, unmodified `claude` CLI on their own subscription, one coach folder at a time.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { createWriteStream } from "node:fs";
import { join } from "node:path";
import { paths, type Config } from "./config.ts";
import { getSession, setSession } from "./db.ts";

export type ToolEvent = { tool: string; input: Record<string, unknown> };
export type RunResult = { text: string; sessionId: string; isError: boolean; durationMs: number };

const queues = new Map<string, Promise<unknown>>();

// One run at a time per coach: a session can't be resumed twice in parallel.
function serial<T>(key: string, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(job);
  queues.set(key, next);
  return next;
}

export function runCoach(
  cfg: Config,
  opts: { coach: string; date: string; prompt: string; model: string; onTool?: (e: ToolEvent) => void },
): Promise<RunResult> {
  return serial(opts.coach, () => runOnce(cfg, opts));
}

function runOnce(
  cfg: Config,
  opts: { coach: string; date: string; prompt: string; model: string; onTool?: (e: ToolEvent) => void },
): Promise<RunResult> {
  // A fresh session per coach per day keeps context small; memory files carry the continuity.
  const key = `${opts.coach}:${opts.date}`;
  const existing = getSession(key);
  const sessionArgs = existing ? ["--resume", existing] : ["--session-id", randomUUID()];
  const args = [
    "-p",
    "--output-format", "stream-json",
    "--verbose",
    "--setting-sources", "project",
    "--strict-mcp-config",
    "--model", opts.model,
    "--add-dir", paths.home,
    "--allowedTools", "Read", "Write", "Edit", "Glob", "Grep", "Bash(sqlite3:*)", "Bash(date:*)", "Bash(ls:*)", "Bash(mkdir:*)", "Bash(cat:*)", "Bash(cp:*)",
    ...sessionArgs,
  ];
  const started = Date.now();
  const log = createWriteStream(join(paths.logs, `claude-${opts.date}.jsonl`), { flags: "a" });

  return new Promise((resolve, reject) => {
    const child = spawn(cfg.claudeBin, args, { cwd: join(paths.coaches, opts.coach), env: { ...process.env, MIRROR_HOME: paths.home } });
    child.stdin.end(opts.prompt);
    let result: RunResult | null = null;
    let stderr = "";

    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000);
      reject(new Error(`claude timed out after ${Math.round(cfg.runTimeoutMs / 1000)} s (${opts.coach})`));
    }, cfg.runTimeoutMs);

    createInterface({ input: child.stdout }).on("line", (line) => {
      log.write(`${JSON.stringify({ coach: opts.coach, line })}\n`);
      let ev: any;
      try {
        ev = JSON.parse(line);
      } catch {
        return;
      }
      if (ev.type === "system" && ev.subtype === "init" && ev.session_id) setSession(key, ev.session_id);
      if (ev.type === "assistant") {
        for (const c of ev.message?.content ?? []) {
          if (c.type === "tool_use") opts.onTool?.({ tool: c.name, input: c.input ?? {} });
        }
      }
      if (ev.type === "result") {
        if (ev.session_id) setSession(key, ev.session_id);
        result = { text: String(ev.result ?? "").trim(), sessionId: ev.session_id, isError: Boolean(ev.is_error), durationMs: Date.now() - started };
      }
    });
    child.stderr.on("data", (d) => (stderr += d.toString()));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      log.end();
      if (result) resolve(result);
      else reject(new Error(`claude exited ${code}: ${stderr.slice(-400)}`));
    });
  });
}

// Turns raw tool calls into steps a person can read on the phone.
export function describeTool(e: ToolEvent): string | null {
  const s = JSON.stringify(e.input);
  const path = String(e.input.file_path ?? e.input.path ?? "");
  if (e.tool === "Read") {
    if (/\.(jpe?g|png|heic|webp)$/i.test(path)) return "Looking at photo";
    if (/ABOUT_ME|CLAUDE\.md|schema/.test(path)) return null;
    if (/memory/.test(path)) return "Reading memory";
    if (/boxes\.md/.test(path)) return "Checking box catalog";
    return "Reading notes";
  }
  if (e.tool === "Bash") {
    const cmd = String(e.input.command ?? "");
    if (/sqlite3/.test(cmd) && /INSERT/i.test(cmd)) {
      if (/INTO\s+meals/i.test(cmd)) return "Logging meal";
      if (/INTO\s+(workouts|sets)/i.test(cmd)) return "Logging workout";
      if (/INTO\s+weights/i.test(cmd)) return "Logging weight";
      if (/INTO\s+diary/i.test(cmd)) return "Saving to diary";
      return "Writing to journal";
    }
    if (/sqlite3/.test(cmd)) return "Checking history";
    return null;
  }
  if (e.tool === "Write" || e.tool === "Edit") {
    if (/outbox/.test(path)) return "Handing off to coaches";
    if (/memory/.test(path)) return "Updating memory";
    if (/CLAUDE\.md/.test(path)) return "Writing coach profile";
    return "Writing notes";
  }
  if (e.tool === "Glob" || e.tool === "Grep") return /memory/.test(s) ? "Reading memory" : null;
  return null;
}
