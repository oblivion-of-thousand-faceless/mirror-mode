// Messages the agent writes on its own: the morning brief and the note when the 6-month outlook moves.
import { projectionShift, type ProjectionPoint } from "./core/insights.ts";

const g = (n: number) => Math.round(n).toLocaleString("en-US").replace(/,/g, " ");

/** The one message a day that tells the user how to run today. */
export function briefText(p: any) {
  const e = p.energy;
  const head = p.next.gym[0]?.replace(/\*\*/g, "") ?? null;
  return [`**Energy ${e.score}%** · ${e.train.text}`, e.eat.text, e.why, head ? `Gym: ${head}` : null].filter(Boolean).join("\n");
}

export type OutlookInputs = { intake: number | null; deficit: number; sessions: number; protein: number };
export type OutlookState = { outlook?: ProjectionPoint; inputs?: OutlookInputs; model?: number; notifiedAt?: number; better?: boolean };
/** Bump when the forecast model changes, so the next check re-baselines instead of reporting the model change as progress. */
const OUTLOOK_MODEL = 3;

/** Decides whether the 6-month outlook moved enough to tell the user. Returns the note (or null) and the state to keep. */
export function checkOutlook(p: any, s: OutlookState, planKcal: number, now = Date.now()): { text: string | null; state: OutlookState } {
  if (!p.projection.unlocked) return { text: null, state: s };
  const six = p.projection.points.at(-1) as ProjectionPoint;
  const inputs: OutlookInputs = { intake: p.projection.intakeKcal, deficit: p.projection.dailyDeficitKcal, sessions: p.projection.sessionsPerWeek, protein: p.projection.proteinPerKg };
  if (!s.outlook || !s.inputs || s.model !== OUTLOOK_MODEL) return { text: null, state: { outlook: six, inputs, model: OUTLOOK_MODEL } };
  const shift = projectionShift(s.outlook, six);
  if (!shift) return { text: null, state: s };
  // At most one note a week, so a single heavy day doesn't turn into a lecture; a turn the other way is always told.
  if ((s.notifiedAt ?? 0) > now - 7 * 24 * 3600_000 && s.better === shift.better) return { text: null, state: s };
  return {
    text: outlookText(shift.better, s.outlook, six, s.inputs, inputs, planKcal),
    state: { outlook: six, inputs, model: OUTLOOK_MODEL, notifiedAt: now, better: shift.better },
  };
}

/** The note itself: what moved, which habit moved it (only causes that point the same way), what to do next. */
function outlookText(better: boolean, prev: ProjectionPoint, six: ProjectionPoint, before: OutlookInputs, now: OutlookInputs, planKcal: number) {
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

