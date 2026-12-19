import { describe, expect, it } from "vitest";
import { muscleStates } from "../src/core/muscles.ts";
import { addDays, dayKey, journalDate, journalInstant, zonedToUtc } from "../src/core/time.ts";
import { tidy } from "../src/core/wording.ts";

describe("time", () => {
  it("ends the day at 04:00 local time", () => {
    expect(journalDate("Europe/Berlin", new Date("2026-06-02T01:59:00Z"))).toBe("2026-06-01");
    expect(journalDate("Europe/Berlin", new Date("2026-06-02T02:01:00Z"))).toBe("2026-06-02");
    // Early on the day the clocks go forward: 01:30 UTC is 03:30 local, still the day before.
    expect(journalDate("Europe/Berlin", new Date("2026-03-29T01:30:00Z"))).toBe("2026-03-28");
    expect(["00:30", "23:00", "08:00"].sort((a, b) => dayKey(a).localeCompare(dayKey(b)))).toEqual(["08:00", "23:00", "00:30"]);
  });
  it("converts local times in summer, winter and far zones", () => {
    expect(zonedToUtc("2026-07-01", "18:00", "Europe/Berlin").toISOString()).toBe("2026-07-01T16:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "18:00", "Europe/Berlin").toISOString()).toBe("2026-12-01T17:00:00.000Z");
    expect(zonedToUtc("2026-12-01", "08:00", "Pacific/Auckland").toISOString()).toBe("2026-11-30T19:00:00.000Z");
    expect(journalInstant("2026-12-01", "00:30", "UTC").toISOString()).toBe("2026-12-02T00:30:00.000Z");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });
});

describe("muscles", () => {
  const now = new Date("2026-12-10T18:00:00Z");
  const w = (date: string, kg: number, time: string | null = "10:00") => ({ date, time, loggedAt: null, exercises: [{ name: "Bench press", muscle: "chest" as const, secondary: ["triceps" as const], sets: [{ reps: 8, weightKg: kg }, { reps: 8, weightKg: kg }] }] });
  const get = (ws: ReturnType<typeof w>[], id: string, tz = "UTC") => muscleStates(ws, "2026-12-10", now, tz).find((m) => m.id === id)!;
  it("uses the user's zone for hours since training", () => {
    expect(get([w("2026-12-10", 60)], "chest").hoursSince).toBe(8);
    expect(get([w("2026-12-10", 60)], "chest", "America/New_York").hoursSince).toBe(3);
  });
  it("copes with a lift logged without helper muscles", () => {
    const bare = { date: "2026-12-10", time: "10:00", loggedAt: null, exercises: [{ name: "Row", muscle: "lats" as const, sets: [{ reps: 8, weightKg: null }] }] };
    expect(muscleStates([bare], "2026-12-10", now, "UTC").find((m) => m.id === "lats")).toMatchObject({ sets7d: 1, hoursSince: 8 });
  });
  it("needs two sessions for a trend and counts helpers half", () => {
    expect(get([w("2026-12-08", 60)], "chest")).toMatchObject({ trend: "none", trendPct: null });
    expect(get([w("2026-12-01", 60), w("2026-12-08", 66)], "chest")).toMatchObject({ trend: "up", trendPct: 10 });
    expect(get([w("2026-12-08", 60)], "triceps")).toMatchObject({ sets7d: 1, lastTrained: null });
    expect(get([w("2026-11-10", 60)], "chest")).toMatchObject({ trend: "none", sets7d: 0 });
  });
});

it("removes long dashes but keeps ranges readable", () => {
  expect(tidy("Good \u2014 rest now")).toBe("Good, rest now");
  expect(tidy("8\u201310 reps")).toBe("8-10 reps");
});
