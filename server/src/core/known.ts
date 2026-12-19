// Everything the agents go by, in words for the person: what was noticed, what limits them now, what they said, what is remembered.
// Built from the agents' own view, so the screen never shows another picture than the one that shapes the plans. No model calls.
import { say, saysNothing, yearsOld, type Lang } from "../i18n.ts";
import type { Journal } from "../journal.ts";
import { areaPatterns, MOVABLE, PATTERN_DAYS, trainingPart, type AreaPattern } from "./patterns.ts";
import { ageOf, ofKind, type Profile, type Snapshot } from "./snapshot.ts";
import { addDays, fmtMinutes } from "./time.ts";
import type { Area, Fact, Known, Noticed } from "./types.ts";
import { untilWords } from "./wording.ts";

/** A part of the day "works" from this share on, and beats another one by at least this much. Our own guess, like the other thresholds. */
const WORKS = 0.6, CLEARLY = 0.2;

/**
 * What `forget` may drop from the profile. What somebody avoids can be an allergy, and injuries end by saying how they are now, so
 * those, like the aim and the person's own data, are only ever corrected.
 */
export const DROPPABLE: readonly (keyof Profile)[] = ["trainingLikes", "trainingDislikes", "trainingLevel", "foodStyle", "foodLikes", "kcalTarget", "proteinTarget", "wakeTime", "bedTime", "sleepNeedMinutes", "usualDay", "mainFocus"];

const FIELDS: [Area, keyof Profile][] = [
  ["focus", "aim"], ["focus", "mainFocus"], ["focus", "usualDay"], ["training", "trainingLikes"], ["training", "trainingDislikes"], ["training", "trainingLevel"], ["training", "equipment"],
  ["food", "foodStyle"], ["food", "foodLikes"], ["food", "foodDislikes"], ["food", "kcalTarget"], ["food", "proteinTarget"], ["sleep", "wakeTime"], ["sleep", "bedTime"], ["sleep", "sleepNeedMinutes"],
  ["body", "limits"], ["body", "okRegions"], ["body", "heightCm"], ["body", "other"],
];

/** Names a version of a value, so that a line read an hour ago cannot drop what was said since. */
export function mark(value: unknown) {
  let h = 5381;
  for (const c of JSON.stringify(value ?? null)) h = (h * 33 + c.codePointAt(0)!) >>> 0;
  return h.toString(36);
}
const same = (a: string | undefined, b: string | undefined) => Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();

function fieldText(p: Profile, k: keyof Profile, lang: Lang): string | null {
  switch (k) {
    case "equipment": return p.equipment?.length ? p.equipment.map((g) => say(lang, `g.${g}`)).join(", ") : null;
    case "okRegions": return p.okRegions?.length ? p.okRegions.map((r) => say(lang, `r.${r}`)).join(", ") : null;
    // Named regions count on their own, also when no words came with them.
    case "limits": return p.limits && !saysNothing(p.limits) ? p.limits : p.limitRegions?.length ? p.limitRegions.map((r) => say(lang, `r.${r}`)).join(", ") : null;
    case "kcalTarget": return p.kcalTarget ? say(lang, "kcal", p.kcalTarget) : null;
    case "proteinTarget": return p.proteinTarget ? say(lang, "protein", p.proteinTarget) : null;
    case "sleepNeedMinutes": return p.sleepNeedMinutes ? fmtMinutes(p.sleepNeedMinutes, lang) : null;
    case "heightCm": return p.heightCm ? say(lang, "f.cm", p.heightCm) : null;
    default: { const v = p[k]; return typeof v === "string" && !saysNothing(v) ? v : null; }
  }
}

