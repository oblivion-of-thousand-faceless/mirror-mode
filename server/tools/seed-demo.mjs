// Creates the development user "demo" with 30 days of fictional data. With --contract it uses a throwaway user instead and
// writes one example of every GET response to contract/ for the iPhone app's decoding tests. Works only against a local server with DEV_AUTH=1.
// Usage: npm run seed [-- --contract]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.env.SERVER_URL ?? "http://127.0.0.1:8788";
const CONTRACT = process.argv.includes("--contract");
// The examples are committed, so they come from their own user in a fixed zone and say nothing about the machine that made them.
const USER = CONTRACT ? "contract" : "demo";
const TZ = CONTRACT ? "America/New_York" : Intl.DateTimeFormat().resolvedOptions().timeZone;

async function api(token, method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method, signal: AbortSignal.timeout(30_000), headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}
const signIn = (name) => api(null, "POST", "/v1/auth/dev", { name }).then((s) => s.token);

// ---- fictional data. The random numbers are seeded, so every run gives the same Alex.
let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const between = (a, b) => a + rnd() * (b - a);
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const round = (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d;
const hhmm = (min) => `${String(Math.floor((((min % 1440) + 1440) % 1440) / 60)).padStart(2, "0")}:${String(Math.round(((min % 1440) + 1440) % 1440) % 60).padStart(2, "0")}`;

const local = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, dateStyle: "short" });
const today = local.format(new Date(Date.now() - 4 * 3_600_000)); // the app's day ends at 04:00
const plus = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const DAYS = 30;

const BREAKFAST = [["Oat porridge with berries", 420, 18], ["Two eggs on rye toast", 390, 24], ["Greek yogurt with granola", 380, 27]];
const LUNCH = [["Chicken rice bowl", 680, 46], ["Lentil soup and bread", 540, 26], ["Salmon wrap", 590, 35], ["Leftover chili", 610, 38]];
const DINNER = [["Pasta with tuna and tomatoes", 720, 42], ["Tofu curry with rice", 690, 31], ["Roast chicken and potatoes", 740, 48], ["Bean burritos", 700, 33]];
const SNACK = [["Protein shake and a banana", 260, 27], ["Cottage cheese with honey", 210, 24], ["Apple and peanut butter", 240, 7]];
// name, catalogue move, muscle, helpers, kg in the first week, reps (or seconds for the plank), what the weight counts, weekly step
const SESSIONS = {
  pull: ["Pull session", [["Pull-up", "pull_up", "lats", ["biceps"], null, 6], ["Seated cable row", "seated_row", "upper_back", ["lats", "biceps"], 55, 10, "total", 2.5], ["Dumbbell curl", "biceps_curl", "biceps", ["forearms"], 12, 10, "hand", 1]]],
  push: ["Push session", [["Barbell bench press", "bench_press", "chest", ["triceps", "shoulders"], 62.5, 8, "total", 2.5], ["Dumbbell overhead press", "overhead_press", "shoulders", ["triceps"], 14, 8, "hand", 1], ["Triceps pushdown", "triceps_pushdown", "triceps", ["forearms"], 25, 12, "total", 2.5]]],
  legs: ["Leg session", [["Goblet squat", "goblet_squat", "quads", ["glutes"], 20, 10, "total", 1], ["Romanian deadlift", "romanian_deadlift", "hamstrings", ["glutes", "lower_back"], 70, 8, "total", 2.5], ["Standing calf raise", "calf_raise", "calves", [], null, 12], ["Plank", "plank", "abs", ["obliques"], null, 35]]],
};
// Planned exercises as the server stores them: ids and numbers, no words.
const ex = (move, sets, amount, restSec, weightKg = null, repsInReserve = 2) => (typeof amount === "number"
  ? { move, sets, repsLow: null, repsHigh: null, seconds: amount, restSec, weightKg: null, repsInReserve: null } : { move, sets, repsLow: amount[0], repsHigh: amount[1], seconds: null, restSec, weightKg, repsInReserve });
const PLANNED = {
  pull: [ex("pull_up", 3, [5, 8], 120), ex("seated_row", 3, [8, 10], 90), ex("biceps_curl", 3, [10, 12], 60)],
  push: [ex("bench_press", 3, [6, 8], 150), ex("overhead_press", 3, [6, 8], 120), ex("triceps_pushdown", 3, [10, 12], 60)],
  legs: [ex("goblet_squat", 3, [8, 10], 120), ex("romanian_deadlift", 3, [6, 8], 150), ex("calf_raise", 3, [12, 15], 60), ex("plank", 3, 40, 45)],
};
const session = (minutes, exercises) => ({ minutes, warmupMinutes: 5, exercises });

