import { beforeEach, describe, expect, it } from "vitest";
import { localParts } from "../src/core/time.ts";
import { dateWords, dayWords, happenedWords, itemTitle, settleTimes, shorten, tidy, untilWords } from "../src/core/wording.ts";
import { saysNothing, timesAWeek, yearsOld } from "../src/i18n.ts";
import { ai, onboard, okPlan, plus, resetAi, signIn, today, tool } from "./helpers.ts";

beforeEach(resetAi);
const zoneAt = (hour: number) => Array.from({ length: 24 }, (_, i) => (i === 11 ? "UTC" : `Etc/GMT${i > 11 ? "+" : ""}${i - 11}`)).find((z) => Number(localParts(z).time.slice(0, 2)) === hour)!;
const item = (title: string, o: object = {}) => ({ area: "training", title, isMain: true, ...o });

describe("words", () => {
  it("says dates the way people do, in both languages", () => {
    const sat = "2026-12-19";
    expect(["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-28", "2027-01-03"].map((d) => untilWords(d, sat, "en"))).toEqual(["just for today", "until tomorrow", "until Monday", "until 28 December", "until 3 January 2027"]);
    // "until Monday", "until 28 December", "for Wednesday"
    expect([untilWords("2026-12-21", sat, "uk"), untilWords("2026-12-28", sat, "uk"), dayWords("2026-12-23", sat, "uk")]).toEqual(["\u0434\u043e \u043f\u043e\u043d\u0435\u0434\u0456\u043b\u043a\u0430", "\u0434\u043e 28 \u0433\u0440\u0443\u0434\u043d\u044f", "\u0441\u0435\u0440\u0435\u0434\u0443"]);
    expect([happenedWords("2026-12-16", sat, "uk"), happenedWords("2026-12-16", sat, "en"), happenedWords("2026-12-01", sat, "uk")]).toEqual(["\u0443 \u0441\u0435\u0440\u0435\u0434\u0443", "Wednesday", "1 \u0433\u0440\u0443\u0434\u043d\u044f"]);
    expect([dayWords("2026-12-18", sat, "en"), dayWords("2026-12-14", sat, "en"), dayWords("2026-12-01", sat, "en")]).toEqual(["yesterday", "Monday", "1 December"]);
    const y = String(new Date().getUTCFullYear());
    expect(tidy(`Rest until ${y}-12-21.`)).toBe("Rest until 21 December.");
    expect(tidy(`\u0434\u043e ${y}-12-21`)).toBe("\u0434\u043e 21 \u0433\u0440\u0443\u0434\u043d\u044f");
    expect(dateWords("1990-05-03", "en")).toBe("3 May 1990");
  });
  it("turns orders into things and leaves the rest alone", () => {
    expect(["Do a full-body gym session", "Take a long walk", "Do yoga", "Do not skip lunch", "Dorsal stretch", "Early night", "Eat a big lunch"].map(itemTitle)).toEqual(["Full-body gym session", "Long walk", "Yoga", "Do not skip lunch", "Dorsal stretch", "Early night", "Big lunch"]);
    expect(shorten("one two three four", 12)).toBe("one two\u2026");
  });
  it("makes the time of an item agree with its target", () => {
    const fix = (area: string, when: string | null, target: string, trust: "target" | "when" = "target") => { const r = settleTimes({ area, when, target }, trust); return [r.when, r.target]; };
    expect(fix("sleep", "22:30", "by 23:00")).toEqual(["23:00", "by 23:00"]);
    expect(fix("training", "17:00", "18:00-19:00")).toEqual(["18:00", "18:00-19:00"]);
    expect(fix("focus", "09:00", "done by 11:00")).toEqual(["09:00", "done by 11:00"]);
    expect(fix("focus", "12:00", "done by 11:00")).toEqual([null, "done by 11:00"]);
    expect(fix("training", "18:00", "1:30 h easy")).toEqual(["18:00", "1:30 h easy"]);
    expect(fix("sleep", "22:00", "by 23:00", "when")).toEqual(["22:00", "by 22:00"]);
    expect(fix("sleep", null, "by 23:00")).toEqual([null, "by 23:00"]);
  });
  it("knows an empty answer from a real one", () => {
    expect(["None", "No injuries", "no known allergies or restrictions", "No injuries mentioned", "\u043d\u0435\u043c\u0430\u0454", "\u0431\u0435\u0437 \u0442\u0440\u0430\u0432\u043c"].map(saysNothing)).toEqual(Array(6).fill(true));
    expect(saysNothing("\u0422\u0440\u0430\u0432\u043c \u043d\u0435\u043c\u0430\u0454")).toBe(true); // the same words in the usual order
    // the last two: "none", "no injuries"
    expect(["No running", "No dairy", "Old knee injury", "No pain-free squats yet"].map(saysNothing)).toEqual(Array(4).fill(false));
  });
  it("counts in Ukrainian", () => {
    expect([1, 2, 5, 11, 22].map((n) => yearsOld("uk", n).split(" ")[1])).toEqual(["\u0440\u0456\u043a", "\u0440\u043e\u043a\u0438", "\u0440\u043e\u043a\u0456\u0432", "\u0440\u043e\u043a\u0456\u0432", "\u0440\u043e\u043a\u0438"]);
    expect(timesAWeek("en", 1)).toBe("once a week");
  });
});