export function saidFacts(s: Snapshot, lang: Lang): Fact[] {
  const p = s.profile, g = s.goal, out: Fact[] = [];
  const goal = [g?.text, g?.targetKg && say(lang, "kg", g.targetKg), g?.photoKey && say(lang, "k.photo")].filter(Boolean).join(", ");
  if (goal) out.push({ ref: "goal", area: "focus", label: say(lang, "l.goal"), text: goal, detail: null, droppable: false });
  for (const [area, k] of FIELDS) {
    if (k === "aim" && same(p.aim, g?.text)) continue; // one wish, saved in two places
    const text = fieldText(p, k, lang);
    if (text) out.push({ ref: `profile.${k}~${mark(p[k])}`, area, label: say(lang, `l.${k}` as Parameters<typeof say>[1]), text, detail: null, droppable: DROPPABLE.includes(k) });
  }
  const age = ageOf(p, s.today);
  if (age !== null) out.push({ ref: "profile.age", area: "body", label: say(lang, "l.age"), text: yearsOld(lang, age), detail: null, droppable: false });
  return out;
}

/** One finding per area, with every count behind it. */
export function noticed(j: Journal, s: Snapshot, lang: Lang): Noticed[] {
  const today = s.today, workouts = ofKind(s, "workout"), since = j.since();
  const all = areaPatterns(j.pastForAi(addDays(today, -PATTERN_DAYS)), today, new Set(workouts.map((w) => w.date)), since), time = trainingPart(workouts, today, s.tz, since.training);
  if (time && !all.some((p) => p.area === "training")) all.push({ area: "training", total: null, parts: [], stuck: [] });
  const t = (key: Parameters<typeof say>[1], ...args: (string | number)[]) => say(lang, key, ...args);
  return all.map((p): Noticed => {
    const when = p.area === "training" ? time : null, anytime = MOVABLE.includes(p.area), all = p.total && p.total.done + p.total.not;
    const parts: Noticed["parts"] = p.parts.map((x) => ({ part: x.part, label: t(`P.${x.part}`), done: x.done, of: x.of }));
    // The whole count stands next to the parts whenever they do not add up to it.
    if (p.total && all && (parts.reduce((n, x) => n + x.of, 0) !== all || parts.reduce((n, x) => n + x.done, 0) !== p.total.done)) parts.push({ part: null, label: t(parts.length ? "k.all" : "k.planned"), done: p.total.done, of: all });
    return {
      ref: `noticed.${p.area}`, area: p.area, text: headline(p, when, t),
      parts,
      notes: [...(when ? [t("k.timeNote", t(`in.${when.part}`), when.days, when.of)] : []), ...p.stuck.map((x) => (x.part ? t("k.stuckPartNote", t(`in.${x.part}`)) : t(anytime ? "k.stuckAnytimeNote" : "k.stuckNote")))],
    };
  });
}
function headline(p: AreaPattern, time: ReturnType<typeof trainingPart>, t: (key: Parameters<typeof say>[1], ...args: string[]) => string): string {
  const ranked = p.parts.map((x) => ({ ...x, share: x.done / x.of })).sort((a, b) => b.share - a.share || b.of - a.of), best = ranked[0];
  if (best && best.share >= WORKS) {
    const others = ranked.slice(1);
    // "Best" needs something it is better than.
    if (!others.length) return t("k.works", t(`in.${best.part}`));
    if (best.share - others[0]!.share >= CLEARLY) return t("k.best", t(`in.${best.part}`));
  }
  const stuck = p.stuck[0];
  if (stuck) return stuck.part ? t("k.stuckPart", t(`in.${stuck.part}`)) : t(MOVABLE.includes(p.area) ? "k.stuckAnytime" : "k.stuck");
  if (time) return t("k.time", t(`in.${time.part}`));
  return p.total && p.total.done / (p.total.done + p.total.not) >= WORKS ? t("k.mostly") : t("k.often");
}

export function known(j: Journal): Known {
  const s = j.snapshot(45), lang = j.lang();
  return {
    noticed: noticed(j, s, lang),
    limits: j.constraints(s.today).map((c) => ({ ref: c.id, area: c.area, label: null, text: c.text, detail: untilWords(c.until, s.today, lang), droppable: false })),
    said: saidFacts(s, lang),
    remembered: j.memories().map((m) => ({ ref: m.id, area: "mind" as const, label: null, text: m.text, detail: m.state === "used" ? null : say(lang, m.state === "withheld" ? "k.sharingOff" : "k.old"), droppable: true })),
    paused: j.hideSensor() && Boolean(j.store.meta("sensorSeen")),
  };
}
