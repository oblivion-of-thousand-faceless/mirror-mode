// "Ask about this": the phone names a thing on screen, never its value. The values are looked up here, through the agents' own
// view of the data, so sensor values stay out whenever the user does not allow them.
import { z } from "zod";
import { courseFact } from "../core/course.ts";
import { energyOn } from "../core/energy.ts";
import { MUSCLES, muscleStates } from "../core/muscles.ts";
import { bodyScreen, entriesOn, habitsToday, SERIES_IDS, trends } from "../core/screens.ts";
import { briefWorkout } from "../core/workout.ts";
import { ageOf, foodOn, PROFILE_AREAS, usual, type Profile, workoutLogs, workoutMinutesOn } from "../core/snapshot.ts";
import { mark, noticed } from "../core/known.ts";
import { addDays, daysBetween, fmtMinutes, isDate } from "../core/time.ts";
import { PATTERN_DAYS } from "../core/patterns.ts";
import { AREAS } from "../core/types.ts";
import type { Journal } from "../journal.ts";

export const About = z.object({ topic: z.enum(["energy", "sleep", "food", "movement", "habits", "item", "muscle", "weight", "trend", "day", "known", "course"]), ref: z.string().min(1).max(64).nullish() });
export type About = z.infer<typeof About>;

/** Lines of what is known change by the day and may wait offline on the phone, so only their form is checked when a message arrives. */
const KNOWN = new RegExp(`^(goal|noticed\\.(${AREAS.join("|")})|profile\\.(${Object.values(PROFILE_AREAS).flat().join("|")})(~[0-9a-z]{1,8})?|[mc]_\\w{1,40})$`);

/** A ref has to name something that exists for this person. It is never passed on as free text. */
export function aboutIsValid(j: Journal, a: About): boolean {
  if (a.ref == null) return a.topic !== "item" && a.topic !== "known";
  switch (a.topic) {
    case "item": return Boolean(j.store.get("SELECT id FROM plan_items WHERE id = ? AND deleted = 0", a.ref));
    case "habits": return Boolean(j.store.get("SELECT id FROM habits WHERE id = ? AND deleted = 0", a.ref));
    case "muscle": return (MUSCLES as readonly string[]).includes(a.ref);
    case "known": return KNOWN.test(a.ref);
    case "trend": return (SERIES_IDS as readonly string[]).includes(a.ref);
    default: return isDate(a.ref) && daysBetween(a.ref, j.today) <= 800 && daysBetween(j.today, a.ref) <= 14;
  }
}

/** What the agent is told: the topic, and the values it may see right now. */
export function aboutText(j: Journal, a: About): string {
  const name = a.topic === "item" ? "a plan item" : a.topic === "muscle" || a.topic === "trend" ? `${a.topic}${a.ref ? ` ${a.ref}` : ""}` : a.topic;
  if (a.topic === "known") return `this line of what you know about them [${a.ref!.split("~")[0]}]: ${aboutIsValid(j, a) ? lookUpKnown(j, a.ref!) : "no longer there"}`;
  const values = aboutIsValid(j, a) ? lookUp(j, { ...a, topic: a.topic }) : null; // the thing may be gone by the time of the run
  return values ? `${name}: ${values}` : name;
}

