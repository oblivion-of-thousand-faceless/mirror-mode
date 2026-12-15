import { DatabaseSync } from "node:sqlite";
// Installs the agent home (~/MirrorMode) from the template on first run and keeps it in shape.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { paths } from "./config.ts";

const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), "..", "template");

export type Coach = { slug: string; title: string; color: string; builtIn: boolean };

// The coaches the app ships with. Adding coaches from the chat is intentionally not supported yet.
const COACHES: Coach[] = [
  { slug: "orchestrator", title: "Orchestrator", color: "ink", builtIn: true },
  { slug: "gym", title: "Gym coach", color: "load", builtIn: true },
  { slug: "food", title: "Nutrition coach", color: "deficit", builtIn: true },
];

function projectSettings() {
  // Loaded with --setting-sources project. Coaches may read anything in the home,
  // write memory, and use sqlite3. Nothing else.
  return {
    permissions: {
      allow: [
        `Read(${paths.home}/**)`,
        `Write(${paths.home}/**)`,
        `Edit(${paths.home}/**)`,
        "Glob",
        "Grep",
        "Bash(sqlite3:*)",
        "Bash(date:*)",
        "Bash(ls:*)",
        "Bash(mkdir:*)",
        "Bash(cat:*)",
        "Bash(cp:*)",
      ],
      deny: ["WebFetch", "WebSearch"],
    },
  };
}

export function ensureCoachFolder(slug: string) {
  const dir = join(paths.coaches, slug);
  for (const sub of ["memory/day", "memory/week", "memory/month", ".claude"]) {
    mkdirSync(join(dir, sub), { recursive: true });
  }
  writeFileSync(join(dir, ".claude", "settings.json"), JSON.stringify(projectSettings(), null, 2));
  return dir;
}

export function installHome() {
  // Shared files: copy only if missing, never overwrite what agents have edited.
  for (const f of readdirSync(join(TEMPLATE, "shared"))) {
    const dst = join(paths.shared, f.replace(".example.md", ".md"));
    if (!existsSync(dst)) cpSync(join(TEMPLATE, "shared", f), dst);
  }
  for (const { slug } of COACHES) {
    const dir = ensureCoachFolder(slug);
    const dst = join(dir, "CLAUDE.md");
    if (!existsSync(dst)) cpSync(join(TEMPLATE, "coaches", slug, "CLAUDE.md"), dst);
    // The evidence base is reference material, never edited by agents: always refresh it from the template.
    const kb = join(TEMPLATE, "coaches", slug, "knowledge.md");
    if (existsSync(kb)) cpSync(kb, join(dir, "knowledge.md"));
  }
  mkdirSync(join(paths.home, "goal"), { recursive: true });
  mkdirSync(join(paths.home, "profile"), { recursive: true });
  execFileSync("sqlite3", [paths.journalDb], { input: readFileSync(join(TEMPLATE, "shared", "schema.sql")) });
  cpSync(join(TEMPLATE, "shared", "schema.sql"), join(paths.shared, "schema.sql")); // agents read the current schema
  migrate();
}

/** Columns added after a journal was first created. CREATE TABLE IF NOT EXISTS never adds them. */
function migrate() {
  const added: [string, string][] = [
    ["health_daily", "bedtime TEXT"], ["health_daily", "wake_time TEXT"],
    ["health_daily", "sleep_performance INTEGER"], ["health_daily", "sleep_consistency INTEGER"],
  ];
  const db = new DatabaseSync(paths.journalDb);
  try {
    for (const [table, col] of added) {
      const name = col.split(" ")[0];
      const has = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === name);
      if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col}`);
    }
  } finally {
    db.close();
  }
}

export function listCoaches(): Coach[] {
  return COACHES;
}
