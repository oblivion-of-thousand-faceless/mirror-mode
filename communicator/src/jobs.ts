// Things that happen without a message: the morning brief, outlook changes and WHOOP sync.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { paths, type Config } from "./config.ts";
import { insertMessage } from "./db.ts";
import { projectionShift, type ProjectionPoint } from "./insights.ts";
import { bus } from "./pipeline.ts";
import { buildProfile } from "./profile.ts";
import { syncWhoop } from "./health.ts";
import { journalDate, localParts } from "./time.ts";

const stateFile = join(paths.home, "profile", "jobs.json");
type OutlookInputs = { intake: number | null; deficit: number; sessions: number; protein: number };
type JobState = {
  briefDate?: string; whoopAt?: number;
  outlook?: ProjectionPoint | null; outlookInputs?: OutlookInputs; outlookModel?: number; outlookNotifiedAt?: number; outlookBetter?: boolean;
};
/** Bump when the forecast model changes, so the next check re-baselines instead of reporting the model change as progress. */
const OUTLOOK_MODEL = 2;

function load(): JobState {
  try {
    return JSON.parse(readFileSync(stateFile, "utf8"));
  } catch {
    return {};
  }
}
function save(s: JobState) {
  writeFileSync(stateFile, JSON.stringify(s, null, 2));
}

function post(text: string, coach = "orchestrator") {
  const m = insertMessage({ id: randomUUID(), thread: "main", role: "coach", coach, text, transcript: null, attachments: [], status: "done", steps: [], replyTo: null });
  bus.emit("message", m);
  return m;
}

const g = (n: number) => Math.round(n).toLocaleString("en-US").replace(/,/g, " ");

/** The one message a day that tells the user how to run today. */
export function morningBrief(cfg: Config, force = false) {
  const s = load();
  const today = journalDate(cfg.timezone);
  if (!force && s.briefDate === today) return null;
  const p = buildProfile(cfg);
  const e = p.energy;
  const head = p.next.gym[0]?.replace(/\*\*/g, "") ?? null;
  const lines = [
    `**Energy ${e.score}%** · ${e.train.text}`,
    e.eat.text,
    e.why,
    head ? `Gym: ${head}` : null,
  ].filter(Boolean);
  s.briefDate = today;
  save(s);
  return post(lines.join("\n"));
}

/** Tells the user when the 6-month outlook moved because of recent days, both ways. */
export function checkOutlook(cfg: Config) {
  const p = buildProfile(cfg);
  if (!p.projection.unlocked) return null;
  const six = p.projection.points.at(-1)!;
  const inputs: OutlookInputs = { intake: p.projection.intakeKcal, deficit: p.projection.dailyDeficitKcal, sessions: p.projection.sessionsPerWeek, protein: p.projection.proteinPerKg };
  const s = load();
  if (!s.outlook || !s.outlookInputs || s.outlookModel !== OUTLOOK_MODEL) {
    Object.assign(s, { outlook: six, outlookInputs: inputs, outlookModel: OUTLOOK_MODEL });
    save(s);
    return null;
  }
  const shift = projectionShift(s.outlook, six);
  if (!shift) return null;
  // At most one note a week, so a single heavy day doesn't turn into a lecture; a turn the other way is always told.
  const weekAgo = Date.now() - 7 * 24 * 3600_000;
  if ((s.outlookNotifiedAt ?? 0) > weekAgo && s.outlookBetter === shift.better) return null;
  const before = s.outlookInputs, prev = s.outlook;
  Object.assign(s, { outlook: six, outlookInputs: inputs, outlookNotifiedAt: Date.now(), outlookBetter: shift.better });
  save(s);
  return post(outlookText(shift.better, prev, six, before, inputs, cfg.plan.kcal));
}

/** The note itself: what moved, which habit moved it (only causes that point the same way), what to do next. */
export function outlookText(better: boolean, prev: ProjectionPoint, six: ProjectionPoint, before: OutlookInputs, now: OutlookInputs, planKcal: number) {
  const causes: string[] = [];
  const dEat = before.intake != null && now.intake != null ? now.intake - before.intake : 0; // positive = eating more
  if (Math.abs(dEat) >= 150 && (dEat > 0) !== better) causes.push(`eating ${g(now.intake!)} kcal a day, ${dEat > 0 ? "up" : "down"} from ${g(before.intake!)}`);
  const dS = now.sessions - before.sessions;
  if (Math.abs(dS) >= 0.5 && (dS > 0) === better) causes.push(`${now.sessions.toFixed(1)} sessions a week, ${dS > 0 ? "up" : "down"} from ${before.sessions.toFixed(1)}`);
  const dP = now.protein - before.protein;
  if (Math.abs(dP) >= 0.2 && (dP > 0) === better) causes.push(`protein ${now.protein.toFixed(1)} g/kg, ${dP > 0 ? "up" : "down"} from ${before.protein.toFixed(1)}`);
  if (!causes.length) causes.push(better ? "the scale trend is falling faster than your logs suggest" : "the scale trend flattened while logs look the same");
  const next = better
    ? "Next: keep the same rhythm."
    : dEat >= 150 ? `Next: back to ${g(planKcal)} kcal a day and it returns.`
    : dS <= -0.5 ? "Next: back to your usual sessions and it returns."
    : "Next: 3 days on plan and it returns.";
  const dLean = Math.round((six.leanKg - prev.leanKg) * 10) / 10;
  return [
    `**6-month outlook ${better ? "improved" : "slipped"}:** ${prev.weightKg.toFixed(1)} → ${six.weightKg.toFixed(1)} kg · fat ${prev.bodyFatPct.toFixed(1)} → ${six.bodyFatPct.toFixed(1)}%${Math.abs(dLean) >= 0.3 ? ` · muscle ${dLean > 0 ? "+" : ""}${dLean} kg` : ""}`,
    `Cause: ${causes.join(", ")}.`,
    next,
  ].join("\n");
}

export function startJobs(cfg: Config) {
  const tick = async () => {
    try {
      const now = localParts(cfg.timezone);
      if (now.time >= cfg.morningTime) morningBrief(cfg);
      const s = load();
      if (cfg.whoop?.refreshToken && Date.now() - (s.whoopAt ?? 0) > 30 * 60_000) {
        s.whoopAt = Date.now();
        save(s);
        const r = await syncWhoop(cfg).catch((e) => (console.error("whoop", e.message), null));
        if (r) console.log(`whoop synced ${r.days} days from ${r.from} (sleep ${r.records.sleep}, recovery ${r.records.recovery}, cycles ${r.records.cycles})`);
      }
    } catch (e) {
      console.error("jobs", (e as Error).message);
    }
  };
  setInterval(tick, 60_000);
  void tick();

  // After every finished reply, re-check the outlook (debounced).
  let timer: NodeJS.Timeout | null = null;
  bus.on("message", (m) => {
    if (m.role !== "coach" || m.status !== "done" || m.replyTo === null) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        checkOutlook(cfg);
      } catch (e) {
        console.error("outlook", (e as Error).message);
      }
    }, 5_000);
  });
}

export function hasOutlookBaseline() {
  return existsSync(stateFile) && Boolean(load().outlook);
}