function build() {
  const entries = [], healthDays = [], workouts = [], plans = [];
  let n = 0;
  const add = (area, kind, date, time, data) => { const id = `e_demo${++n}`; entries.push({ id, area, kind, date, time, data }); return id; };
  for (let i = DAYS - 1; i >= 0; i--) {
    const date = plus(today, -i), dow = new Date(`${date}T12:00:00Z`).getUTCDay(), week = Math.floor((DAYS - 1 - i) / 7), weekend = dow === 0 || dow === 6;
    const shortNight = i === 12 || i === 5, sleep = Math.round(shortNight ? between(300, 340) : between(415, 480)), bed = Math.round(shortNight ? 45 : between(1370, 1420)), awake = 18;
    healthDays.push({
      date, sleepMinutes: sleep, bedtime: hhmm(bed), wake: hhmm(bed + sleep + awake), hrvSdnnMs: round(shortNight ? between(38, 42) : between(50, 60) + week), restingHr: round(shortNight ? 61 : between(54, 58) - week * 0.4),
      steps: Math.round(i === 0 ? 3400 : between(weekend ? 6000 : 7500, 11800)), activeKcal: round(between(380, 640)), weightKg: i % 2 === 0 ? round(83.4 - (DAYS - 1 - i) * 0.055 + between(-0.35, 0.35), 1) : null,
    });
    const kind = { 1: "pull", 3: "push", 5: "legs" }[dow], trained = kind && i !== 5 && i !== 0;
    if (trained) {
      const [title, lifts] = SESSIONS[kind];
      add("training", "workout", date, "18:10", { title, type: "strength", minutes: Math.round(between(48, 62)), effort: 7, exercises: lifts.map(([name, move, muscle, secondary, kg, amount, weightPer, step]) => ({ name, move, muscle, secondary, ...(weightPer ? { weightPer } : {}), sets: Array.from({ length: 3 }, () => (move === "plank" ? { seconds: amount + week * 5 } : { reps: amount + (kg ? 0 : week), ...(kg ? { weightKg: kg + week * step } : {}) })) })) });
      workouts.push({ id: `demo-${date}`, date, start: `${date}T${"18:05"}:00.000Z`, type: "strength training", minutes: 55, kcal: 340 });
    }
    if (dow === 0 && i !== 0) add("training", "workout", date, "10:30", { title: "Climbing with friends", type: "climbing", minutes: 90, effort: 6, exercises: [] });
    const meal = (time, [name, kcal, proteinG]) => add("food", "meal", date, time, { name, kcal, proteinG, estimate: true });
    meal("08:05", pick(BREAKFAST));
    meal("12:40", pick(LUNCH));
    if (i > 0) { meal("16:10", pick(SNACK)); meal("19:40", pick(DINNER)); }
    if (i % 2 === 0 || i < 4) add("mind", "mood", date, "09:15", shortNight ? { mood: "foggy", moodScore: 2, energy: 2 } : { mood: pick(["calm", "focused", "good", "a bit restless"]), moodScore: pick([3, 4, 4, 5]), energy: pick([3, 4, 4]) });
    if (!weekend) add("focus", "focus", date, "09:30", { title: pick(["Portfolio case study", "Client proposal", "Design review prep"]), minutes: Math.round(between(50, 130) / 5) * 5, ...(i % 3 === 0 ? { done: true } : {}) });
    if (rnd() < 0.75 || i === 0) add("habits", "habit", date, "22:10", { habitId: "h_read", done: true });
    if (rnd() < 0.55) add("habits", "habit", date, "07:50", { habitId: "h_stretch", done: true });
    else if (rnd() < 0.3) add("habits", "habit", date, "07:50", { habitId: "h_stretch", done: false });
    if (i === 9) add("mind", "note", date, "20:30", { text: "First full case study draft is out. Felt great." });

    const status = (p) => (i === 0 ? "open" : rnd() < p ? "done" : "skipped");
    const main = weekend ? ["training", dow === 0 ? "Climbing with friends" : "Long easy walk", dow === 0 ? "90 min" : "60 min", "10:30"] : ["focus", pick(["One case study page", "Client proposal", "Next case study, first draft"]), "one clear result", "09:30"];
    const items = [{ area: main[0], title: main[1], target: main[2], why: weekend ? "You said it makes your weekend" : "Your head is clearest before lunch", when: main[3], isMain: true, status: status(0.85), note: null }];
    if (kind) items.push({ area: "training", title: shortNight ? "Short walk instead of lifting" : SESSIONS[kind][0], target: shortNight ? "25 min" : "3 lifts, 3 sets", why: shortNight ? "A short night; lifting moves to the next one" : "Same lifts as last week, a touch heavier", when: "18:00", isMain: false, status: trained ? "done" : status(0.9), note: null, workout: shortNight ? null : session(50, PLANNED[kind]) });
    items.push({ area: "food", title: "Protein at every meal", target: "140 g", why: "Keeps strength while you lean out", when: null, isMain: false, status: status(0.7), note: null });
    if (dow % 2 === 0) items.push({ area: "sleep", title: "Screens off early", target: "by 23:00", why: "Your best weeks had steady bedtimes", when: "23:00", isMain: false, status: status(0.65), note: null });
    plans.push({ date, headline: shortNight ? "Keep it light, protect one good hour" : weekend ? "Move outside, then rest" : "One strong page, then a good session", reason: shortNight ? "A short night, so the hard session can wait a day." : weekend ? "You train best in the week when the weekend is easy." : "You slept well and mornings are when you write best.", items });
  }
  // Part of today is already behind Alex.
  const now = plans.at(-1);
  now.items[0].status = "done";
  now.items[0].note = "done before lunch";
  // Today always shows a full session, whatever weekday it is.
  now.items = [...now.items.filter((i) => i.area !== "training" || i.isMain), {
    area: "training", title: "Full-body gym session", target: "45 min", why: "Same lifts as last week, a touch heavier", when: "18:00", isMain: false, status: "open", note: null,
    workout: session(45, [ex("goblet_squat", 3, [8, 10], 90, 24), ex("overhead_press", 3, [6, 8], 120, 18), ex("seated_row", 3, [8, 12], 90, 65), ex("plank", 3, 45, 45)]),
  }];
  Object.assign(now, { headline: "Easy morning, strong evening", reason: "You slept well, and evenings are when you like to train." });
  const breakfast = entries.find((e) => e.date === today && e.kind === "meal");
  Object.assign(breakfast.data, { name: "Two eggs on rye toast", kcal: 390, proteinG: 24 });
  const at = (d, t) => new Date(`${plus(today, d)}T${t}:00.000Z`).toISOString();
  return {
    healthDays, workouts,
    data: {
      settings: { timezone: TZ, language: "en", theme: "ember" },
      profile: {
        name: "Alex", sex: "other", age: 32, ageSaidOn: plus(today, -29), heightCm: 178, aim: "More energy for design work and a stronger upper body", trainingLikes: "Climbing, pull days, short sessions", trainingDislikes: "Running, crowded gyms",
        foodStyle: "Simple home cooking, three meals and a snack", foodDislikes: "Mushrooms", usualDay: "Up at 7, design work 9 to 17, free evenings", wakeTime: "07:00", bedTime: "23:15", mainFocus: "Finish the portfolio", kcalTarget: 2300, proteinTarget: 140,
      },
      goal: { text: "Lean and strong enough for a first pull-up set of ten", targetKg: 79 },
      habits: [{ id: "h_read", title: "Read 10 pages", icon: "book.fill", perWeek: 7, createdOn: plus(today, -29) }, { id: "h_stretch", title: "Morning stretch", icon: "figure.flexibility", perWeek: 4, createdOn: plus(today, -29) }],
      entries, constraints: [{ text: "Evenings are tight: training done by 20:00", area: "training", from: plus(today, -1), until: plus(today, 2) }], memory: ["Sam is the climbing partner on Sundays", "Portfolio review with a friend next month"],
      plans: [...plans, {
        date: plus(today, 1), headline: "Write early, train in the evening", reason: "Pressing rests tomorrow, so hips and back get their turn.",
        items: [
          { area: "focus", title: "Second case study outline", target: "one page", why: "The first one gave you momentum", when: "09:30", isMain: true, status: "open", note: null },
          { area: "training", title: "Pull and hinge gym session", target: "45 min", why: "Balances today's pressing", when: "18:00", isMain: false, status: "open", note: null,
            workout: session(45, [ex("romanian_deadlift", 3, [6, 8], 150, 80), ex("lat_pulldown", 3, [8, 10], 90, null, 3), ex("split_squat", 2, [8, 10], 60, null, 3), ex("biceps_curl", 2, [10, 12], 60, 15)]) },
          { area: "food", title: "Protein at every meal", target: "140 g", why: null, when: null, isMain: false, status: "open", note: null },
        ],
      }],
      messages: [
        { role: "mirror", text: "Hi, I'm Mirror. You just talk to me, and I keep track of your food, training, sleep and work and plan your days around you. So, what would you most like to change right now?", at: at(-29, "08:00"), receipts: [] },
        { role: "user", text: "More energy for work, and I want to finally look strong.", at: at(-29, "08:01"), receipts: [] },
        { role: "mirror", text: "Good pair, they help each other. Which kind of training do you actually enjoy?", at: at(-29, "08:01"), receipts: [{ area: "focus", kind: "profile", title: "What matters to you", detail: "More energy for work and a stronger upper body", entryId: null }] },
        { role: "user", text: "Evenings are tight this week. What about training?", at: at(-1, "07:40"), receipts: [] },
        { role: "mirror", text: "Then we keep it short. Sessions start at six and you are done well before eight for the next few days.", at: at(-1, "07:41"), receipts: [{ area: "training", kind: "plan", title: "Plan changed", detail: "Evenings are tight: training done by 20:00, for three days", entryId: null }] },
        { role: "user", text: "Two eggs on rye toast", at: at(0, "07:05"), receipts: [] },
        { role: "mirror", text: "A solid start. The case study is your main thing this morning, around half past nine.", at: at(0, "07:05"), receipts: [{ area: "food", kind: "meal", title: "Two eggs on rye toast", detail: "About 390 kcal, 24 g protein (estimate)", entryId: breakfast.id }] },
      ],
    },
  };
}

