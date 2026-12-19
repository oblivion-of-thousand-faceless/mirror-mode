// Wire types of API v1. docs/API.md is the source; nullable fields are always present.

export const AREAS = ["training", "food", "sleep", "focus", "habits", "mind", "body"] as const;
export type Area = (typeof AREAS)[number];
export type Source = "chat" | "apple_health" | "whoop";

export type Receipt = { id: string; area: Area; kind: string; title: string; detail: string | null; undoable: boolean; undone: boolean; at: string };
export type Attachment = { kind: "photo" | "audio"; key: string; mime: string; durationSec: number | null };
export type MessageStatus = "queued" | "working" | "done" | "error";
export type Message = {
  seq: number; rev: number; id: string; role: "user" | "mirror"; text: string; transcript: string | null; attachments: Attachment[];
  status: MessageStatus; activity: string | null; receipts: Receipt[]; replyTo: string | null; createdAt: string;
};

export type PlanItem = {
  id: string; date: string; area: Area; title: string; target: string | null; why: string | null; when: string | null; isMain: boolean;
  status: "open" | "done" | "skipped"; note: string | null; workout: Workout | null;
};
export type Workout = { minutes: number | null; warmup: string | null; exercises: PlannedExercise[] };
export type PlannedExercise = {
  move: string; name: string; muscle: string; secondary: string[]; equipment: string; sets: number; repsLow: number | null; repsHigh: number | null; seconds: number | null; perSide: boolean; restSec: number;
  weightKg: number | null; weightPer: "total" | "hand" | null; effort: string | null; last: string | null; setup: string; steps: string[]; watch: string[];
};
export type Energy = {
  score: number; label: string; confidence: "low" | "medium" | "high"; parts: { id: string; label: string; value: number; text: string }[];
};
export type Habit = { id: string; title: string; icon: string; last7: (boolean | null)[]; doneToday: boolean; perWeek: number | null };
export type Cause = { tone: "good" | "bad" | "neutral"; text: string };

/** Where the weight is heading, for somebody who wants to weigh less. `line` and `corridor` are there once enough weigh-ins are. */
export type Course = {
  state: "needs" | "learning" | "stale" | "unsure" | "on" | "slow" | "fast" | "there"; title: string; text: string; points: { date: string; kg: number }[];
  line: { from: string; to: string; fromKg: number; toKg: number } | null; corridor: { from: string; to: string; startKg: number; lowKg: number; highKg: number } | null;
};

export type Today = {
  date: string; weekday: string; planState: "onboarding" | "waiting" | "planning" | "ready"; headline: string | null; reason: string | null;
  items: PlanItem[]; next: { date: string; headline: string | null; items: PlanItem[] } | null;
  energy: Energy | null;
  sleep: { minutes: number; usualMinutes: number | null; bedtime: string | null; wake: string | null; source: Source } | null;
  food: { kcal: number; kcalTarget: number | null; proteinG: number; proteinTarget: number | null; meals: number };
  movement: { steps: number | null; usualSteps: number | null; workoutMinutes: number | null } | null;
  habits: Habit[]; causes: Cause[]; course: Course | null; health: { connected: boolean; lastSync: string | null };
};
/** A line of what is known. `ref` names it in About and for the agents' tools. */
export type Fact = { ref: string; area: Area; label: string | null; text: string; detail: string | null; /** Can be taken out of use by saying so; the rest is only corrected. */ droppable: boolean };
export type Noticed = { ref: string; area: Area; text: string; parts: { part: "morning" | "afternoon" | "evening" | null; label: string; done: number; of: number }[]; notes: string[] };
export type Known = { noticed: Noticed[]; limits: Fact[]; said: Fact[]; remembered: Fact[]; /** Findings from health data are left out while the agents may not see it. */ paused: boolean };
export type Entry = { id: string; area: Area; kind: string; time: string | null; title: string; detail: string | null; photoKey: string | null; source: Source };
export type MuscleState = {
  id: string; load: number; sets7d: number; lastTrained: string | null; hoursSince: number | null;
  trend: "up" | "flat" | "down" | "none"; trendPct: number | null; note: string;
};
export type Series = {
  id: string; title: string; unit: string; area: Area; points: { date: string; value: number }[]; usualLow: number | null; usualHigh: number | null; summary: string;
};
