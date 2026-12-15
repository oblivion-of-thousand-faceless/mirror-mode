// Fills the "demo" Home agent with five weeks of fictional data, for screenshots and for trying the app without a model key.
//
// The story: a made-up user on a slow cut (2 100 kcal, 160 g protein), push/pull/legs three times a week,
// WHOOP-style nights, a few late evenings. Today is a light pull day after a slightly short night,
// with a chat that shows the orchestrator and both coaches at work. Nothing here is real data.
//
// Usage (with `npm run dev` running):
//   node scripts/seed-demo.mjs [--url http://localhost:5173] [--name demo] [--today YYYY-MM-DD]
// Then open http://localhost:5173/?home=demo
// The token is IMPORT_TOKEN from the environment, or from app/.dev.vars.
// Re-running replaces the demo journal, tasks and chat. The demo agent never runs coaches on its own.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const URL_BASE = args.url ?? "http://localhost:5173";
const NAME = args.name ?? "demo";
const TZ = "Europe/London";
if (NAME === "me" && !args.force) {
  console.error('Refusing to overwrite the "me" agent with demo data. Pass --force yes if you really mean it.');
  process.exit(1);
}

function token() {
  if (process.env.IMPORT_TOKEN) return process.env.IMPORT_TOKEN;
  const vars = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", ".dev.vars"), "utf8");
  const line = vars.split("\n").find((l) => l.startsWith("IMPORT_TOKEN="));
  if (!line) throw new Error("IMPORT_TOKEN not set");
  return line.slice("IMPORT_TOKEN=".length).trim();
}