const old = await signIn(USER);
await api(old, "DELETE", "/v1/account");
const token = await signIn(USER), demo = build();
await api(token, "PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: true });
await api(token, "POST", "/dev/import", demo.data);
await api(token, "POST", "/v1/health", { days: demo.healthDays, workouts: demo.workouts, deletedIds: [] });
console.log(`${USER} is ready: ${demo.data.entries.length} entries, ${demo.data.plans.length} plans, ${demo.healthDays.length} health days (${TZ})`);

if (CONTRACT) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "contract");
  mkdirSync(dir, { recursive: true });
  // Locally the developer's own computer transcribes; the examples show what users get.
  const asDeployed = (_, v) => (Array.isArray(v) && v.some((x) => x?.purpose === "voice") ? v.map((x) => (x.purpose === "voice" ? { ...x, name: "Cloudflare (Workers AI)" } : x)) : v);
  const write = (name, body) => writeFileSync(join(dir, `${name}.json`), `${JSON.stringify(body, asDeployed, 2)}\n`);
  const cursor = (await api(token, "GET", "/v1/changes")).cursor;
  const gets = {
    "health-check": "/v1/health-check", me: "/v1/me", messages: "/v1/messages?limit=100", changes: `/v1/changes?cursor=0.${cursor.split(".")[1]}`, today: "/v1/today", day: `/v1/day?date=${plus(today, -1)}`,
    calendar: `/v1/calendar?from=${plus(today, -34)}&to=${plus(today, 1)}`, body: "/v1/body", trends: "/v1/trends?days=30", known: "/v1/known", export: "/v1/export",
  };
  for (const [name, path] of Object.entries(gets)) write(name, await api(token, "GET", path));
  write("today-workout", await api(token, "GET", "/v1/today")); // the example API.md points to for a full workout
  // Written by hand from the contract: a real challenge is signed, and routes behind the flag answer 404 here.
  write("auth-challenge", { nonce: "signed-value-from-the-server", expiresAt: "2026-01-01T12:10:00.000Z" });
  write("connections", { connections: [{ id: "whoop", connected: false, lastSync: null }] });
  // The same screens for someone who has just signed up: every nullable field is null.
  await api(await signIn("contract-empty"), "DELETE", "/v1/account");
  const empty = await signIn("contract-empty");
  for (const name of ["me", "messages", "today", "body", "trends", "known"]) write(`${name}-empty`, await api(empty, "GET", gets[name]));
  await api(empty, "DELETE", "/v1/account");
  await api(token, "DELETE", "/v1/account");
  console.log(`contract examples written to ${dir}`);
}
