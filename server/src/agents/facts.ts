// What an agent knows before it looks anything up. Everything here comes from the journal, so every number can be repeated to the user.
import { energyOn } from "../core/energy.ts";
import { describeEntry } from "../core/screens.ts";
import { ageOf, foodOn, ofKind, usual, workoutMinutesOn, type Snapshot } from "../core/snapshot.ts";
import { addDays, fmtMinutes, weekdayOf } from "../core/time.ts";
import { courseFact } from "../core/course.ts";
import { muscleStates } from "../core/muscles.ts";
import { PATTERN_DAYS, planPatterns, trainingTime } from "../core/patterns.ts";
import { workoutLogs } from "../core/snapshot.ts";
import { moveById } from "../core/moves.ts";
import type { PlanItem } from "../core/types.ts";
import { briefWorkout, lifts, setsText, weightCap } from "../core/workout.ts";
import type { Journal } from "../journal.ts";
import { loggedHabits } from "./tools.ts";

const MAX_ENTRIES = 40, MAX_CHARS = 24_000; // a day with a flood of data must not make every message expensive

const list = (xs: string[], none = "none") => (xs.length ? xs.map((x) => `- ${x}`).join("\n") : `- ${none}`);
const itemLine = (i: PlanItem) => [`[${i.id}] ${i.isMain ? "MAIN " : ""}${i.title}`, i.area, i.target, i.when && `at ${i.when}`, i.status !== "open" && i.status.toUpperCase(), i.note, i.workout && `exercises: ${briefWorkout(i.workout)}`].filter(Boolean).join(" | ");

function dayLine(s: Snapshot, j: Journal, date: string) {
  const food = foodOn(s, date), d = s.health.get(date), e = energyOn(s, date), items = j.itemsForAi(date);
  const parts = [
    d?.sleep?.minutes != null && `slept ${fmtMinutes(d.sleep.minutes)}`, e && `energy ${e.score}`, ...ofKind(s, "workout", date).map((w) => { const x = describeEntry(w); return `${x.title}${x.detail ? ` (${x.detail})` : ""}`; }),
    food.meals > 0 && `${food.meals} meals, ${food.kcal} kcal, ${food.proteinG} g protein`, d?.steps != null && `${d.steps} steps`,
    items.length > 0 && `plan: ${items.map((i) => `${i.title} ${i.status}`).join("; ")}`,
  ].filter(Boolean);
  return parts.length ? `${date} ${weekdayOf(date)}: ${parts.join(", ")}` : null;
}