// ------------------------------------------------------------------ time helpers (same rules as src/server/core/time.ts)
function localParts(d) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === "24" ? "00" : p.hour}:${p.minute}` };
}
const journalDate = (d = new Date()) => localParts(new Date(d.getTime() - 4 * 3_600_000)).date;
const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** Local date and HH:MM in the demo timezone to an ISO instant. */
function iso(date, time) {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const lp = localParts(new Date(guess));
  const shift = Date.parse(`${lp.date}T${lp.time}:00Z`) - guess;
  return new Date(guess - shift).toISOString();
}

// Small seeded random, so every run gives the same story.
let seed = 7;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const jitter = (x, spread) => x + (rnd() * 2 - 1) * spread;
const round = (x, step = 1) => Math.round(x / step) * step;

const TODAY = args.today ?? journalDate();
const DAYS = 35;
const START = addDays(TODAY, -(DAYS - 1));

// ------------------------------------------------------------------ settings and goal
const settings = { timezone: TZ, plan: { kcal: 2100, proteinG: 160 }, heightCm: 182, age: 32, startWeight: 88.4, targetWeight: 80, morningTime: "07:30" };
const goal = { target_kg: 80, look: "Lean and athletic, stronger upper back and shoulders", focus: ["shoulders", "upper_back", "lats"], set_on: START };

// ------------------------------------------------------------------ training
const PLAN = {
  push: [["bench press", "chest", 72.5, 8, 4], ["overhead press", "shoulders", 45, 8, 3], ["incline dumbbell press", "chest", 26, 10, 3], ["triceps pushdown", "triceps", 30, 12, 3], ["lateral raise", "shoulders", 10, 15, 3]],
  pull: [["deadlift", "lower_back", 120, 5, 3], ["barbell row", "upper_back", 62.5, 8, 4], ["lat pulldown", "lats", 57.5, 10, 3], ["EZ-bar curl", "biceps", 30, 10, 3], ["face pull", "shoulders", 17.5, 15, 3]],
  legs: [["squat", "quads", 92.5, 6, 4], ["romanian deadlift", "hamstrings", 85, 8, 3], ["hip thrust", "glutes", 100, 10, 3], ["calf raise", "calves", 70, 15, 3], ["hanging leg raise", "abs", 0, 12, 3]],
};
const LIGHT_PULL = [["pull-up", "lats", 0, 8, 3], ["seated cable row", "upper_back", 55, 12, 3], ["face pull", "shoulders", 20, 15, 3], ["EZ-bar curl", "biceps", 25, 12, 2]];

// ------------------------------------------------------------------ food
const BREAKFASTS = [["Oats with skyr, berries and honey", 480, 32, 70, 9], ["Three eggs, rye toast, avocado", 540, 27, 38, 30], ["Greek yogurt, granola, banana", 450, 30, 62, 10], ["Protein pancakes with blueberries", 510, 38, 60, 12]];
const LUNCHES = [["Chicken burrito bowl, rice, beans, salsa", 690, 47, 78, 18], ["Turkey and hummus wrap, side salad", 560, 40, 52, 19], ["Beef chilli with rice", 720, 46, 80, 20], ["Tuna pasta salad", 610, 42, 70, 15]];
const SNACKS = [["Protein shake and an apple", 260, 31, 26, 4], ["Cottage cheese with pineapple", 220, 24, 20, 4], ["Two rice cakes with peanut butter", 280, 9, 28, 14]];
const DINNERS = [["Salmon, potatoes and green beans", 650, 44, 52, 26], ["Chicken stir-fry with noodles", 690, 48, 74, 18], ["Lean beef burger, sweet potato wedges", 760, 45, 70, 30], ["Prawn curry with basmati rice", 640, 38, 76, 16], ["Pizza night, four slices", 1080, 42, 120, 44]];

const pick = (list, i) => list[i % list.length];
const meal = (date, time, [name, kcal, p, c, f], source = "text") => ({ date, time, name, items: "[]", kcal, protein_g: p, carbs_g: c, fat_g: f, source, confidence: "medium", photo_path: null, message_id: "demo" });

// ------------------------------------------------------------------ build the journal
const meals = [], workouts = [], sets = [], weights = [], diary = [], health = [], tasks = [];
let kg = settings.startWeight, workoutId = 0, sessionNo = 0;
// Nights that ended late (bedtime after midnight) on these mornings, k = days before today.
const LATE = new Set([0, 4, 11, 19, 26]);

for (let i = 0; i < DAYS; i++) {
  const date = addDays(START, i);
  const k = DAYS - 1 - i; // days before today
  const isToday = k === 0;

  // Weigh-in most mornings: a steady, noisy cut of about 0.7 kg a week.
  kg = kg - 0.11 + jitter(0, 0.25);
  if (k % 9 !== 5) weights.push({ date, time: "07:40", kg: Math.round((isToday ? 84.6 : kg) * 10) / 10, source: "text", message_id: "demo" });

  // The night that ended this morning.
  const late = LATE.has(k);
  const need = round(jitter(468, 10));
  const sleep = isToday ? 375 : round(late ? jitter(380, 20) : jitter(452, 25));
  const recovery = isToday ? 58 : Math.max(18, Math.min(96, round(late ? jitter(42, 10) : jitter(68, 14))));
  health.push({
    date, source: "whoop", sleep_min: sleep, sleep_need_min: need, recovery, hrv_ms: round(jitter(38 + recovery * 0.25, 3), 0.1), rhr: round(jitter(62 - recovery * 0.08, 1.5)),
    steps: round(jitter(9200, 2500), 10), active_kcal: round(jitter(520, 120)), strain: isToday ? null : round(jitter(11.5, 3), 0.1),
    bedtime: isToday ? "00:20" : late ? "00:45" : `23:${String(round(jitter(15, 12))).padStart(2, "0")}`, wake_time: isToday ? "07:05" : "07:10",
    sleep_performance: Math.min(100, round((sleep / need) * 100)), sleep_consistency: round(late ? jitter(62, 6) : jitter(80, 6)),
  });

  // Meals: four a day, a pizza night every so often.
  if (isToday) {
    meals.push(meal(date, "08:10", ["Three eggs, rye toast, banana, black coffee", 520, 24, 52, 21]));
    meals.push(meal(date, "13:30", ["Chicken burrito bowl, rice, beans, salsa", 680, 45, 78, 18]));
    meals.push(meal(date, "16:30", ["Protein shake and an apple", 260, 31, 26, 4]));
    meals.push(meal(date, "20:05", ["Salmon, potatoes and green beans", 650, 44, 52, 26], "photo"));
  } else {
    meals.push(meal(date, "08:00", pick(BREAKFASTS, i)));
    meals.push(meal(date, "13:00", pick(LUNCHES, i * 3)));
    if (i % 3 !== 1) meals.push(meal(date, "16:30", pick(SNACKS, i)));
    meals.push(meal(date, late || k === 1 ? "21:40" : "19:30", k % 8 === 3 ? DINNERS[4] : pick(DINNERS.slice(0, 4), i * 7)));
  }

  // Training: push, pull, legs on three days a week, slowly getting stronger.
  if (k % 7 === 0 || k % 7 === 2 || k % 7 === 4) {
    const kind = ["pull", "legs", "push"][sessionNo++ % 3];
    const id = ++workoutId;
    const plan = isToday ? LIGHT_PULL : PLAN[kind];
    workouts.push({ id, date, start_time: isToday ? "18:00" : "18:30", kind, duration_min: isToday ? 45 : round(jitter(65, 8)), notes: isToday ? "Light session, two reps in reserve" : null, message_id: "demo" });
    for (const [exercise, muscle, base, reps, n] of plan) {
      // Overhead press stalls for a few weeks, so the strength map shows a flat muscle too.
      const gain = exercise === "overhead press" ? 0 : (DAYS - k) * 0.0045;
      const w = base ? round(base * (1 + gain) - (isToday ? 0 : 0.1), 2.5) : 0;
      for (let s = 1; s <= n; s++) sets.push({ workout_id: id, date, exercise, muscle, weight_kg: w, reps: !base ? reps + Math.floor((DAYS - k) / 12) : reps, set_no: s });
    }
  }
}

// Diary: a few notes about mood and energy.
diary.push(
  { date: addDays(TODAY, -12), time: "21:10", mood: "stressed", energy: 2, text: "Long day at work, skipped the evening walk. Dinner ran late.", message_id: "demo" },
  { date: addDays(TODAY, -6), time: "19:40", mood: "good, strong", energy: 4, text: "Squats felt easy today. Slept well two nights in a row.", message_id: "demo" },
  { date: addDays(TODAY, -2), time: "22:05", mood: "calm", energy: 3, text: "Quiet evening, read for an hour, phone away by ten.", message_id: "demo" },
  { date: TODAY, time: "13:40", mood: "flat, then better", energy: 3, text: "Felt a bit flat this morning, better after a walk at lunch.", message_id: "demo" },
);

// Day tasks: what the coaches set each morning and how they closed them.
const PAST_TASKS = [
  ["gym", "train", "Push day", "60 min", "Recovery is good: go for a small bench press increase.", "Bench press 4×8 at 77.5 kg, one more rep than last week."],
  ["food", "food", "Protein", "160 g", "Yesterday ended 30 g short.", "164 g across four meals."],
  ["gym", "sleep", "In bed by 23:00", "by 23:00", "Two late nights this week pulled recovery down.", "Asleep at 23:05, close enough."],
  ["food", "food", "Dinner before 20:30", "by 20:30", "Late dinners line up with your low-recovery mornings.", "Dinner at 21:40 after a late meeting."],
  ["gym", "move", "Walk", "8 000 steps", "Rest day: keep moving without adding fatigue.", "9 400 steps."],
  ["food", "food", "Stay near plan", "2 100 kcal", "Two days over plan in a row.", "2 060 kcal."],
];
for (let k = 1; k <= 24; k++) {
  const date = addDays(TODAY, -k);
  const picks = k % 2 ? [0, 1, 2] : [4, 5, 3];
  picks.forEach((j, sort) => {
    const [coach, kind, title, target, why, note] = PAST_TASKS[j];
    // A handful of missed tasks, mostly the late-evening ones, so the calendar is honest.
    const missed = (j === 3 && k % 8 === 0) || (j === 2 && LATE.has(k - 1)) || (j === 5 && k % 10 === 4);
    tasks.push({ date, coach, kind, title, target, why, status: missed ? "missed" : "done", note: missed ? (j === 2 ? "Asleep at 00:45." : j === 5 ? "2 640 kcal, pizza night." : note) : note, sort, updated_at: iso(date, "22:30") });
  });
}
tasks.push(
  { date: TODAY, coach: "gym", kind: "train", title: "Pull day, keep it light", target: "45 min", why: "Recovery is fair after a short night: two reps in reserve on every set.", status: "done", note: "11 sets in 45 min, all with reps to spare.", sort: 0, updated_at: iso(TODAY, "18:52") },
  { date: TODAY, coach: "food", kind: "food", title: "Protein", target: "160 g", why: "Yesterday ended 25 g short; aim for 40 g at each main meal.", status: "done", note: "144 g with the salmon; the shake closed the gap.", sort: 1, updated_at: iso(TODAY, "20:10") },
  { date: TODAY, coach: "gym", kind: "sleep", title: "In bed by 23:00", target: "by 23:00", why: "Last night started at 00:20; an early night brings recovery back.", status: "open", note: null, sort: 2, updated_at: iso(TODAY, "07:30") },
);

// ------------------------------------------------------------------ chat
const messages = [];
let n = 0;
const step = (label) => ({ id: `s${++n}`, label, state: "done" });
function exchange(date, time, user, reply) {
  const uid = `demo-u${++n}`;
  messages.push({ id: uid, role: "user", coach: user.coach ?? null, text: user.text, transcript: null, attachments: "[]", status: "done", steps: "[]", reply_to: null, created_at: iso(date, time) });
  const [h, m] = time.split(":").map(Number);
  const later = `${String(h).padStart(2, "0")}:${String(Math.min(59, m + 1)).padStart(2, "0")}`;
  messages.push({ id: `demo-c${++n}`, role: "coach", coach: reply.coach, text: reply.text, transcript: null, attachments: "[]", status: "done", steps: JSON.stringify(reply.steps.map(step)), reply_to: uid, created_at: iso(date, later) });
}
const Y = addDays(TODAY, -1);
exchange(Y, "19:55", { text: "Legs done. Squat 4x6 at 100, RDL 3x8 at 92.5, hip thrusts 3x10 at 107.5, calves and leg raises." },
  { coach: "gym", steps: ["Logging workout", "Logging sets", "Ticking off a task", "Gym coach notes updated"], text: "Squat is up 7.5 kg in five weeks at the same reps. Legs need 48 hours now, so tomorrow is a light pull day." });
exchange(Y, "21:45", { text: "Late dinner, stir-fry with noodles. Meeting ran over." },
  { coach: "orchestrator", steps: ["Logging meal", "Handing off to nutrition"], text: "Logged, about 690 kcal and 48 g protein. You finished at 2 130 kcal, right on plan." });
messages.push({ id: `demo-c${++n}`, role: "coach", coach: "orchestrator", text: "Good morning.\n**Light session, then sleep early**\nYou recovered fairly well, but sleep ran a bit short.\n· Pull day, keep it light · 45 min\n· Protein · 160 g\n· In bed by 23:00", transcript: null, attachments: "[]", status: "done", steps: "[]", reply_to: null, created_at: iso(TODAY, "07:30") });
exchange(TODAY, "08:15", { text: "84.6 on the scale. Breakfast: three eggs, two slices of rye toast, a banana and a black coffee." },
  { coach: "orchestrator", steps: ["Logging weight", "Logging meal"], text: "Logged 84.6 kg. The trend is still down about 0.7 kg a week. Breakfast is about 520 kcal and 24 g protein." });
exchange(TODAY, "13:40", { text: "Lunch was a chicken burrito bowl. Felt a bit flat this morning but better after a walk." },
  { coach: "food", steps: ["Logging meal", "Saving a note", "Handing off to nutrition"], text: "Bowl logged at about 680 kcal and 45 g protein. You are at 69 g of 160, so dinner needs around 50 g: salmon or a big chicken portion gets you there." });
exchange(TODAY, "18:50", { coach: "gym", text: "Light pull done. Pull-ups 3x8, cable rows 3x12 at 55, face pulls 3x15, curls 2x12." },
  { coach: "gym", steps: ["Logging workout", "Logging sets", "Ticking off a task", "Gym coach notes updated"], text: "Pull day ticked off: 11 sets, all with reps to spare. That is exactly the dose for today. Back and biceps rest until Thursday." });
exchange(TODAY, "20:08", { text: "Dinner: salmon, potatoes and green beans, plus a shake at 16:30." },
  { coach: "food", steps: ["Logging meal", "Logging meal", "Ticking off a task", "Nutrition coach notes updated"], text: "Protein done: 144 g from meals plus the shake, 2 110 kcal for the day. Nothing more to eat tonight. Lights out by 23:00 and tomorrow should look better." });

// ------------------------------------------------------------------ coach memory
const memory = [
  { coach: "gym", path: "next.md", content: "# Next\nThursday: push day, try bench press 4x8 at 80 kg\nKeep overhead press at 45 kg until 3x10 is clean\nSaturday: legs, squat 4x6 at 102.5 kg\n" },
  { coach: "food", path: "next.md", content: "# Next\nHold 2 100 kcal; the weight trend is on pace\nDinner before 20:30 on training days\n" },
  { coach: "gym", path: "notes.md", content: "# Notes\nResponds well to three sessions a week. Late nights cost about 20 points of recovery the next morning.\n" },
  { coach: "food", path: "notes.md", content: "# Notes\nProtein is easiest at breakfast and dinner; lunch is usually 40 to 50 g.\n" },
];

const kv = {
  settings, goal,
  summary: { text: "Down about 4 kg in five weeks, lifts still going up.", at: new Date().toISOString() },
  dayline: { date: TODAY, text: "Light session, then sleep early", why: "You recovered fairly well, but sleep ran a bit short." },
  "plan.date": TODAY, "plan.night": TODAY, "brief.date": TODAY,
};

const body = { tables: { meals, workouts, sets, weights, diary, health_daily: health, body_estimates: [], tasks, messages }, kv, memory };
const res = await fetch(`${URL_BASE}/agents/home/${NAME}/import`, {
  method: "POST", headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
});
console.log(res.status, await res.text());
console.log(`Open ${URL_BASE}/?home=${NAME}`);
if (!res.ok) process.exit(1);