it("writes plan receipts and items like a person would", async () => {
  const tz = zoneAt(10), u = await signIn(undefined, { timezone: tz }), date = localParts(tz).date;
  ai.planner.push(okPlan([item("Do a full-body gym session", { when: "18:00", target: "45 min", workout: { exercises: [{ move: "seated_row", sets: 3, repsLow: 8, repsHigh: 10, restSec: 90 }, { move: "lat_pulldown", sets: 3, repsLow: 8, repsHigh: 10, restSec: 90 }] } }), { area: "sleep", title: "Early night", when: "22:30", target: "by 23:00", isMain: false }]), { text: "x" });
  await onboard(u);
  const t = await u.get("/v1/today"), gym = t.items.find((i: any) => i.area === "training");
  expect(t.items.map((i: any) => [i.title, i.when])).toEqual([["Full-body gym session", "18:00"], ["Early night", "23:00"]]);
  ai.mirror.push(tool("change_plan", { update: [{ id: gym.id, title: "Do an upper-body gym session", workout: { do: "keep" } }], constraint: { text: "Sore right knee: no squats, lunges, deadlifts, jumps or running.", area: "training", until: plus(date, 2) }, reason: `Easy until ${plus(date, 2)}` }), { text: `Easy until ${plus(date, 2)}.` });
  const r = (await u.say("my knee hurts")).reply;
  expect(r.receipts).toMatchObject([{ title: "Plan changed", detail: `Upper-body gym session instead of full-body gym session. Sore right knee: no squats, lunges, deadlifts, jumps or running, ${untilWords(plus(date, 2), date, "en")}` }]);
  ai.mirror.push(tool("change_plan", { update: [{ id: gym.id, when: "19:30" }] }), { text: "ok" });
  expect((await u.say("later please")).reply.receipts[0].detail).toBe("Upper-body gym session at 19:30");
  ai.mirror.push(tool("log_meal", { name: "Soup", date: plus(date, -1) }), { text: "ok" });
  expect((await u.say("soup yesterday")).reply.receipts[0].detail).toBe("Yesterday");
  for (const path of ["/v1/messages", "/v1/today"]) {
    const shown = JSON.stringify(await u.get(path), (k, v) => (["date", "createdAt", "at", "lastSync"].includes(k) ? undefined : v));
    expect(shown).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  }
});

it("notes one short line per area, each undoable on its own, and nothing for empty facts", async () => {
  const u = await signIn();
  ai.mirror.push(tool("save_profile", { aim: "Look strong again", trainingLikes: "Likes bouldering, long walks", trainingDislikes: "Running", foodDislikes: "None", limits: "No injuries", wakeTime: "07:00", age: 34 }), { text: "ok" });
  const r = (await u.say("I'm 34, up at 7, love bouldering and walks, hate running, want to look strong, no injuries")).reply.receipts;
  expect(r.map((x: any) => [x.area, x.title, x.detail])).toEqual([["training", "How you train", "Likes bouldering, long walks; not a fan of running"], ["sleep", "Your sleep", "Up at 07:00"], ["focus", "What matters to you", "Look strong again"], ["body", "About you", "34 years old"]]);
  ai.mirror.push({ tools: [{ name: "set_goal", input: { text: "Look strong again" } }, { name: "save_profile", input: { mainFocus: "Portfolio", usualDay: "Up at 7, desk job" } }] }, { text: "ok" });
  expect((await u.say("and the portfolio")).reply.receipts).toMatchObject([{ title: "What matters to you", detail: "Main thing now: portfolio" }]); // the goal is the aim they just named
  expect((await u.get("/v1/body")).goal.text).toBe("Look strong again");
  await u.say("ok");
  expect(ai.prompts.at(-1)!.text).toContain("limits: No injuries"); // known, so it is not asked again
  expect((await u.req("POST", `/v1/receipts/${r[0].id}/undo`)).status).toBe(200);
  const p = (await u.get("/v1/export")).profile;
  expect([p.trainingLikes, p.wakeTime, p.age, p.ageSaidOn, p.birthYear]).toEqual([undefined, "07:00", 34, today(), undefined]);
  ai.mirror.push(tool("save_profile", { wakeTime: "07:00" }), { text: "ok" });
  expect((await u.say("up at 7 as I said")).reply.receipts).toEqual([]);
  ai.mirror.push(tool("save_profile", { limits: "Old knee injury" }), { text: "ok" }, tool("save_profile", { limits: "No injuries" }), { text: "ok" });
  await u.say("old knee injury");
  expect((await u.say("the knee is fine now")).reply.receipts).toMatchObject([{ detail: "No injuries" }]); // replaces something real, so it shows
});

it("never stores a birth year nobody said", async () => {
  const u = await signIn();
  ai.mirror.push({ tools: [{ name: "save_profile", input: { birthYear: 1992 } }, { name: "save_profile", input: { birthDate: "1992-01-01" } }] }, { text: "ok" });
  expect((await u.say("I'm 34")).reply.receipts).toEqual([]);
  expect(ai.prompts.at(-1)!.results).toContain("They did not say that year");
  ai.mirror.push(tool("save_profile", { age: 34 }), { text: "ok" }, tool("save_profile", { birthDate: "1992-05-03" }), { text: "ok" });
  await u.say("34");
  expect((await u.say("born 3 May 1992")).reply.receipts).toMatchObject([{ detail: "Born 3 May 1992" }]);
  const p = (await u.get("/v1/export")).profile;
  expect([p.birthDate, p.age]).toEqual(["1992-05-03", undefined]);
  ai.mirror.push(tool("save_profile", { age: 16 }), { text: "ok" });
  expect((await u.say("I'm 16")).reply.receipts).toEqual([]);
});