export function factsText(j: Journal, o: { planFor?: string } = {}) {
  const s = j.snapshot(45), today = s.today, d = s.health.get(today), food = foodOn(s, today), energy = energyOn(s, today);
  const focusDay = o.planFor ?? today;
  const usualSleep = usual(s, today, 5, (x) => x.sleep?.minutes);
  const loaded = muscleStates(workoutLogs(s), today, s.now, s.tz).filter((m) => m.load >= 0.15).sort((a, b) => b.load - a.load);
  const memory = j.memories().filter((m) => m.state === "used"), since = j.since();
  const entries = s.entries.filter((e) => e.date === today), shownEntries = entries.slice(-MAX_ENTRIES);
  const history = Array.from({ length: 7 }, (_, i) => dayLine(s, j, addDays(today, i - 7))).filter((x): x is string => x !== null);
  const workouts = ofKind(s, "workout");
  const patterns = [...planPatterns(j.pastForAi(addDays(today, -PATTERN_DAYS)), today, new Set(workouts.map((w) => w.date)), since), trainingTime(workouts, today, s.tz, since.training)].filter((x): x is string => x !== null);
  const lasting = [...j.limitsOn(focusDay).regions.keys()];
  const logged = [...lifts(j.store, addDays(today, 1))].slice(0, 20).map(([id, l]) => { const cap = weightCap(moveById(id)!, l, today); return `${id}: ${setsText(moveById(id)!, l, "en")} on ${l.date}${cap ? `; at most ${cap} kg now` : ""}`; });
  const weight = courseFact(j);
  const day = (date: string, name: string) => {
    const items = j.itemsForAi(date);
    return `## Plan ${name} (${date})\n${items.length ? `${j.headlineForAi(date) ?? ""}\n${list(items.map(itemLine))}` : "- no plan yet"}`;
  };
  return [
    `## Now\n${weekdayOf(today)} ${today}, ${s.time} local time (${s.tz}). A day runs until 04:00.`,
    `## Who they are\n${Object.keys(s.profile).length ? Object.entries(s.profile).filter(([k]) => k !== "ageSaidOn").map(([k, v]) => `- ${k}: ${k === "age" ? `${ageOf(s.profile, today)} (said on ${s.profile.ageSaidOn})` : v}`).join("\n") : "- nothing known yet"}\n- goal: ${s.goal ? [s.goal.text, s.goal.targetKg && `${s.goal.targetKg} kg`].filter(Boolean).join(", ") : "none set"}`,
    memory.length ? `## Remembered\n${list(memory.map((m) => `[${m.id}] ${m.text} (${m.createdAt.slice(0, 10)})`))}` : "",
    `## Active constraints\n${list(j.constraints(today, addDays(today, 14)).map((c) => `[${c.id}] ${c.text} (${c.area}${c.blocks ? ", nothing in this area" : ""}${c.regions.length ? `, do not load: ${c.regions.join(", ")}` : ""}${c.unclear ? ", NOT CLEAR WHICH PART OF THE BODY, no exercises until it is" : ""}, until ${c.until})`))}`,
    lasting.length ? `Parts of the body not to load on ${focusDay}: ${lasting.join(", ")}` : "",
    day(today, "today"),
    focusDay !== today || j.items(addDays(today, 1)).length ? day(focusDay !== today ? focusDay : addDays(today, 1), "ahead") : "",
    `## Entries today${entries.length > MAX_ENTRIES ? ` (the latest ${MAX_ENTRIES} of ${entries.length}; get_day has all)` : ""}\n${list(shownEntries.map((e) => { const x = describeEntry(e, s.habits); return `[${e.id}] ${e.time ?? ""} ${e.kind}: ${x.title}${x.detail ? `, ${x.detail}` : ""}${e.source === "chat" ? "" : ` (${e.source})`}`; }), "nothing yet")}`,
    `## Today in numbers\n${list([
      `Food: ${food.meals} meals, ${food.kcal} kcal, ${food.proteinG} g protein${s.profile.kcalTarget ? `; target ${s.profile.kcalTarget} kcal` : ""}${s.profile.proteinTarget ? `, ${s.profile.proteinTarget} g protein` : ""}`,
      d?.sleep?.minutes != null ? `Sleep: ${fmtMinutes(d.sleep.minutes)}${usualSleep ? `, usual ${fmtMinutes(usualSleep)}` : ""}` : "Sleep: unknown",
      energy ? `Energy: ${energy.score} of 100 (${energy.confidence} confidence): ${energy.parts.map((p) => p.text).join("; ")}` : "Energy: too little data for a score",
      ...(d?.steps != null ? [`Steps: ${d.steps}`] : []), ...(workoutMinutesOn(s, today) != null ? [`Training: ${workoutMinutesOn(s, today)} min`] : []),
      ...(loaded.length ? [`Muscles still loaded: ${loaded.slice(0, 5).map((m) => `${m.id} ${Math.round(m.load * 100)}%`).join(", ")}`] : []),
    ])}`,
    weight ? `## Weight (counted by code; only for when they bring it up)\n- ${weight}` : "",
    `## Habits\n${list(loggedHabits(j, 7).map((h) => `${h.title}${h.perWeek ? ` (${h.perWeek} a week)` : ""}: done on ${h.doneOn.join(", ") || "no day in the last week"}`))}`,
    logged.length ? `## Logged lifts (a plan may use a weight only for these)\n${list(logged)}` : "",
    patterns.length ? `## How plans have fitted them (last ${PATTERN_DAYS} days)\n${list(patterns)}` : "",
    history.length ? `## Last 7 days\n${list(history)}` : "",
  ].filter(Boolean).join("\n\n").slice(0, MAX_CHARS);
}