function lookUpKnown(j: Journal, given: string): string {
  const [ref, seen] = given.split("~") as [string, string?], gone = "no longer there", s = j.snapshot(45);
  if (ref === "goal") return s.goal ? [s.goal.text, s.goal.targetKg && `${s.goal.targetKg} kg`, s.goal.photoKey && "with a photo"].filter(Boolean).join(", ") : gone;
  if (ref.startsWith("m_")) {
    const m = j.memories().find((x) => x.id === ref);
    return !m ? gone : m.state === "withheld" ? "a memory, its text is withheld from you" : m.text;
  }
  if (ref.startsWith("c_")) {
    const c = j.constraints(s.today, "9999-12-31").find((x) => x.id === ref);
    return c ? `a limit, "${c.text}", until ${c.until}` : gone;
  }
  if (ref.startsWith("noticed.")) {
    const n = noticed(j, s, "en").find((x) => x.ref === ref);
    return n ? `noticed from the last ${PATTERN_DAYS} days, days without a word left out: ${[n.text, ...n.parts.map((p) => `${p.label}: ${p.done} of ${p.of} done`), ...n.notes].join("; ")}` : gone;
  }
  const field = ref.slice("profile.".length) as keyof Profile, value = field === "age" ? (ageOf(s.profile, s.today) ?? undefined) : (s.profile[field] ?? (field === "limits" ? s.profile.limitRegions : undefined));
  if (value === undefined) return gone;
  return `${typeof value === "object" ? JSON.stringify(value) : value}${seen && seen !== mark(value) ? " (changed since they looked at it, so ask before touching it)" : ""}`;
}

function lookUp(j: Journal, a: About & { topic: Exclude<About["topic"], "known"> }): string | null {
  const join = (xs: (string | null | undefined | false | 0)[]) => xs.filter(Boolean).join("; ") || null;
  const date = a.ref && isDate(a.ref) ? a.ref : j.today, s = j.snapshot(Math.max(0, daysBetween(date, j.today)) + 61), d = s.health.get(date), on = date === j.today ? null : `on ${date}`;
  const withDay = (x: string | null) => x && join([on, x]);
  switch (a.topic) {
    case "energy": { const e = energyOn(s, date); return withDay(e && `${e.score} of 100, ${e.parts.map((p) => p.text).join(", ")}`); }
    case "sleep": {
      const u = usual(s, date, 5, (x) => x.sleep?.minutes);
      return withDay(d?.sleep?.minutes != null ? join([fmtMinutes(d.sleep.minutes), u && `usual ${fmtMinutes(u)}`, d.sleep.bedtime && `bed ${d.sleep.bedtime}`, d.sleep.wake && `up ${d.sleep.wake}`]) : null);
    }
    case "food": { const f = foodOn(s, date); return withDay(`${f.meals} meals, ${f.kcal} kcal, ${f.proteinG} g protein`); }
    case "movement": { const m = workoutMinutesOn(s, date); return withDay(join([d?.steps != null && `${d.steps} steps`, m != null && `${m} min of training`])); }
    case "habits": return join(habitsToday(s).filter((h) => !a.ref || h.id === a.ref).map((h) => `${h.title}, done on ${h.last7.filter(Boolean).length} of the last 7 days${h.doneToday ? ", also today" : ""}`));
    case "item": {
      const day = j.store.get("SELECT date FROM plan_items WHERE id = ?", a.ref)!.date as string, i = j.itemsForAi(day).find((x) => x.id === a.ref)!;
      return join([`[${i.id}] ${i.title}`, `on ${day}`, i.target, i.when && `at ${i.when}`, i.why, i.status, i.workout && `exercises: ${briefWorkout(i.workout)}`]);
    }
    case "muscle": {
      if (!a.ref) return null;
      const m = muscleStates(workoutLogs(s), s.today, s.now, s.tz).find((x) => x.id === a.ref)!;
      return join([`${Math.round(m.load * 100)}% loaded`, `${m.sets7d} sets in 7 days`, m.hoursSince != null && `trained ${m.hoursSince} h ago`, m.note]);
    }
    case "weight": { const w = bodyScreen(s).weight; return join([w.latestKg != null && `latest ${w.latestKg} kg`, w.trendKg != null && `trend ${w.trendKg} kg`, w.goalKg != null && `goal ${w.goalKg} kg`]); }
    case "course": return courseFact(j);
    case "trend": return a.ref ? (trends(s, addDays(s.today, -29)).find((t) => t.id === a.ref)?.summary ?? null) : null;
    case "day": return join([`on ${date}`, j.headlineForAi(date), ...j.itemsForAi(date).map((i) => `${i.title} ${i.status}`), ...entriesOn(s, date).slice(0, 25).map((e) => e.title)]);
  }
}
