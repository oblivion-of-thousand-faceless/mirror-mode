"""Fills the journal with ten days of a plausible cut so the Me tab can be checked in the simulator.

The story: 1 800 kcal a day from four meal-prep boxes, three workouts a week (Mon/Wed/Fri, upper/lower),
WHOOP-style nights where late bedtimes and late dinners show up as lower recovery the next morning.
Last night was one of those, so today's card has something to explain. Today is half eaten.

Demo rows are tagged with message_id 'demo' (health rows with source 'demo') and removed by tools/reset-test-data.sh.
Usage: python3 seed_demo.py [--today YYYY-MM-DD] [--days 10] [--start-kg 95]
"""
import argparse, datetime as dt, os, random, sqlite3

p = argparse.ArgumentParser()
p.add_argument("--today", default=dt.date.today().isoformat())
p.add_argument("--days", type=int, default=10)
p.add_argument("--start-kg", type=float, default=95.0)
a = p.parse_args()
random.seed(11)
db = sqlite3.connect(os.path.join(os.environ.get("MIRROR_HOME", os.path.expanduser("~/MirrorMode")), "data", "mirror.sqlite"))
today = dt.date.fromisoformat(a.today)
start = today - dt.timedelta(days=a.days - 1)

# Upper/lower split, each twice in ten days. Loads are (first session, second session): most lifts go up,
# some hold, one slips after a short night, so the strength map has all three states.
SPLIT = {
    "upper": [("bench press", "chest", (70, 72.5), 8, 4), ("overhead press", "shoulders", (40, 40), 10, 3),
              ("lat pulldown", "lats", (60, 65), 10, 4), ("barbell row", "upper_back", (60, 60), 8, 3),
              ("EZ-bar curl", "biceps", (32.5, 30), 10, 3), ("triceps pushdown", "triceps", (35, 37.5), 12, 3)],
    "lower": [("squat", "quads", (80, 85), 8, 4), ("romanian deadlift", "hamstrings", (70, 75), 10, 3),
              ("hip thrust", "glutes", (70, 70), 10, 3), ("calf raise", "calves", (60, 60), 15, 3)],
}
BOXES = [("09:00", "Box 1 · oats, skyr, berries", 380, 30), ("12:30", "Box 2 · chicken, rice, broccoli", 520, 48),
         ("16:00", "Box 3 · tuna wrap", 400, 34), ("19:30", "Box 4 · beef, potatoes, salad", 500, 46)]

for sql in ["DELETE FROM meals WHERE message_id='demo'", "DELETE FROM weights WHERE message_id='demo'",
            "DELETE FROM sets WHERE workout_id IN (SELECT id FROM workouts WHERE message_id='demo')",
            "DELETE FROM workouts WHERE message_id='demo'", "DELETE FROM diary WHERE message_id='demo'",
            "DELETE FROM health_daily WHERE source='demo'"]:
    db.execute(sql)

# Nights that end on these mornings started late, after a late dinner the evening before.
late_mornings = {today - dt.timedelta(days=6): "00:40", today - dt.timedelta(days=3): "01:05", today: "00:50"}

def hm(minutes):
    minutes %= 1440
    return f"{minutes // 60:02d}:{minutes % 60:02d}"

kg = a.start_kg
order = ["upper", "lower"]
w_i = 0
for i in range(a.days):
    day = start + dt.timedelta(days=i)
    d = day.isoformat()
    is_today = day == today

    kg += -0.13 + random.uniform(-0.28, 0.28)
    db.execute("INSERT INTO weights (date, time, kg, source, message_id) VALUES (?, '07:40', ?, 'text', 'demo')", (d, round(kg, 1)))

    late_dinner = (day + dt.timedelta(days=1)) in late_mornings
    boxes = BOXES[:2] if is_today else BOXES
    for t, name, kcal, prot in boxes:
        if late_dinner and t == "19:30":
            t, name = "22:50", name + " (late)"
        db.execute("INSERT INTO meals (date, time, name, kcal, protein_g, source, confidence, message_id) VALUES (?, ?, ?, ?, ?, 'box', 'high', 'demo')",
                   (d, t, name, kcal + random.randint(-20, 20), prot))

    trained = day.weekday() in (0, 2, 4) and not is_today
    if trained:
        kind = order[w_i % 2]; nth = w_i // 2; w_i += 1
        wid = db.execute("INSERT INTO workouts (date, start_time, kind, duration_min, message_id) VALUES (?, '18:30', ?, 55, 'demo')", (d, kind)).lastrowid
        for ex, muscle, loads, reps, n in SPLIT[kind]:
            load = loads[min(nth, 1)]
            for s in range(1, n + 1):
                db.execute("INSERT INTO sets (workout_id, date, exercise, muscle, weight_kg, reps, set_no) VALUES (?, ?, ?, ?, ?, ?, ?)", (wid, d, ex, muscle, load, reps, s))

    # The night that ended this morning.
    late = day in late_mornings
    bed = (int(late_mornings[day][:2]) * 60 + int(late_mornings[day][3:])) if late else 23 * 60 + random.randint(5, 40)
    wake = 7 * 60 + random.randint(15, 40)
    asleep = (wake - bed) % 1440 - random.randint(18, 32)
    need = 480 + (25 if (day - dt.timedelta(days=1)).weekday() in (0, 2, 4) else 0)
    rec = random.randint(44, 52) if late else random.randint(64, 81)
    hrv = round(random.uniform(37, 42) if late else random.uniform(49, 58), 1)
    rhr = random.randint(62, 64) if late else random.randint(56, 59)
    strain = None if is_today else round(random.uniform(12, 14.5) if trained else random.uniform(6, 9), 1)
    db.execute("""INSERT OR REPLACE INTO health_daily (date, source, sleep_min, sleep_need_min, recovery, hrv_ms, rhr, steps, strain,
                  bedtime, wake_time, sleep_performance, sleep_consistency) VALUES (?, 'demo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
               (d, asleep, need, rec, hrv, rhr, random.randint(6500, 11000) if not is_today else 2100, strain,
                hm(bed), hm(wake), min(100, round(asleep / need * 100)), 52 if late else random.randint(78, 88)))

    if not is_today:
        db.execute("INSERT INTO diary (date, time, mood, energy, text, message_id) VALUES (?, '21:30', ?, ?, 'Demo entry.', 'demo')",
                   (d, "tired" if late else random.choice(["calm", "focused", "good"]), 3 if late else random.randint(3, 4)))

db.commit()
print(f"demo data seeded: {start} → {today} ({a.days} days, today half eaten)")
