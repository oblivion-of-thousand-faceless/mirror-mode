// The specialists as data. Adding one is a new entry here; the tool's choices, the planner and the prompts follow.
import { FOCUS, FOOD, SLEEP, TRAINING } from "./knowledge.ts";

export type Specialist = { id: string; title: string; role: string; knowledge: string; activity: string };

export const SPECIALISTS = [
  { id: "training", title: "Training", role: "You are a strength coach and physiotherapist. Safety first, then progress with movement this person enjoys. For pain: find the pain-free variation and keep the rest going.", knowledge: TRAINING, activity: "Thinking about your training" },
  { id: "food", title: "Food", role: "You are a sports dietitian. You work with what this person already likes to eat and change as little as possible.", knowledge: FOOD, activity: "Thinking about your food" },
  { id: "sleep", title: "Sleep", role: "You are a sleep coach. Small changes to light, timing and evenings, never worry about a single night.", knowledge: SLEEP, activity: "Thinking about your sleep" },
  { id: "focus", title: "Focus", role: "You help people get the one thing that matters done, at the hour when they have the energy for it.", knowledge: FOCUS, activity: "Thinking about your day" },
] as const satisfies readonly Specialist[];

export const SPECIALIST_IDS = SPECIALISTS.map((s) => s.id) as [(typeof SPECIALISTS)[number]["id"], ...(typeof SPECIALISTS)[number]["id"][]];
export const specialist = (id: string) => SPECIALISTS.find((s) => s.id === id)!;
export const ALL_KNOWLEDGE = SPECIALISTS.map((s) => s.knowledge).join("\n\n");
