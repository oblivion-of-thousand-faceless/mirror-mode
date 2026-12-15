-- Mirror_Mode health journal. Agents write here with the sqlite3 CLI.
-- Path: ~/MirrorMode/data/mirror.sqlite. Dates are local (the configured timezone), ISO format.

CREATE TABLE IF NOT EXISTS meals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,            -- 2026-11-28
  time TEXT,                     -- 13:10
  name TEXT NOT NULL,            -- "Chicken, rice, broccoli"
  items TEXT,                    -- JSON array: [{"food":"banana","grams":120,"count":1}]
  kcal INTEGER,
  protein_g REAL,
  carbs_g REAL,
  fat_g REAL,
  source TEXT NOT NULL,          -- box | photo | text
  confidence TEXT,               -- high | medium | low
  photo_path TEXT,
  message_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workouts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  start_time TEXT,
  kind TEXT,                     -- push | pull | legs | cardio | other
  duration_min INTEGER,
  notes TEXT,
  message_id TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workout_id INTEGER REFERENCES workouts(id),
  date TEXT NOT NULL,
  exercise TEXT NOT NULL,        -- "bench press"
  muscle TEXT,                   -- chest | shoulders | triceps | back | biceps | quads | hamstrings | glutes | calves | core
  weight_kg REAL,
  reps INTEGER,
  set_no INTEGER
);

CREATE TABLE IF NOT EXISTS weights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  time TEXT,
  kg REAL NOT NULL,
  source TEXT,                   -- photo | text | apple_health
  message_id TEXT
);

CREATE TABLE IF NOT EXISTS diary (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  time TEXT,
  mood TEXT,                     -- one or two words: "calm, tired"
  energy INTEGER,                -- 1..5 if stated or clearly implied
  text TEXT NOT NULL,            -- what the user said, cleaned up, in their own words
  message_id TEXT
);

CREATE INDEX IF NOT EXISTS meals_date ON meals(date);
CREATE INDEX IF NOT EXISTS sets_date ON sets(date);
CREATE INDEX IF NOT EXISTS weights_date ON weights(date);
CREATE INDEX IF NOT EXISTS diary_date ON diary(date);

-- One row per day and source. Filled by the Apple Health / WHOOP importers or from chat ("slept 5 h").
CREATE TABLE IF NOT EXISTS health_daily (
  date TEXT NOT NULL,
  source TEXT NOT NULL,          -- whoop | apple_health | chat
  sleep_min INTEGER,             -- time asleep
  sleep_need_min INTEGER,
  recovery INTEGER,              -- 0..100 (WHOOP)
  hrv_ms REAL,                   -- RMSSD
  rhr REAL,
  steps INTEGER,
  active_kcal INTEGER,
  strain REAL,
  bedtime TEXT,                  -- local HH:MM when the night's sleep started
  wake_time TEXT,                -- local HH:MM when it ended
  sleep_performance INTEGER,     -- 0..100, sleep vs need (WHOOP)
  sleep_consistency INTEGER,     -- 0..100, same bedtime and wake time as usual (WHOOP)
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (date, source)
);

-- Body estimates from the user's own photos (not the goal photo).
CREATE TABLE IF NOT EXISTS body_estimates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  weight_kg REAL,
  height_cm REAL,
  body_fat_pct REAL,             -- best visual estimate
  muscle_level REAL,             -- 0 untrained .. 1 very muscular
  waist_cm REAL,
  notes TEXT,
  photo_path TEXT,
  message_id TEXT
);
