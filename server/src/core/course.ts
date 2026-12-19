// Where the weight of somebody who wants to weigh less is heading, in plain words. It only looks: it never asks for less food, and
// it says when the pace is too quick. Counted from weigh-ins by code, without a model and without calories.
import { say, type Lang } from "../i18n.ts";
import type { Journal } from "../journal.ts";
import { ageOf, readProfile, type Goal } from "./snapshot.ts";
import { addDays, daysBetween } from "./time.ts";
import type { Course } from "./types.ts";

export type Weigh = { date: string; kg: number };
/** Share of body weight a week that counts as the line. */
export const PACE = { slow: -0.0025, fast: -0.0085, tooFast: -0.01 } as const;
export const MIN_WEIGHS = 8, WINDOW = 28;
const MIN_SPAN = 14, STALE = 10, AHEAD = 14, MESSAGES_BACK = 120;
const num = (d: string) => Math.round(Date.parse(`${d}T12:00:00Z`) / 864e5);

// Pregnancy, birth and nursing, eating disorders, illnesses and medicines where weight is a doctor's matter. English, then Ukrainian as
// \u escapes: pregnan-, childbirth, gave birth, breastfeeding (also the short form), anorex-, bulim-, eating disorder (also the short
// form), diabet-, insulin, GLP-1 medicines, kidney, cancer, oncolog-, chemotherapy, dialysis, heart failure.
const CARE = /pregnan|expecting a (?:baby|child)|trying to conceive|breast-?fe|nursing (?:my|the|our) (?:baby|son|daughter|child|newborn)|postpartum|gave birth|anorex|bulimi|\bbinge(?:s|d|ing)?\b(?![\s-]*watch)|purg(?:e|ing)|\barfid\b|eating disorder|disordered eating|diabet|\bt[12]d\b|insulin|\w+glutide\b|tirzepatide|ozempic|wegovy|saxenda|mounjaro|zepbound|\bglp|\bkidneys?\b(?!\s+beans?)|\brenal\b|\bckd\b|dialysis|\bcancer|chemo|heart failure|cirrhosis|crohn|\u0432\u0430\u0433\u0456\u0442\u043d|\u043f\u043e\u043b\u043e\u0433|\u043d\u0430\u0440\u043e\u0434\u0438\u043b\u0430|\u0433\u0440\u0443\u0434\u043d\p{L}* \u0432\u0438\u0433\u043e\u0434|(?<!\p{L})\u0433\u0432(?!\p{L})|\u0433\u043e\u0434\u0443\u044e|\u0430\u043d\u043e\u0440\u0435\u043a|\u0431\u0443\u043b\u0456\u043c|\u0440\u043e\u0437\u043b\u0430\u0434\p{L}* \u0445\u0430\u0440\u0447|(?<!\p{L})\u0440\u0445\u043f(?!\p{L})|\u0434\u0456\u0430\u0431\u0435\u0442|\u0456\u043d\u0441\u0443\u043b\u0456\u043d|\p{L}+\u0433\u043b\u0443\u0442\u0438\u0434|\u043e\u0437\u0435\u043c\u043f\u0456\u043a|(?<!\p{L})\u043d\u0438\u0440(?:\u043a|\u043e\u043a)|(?<!\p{L})\u0440\u0430\u043a(?:\u0443|\u043e\u043c)?(?!\p{L})|\u043e\u043d\u043a\u043e\u043b\u043e\u0433|\u0445\u0456\u043c\u0456\u043e\u0442\u0435\u0440\u0430\u043f|\u0434\u0456\u0430\u043b\u0456\u0437|\u0441\u0435\u0440\u0446\u0435\u0432\p{L}* \u043d\u0435\u0434\u043e\u0441\u0442\u0430\u0442/iu;
export const speaksAgainst = (words: string) => CARE.test(words);

export type Fit = { perDay: number; se: number; from: string; to: string; kgAtFrom: number; kgAtTo: number };
/** A straight line through the weigh-ins. Water stays for days, so the error is made wider than the textbook one. */
export function fit(ws: Weigh[]): Fit | null {
  const n = ws.length;
  if (n < MIN_WEIGHS || daysBetween(ws[0]!.date, ws[n - 1]!.date) < MIN_SPAN) return null;
  const xs = ws.map((w) => num(w.date)), mx = xs.reduce((a, b) => a + b, 0) / n, my = ws.reduce((a, w) => a + w.kg, 0) / n;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0), perDay = ws.reduce((a, w, i) => a + (xs[i]! - mx) * (w.kg - my), 0) / sxx;
  const at = (x: number) => my + perDay * (x - mx), rest = ws.reduce((a, w, i) => a + (w.kg - at(xs[i]!)) ** 2, 0) / (n - 2);
  return { perDay, se: 1.6 * Math.sqrt(rest / sxx), from: ws[0]!.date, to: ws[n - 1]!.date, kgAtFrom: at(xs[0]!), kgAtTo: at(xs[n - 1]!) };
}

/** The last four weeks, oldest first. One weigh-in far from its neighbours (clothes, another person, a slip) is left out. */
export function recent(all: Weigh[], today: string): Weigh[] {
  const ws = all.filter((w) => w.date <= today && w.date > addDays(today, -WINDOW)).sort((a, b) => a.date.localeCompare(b.date));
  return ws.filter((w, i) => {
    const near = ws.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a.kg - b.kg), mid = near[near.length >> 1]!;
    // Days in between allow for more: a real quick loss must not be taken for a slip.
    return near.length < 4 || Math.abs(w.kg - mid.kg) <= (0.035 + 0.003 * Math.abs(daysBetween(w.date, mid.date))) * mid.kg;
  });
}

const latest = (all: Weigh[], today: string) => all.filter((w) => w.date <= today).sort((a, b) => a.date.localeCompare(b.date)).at(-1);

type Heading = Exclude<Course["state"], "needs">;
/** Null: they do not want to weigh less, so there is no line to speak of. */
export function heading(all: Weigh[], targetKg: number, today: string): { state: Heading; weighs: Weigh[]; fit: Fit | null } | null {
  const weighs = recent(all, today), f = fit(weighs), last = weighs.at(-1) ?? latest(all, today); // a weigh-in that was left out is no fresh one
  if (!last) return null;
  const kg = f?.kgAtTo ?? last.kg, quiet = daysBetween(last.date, today) > STALE, out = (state: Heading) => ({ state, weighs, fit: quiet ? null : f });
  const pace = f ? (f.perDay * 7) / f.kgAtTo : 0, se = f ? (f.se * 7) / f.kgAtTo : 0;
  // Too quick is said first, whatever they wish for and however near the target is.
  if (f && !quiet && (pace < PACE.tooFast || pace + se < PACE.fast)) return out("fast");
  if (kg < targetKg * 0.98) return null;
  if (quiet) return out("stale");
  if (!f) return out("learning");
  if (kg <= targetKg * 1.01) return out("there");
  if (pace < PACE.fast) return out("unsure");
  if (pace <= PACE.slow) return out("on");
  return out(pace - 1.5 * se > PACE.slow ? "slow" : "unsure");
}

/**
 * True when weight is a doctor's matter. Code reads everything they said here, also what the agents may not see while health sharing
 * is off: turning that off must not bring the subject back. It also reads the messages, because an agent may not have saved it. Words
 * about somebody else count too: a wrong silence costs a card, the other mistake could cost health. `kg`: the lightest they may be now.
 */
function weightIsOff(j: Journal, today: string, kg: number | null): boolean {
  const p = readProfile(j.store), goal = j.store.doc<Goal>("goal"), age = ageOf(p, today), back = j.takenBack();
  const messages = j.store.all<{ id: string; text: string; transcript: string | null }>("SELECT id, text, transcript FROM messages WHERE role = 'user' AND created_at >= ?", `${addDays(today, -MESSAGES_BACK)}T00:00:00.000Z`);
  const said = [
    ...Object.values(p).filter((v): v is string => typeof v === "string"), goal?.text ?? "", ...messages.filter((m) => !back.has(m.id)).map((m) => `${m.text} ${m.transcript ?? ""}`),
    ...j.store.all<{ text: string }>("SELECT text FROM memory WHERE deleted = 0 UNION ALL SELECT text FROM constraints WHERE deleted = 0").map((r) => r.text),
  ];
  if (j.store.meta<boolean>("underage") || said.some(speaksAgainst)) return true;
  // With only a birth year, the birthday may still be ahead or already behind; the careful reading counts at both ends.
  const youngest = age !== null && p.birthYear != null && !p.birthDate && p.age == null ? age - 1 : age;
  if (age !== null && (youngest! < 18 || age >= 65)) return true;
  const m = p.heightCm && (p.heightCm / 100) ** 2;
  return Boolean(m && ((kg !== null && kg / m < 21) || (goal?.targetKg && goal.targetKg / m < 20)));
}

/** What the card shows and what the agents are told come from here, out of the agents' own view, so the two never disagree. */
function judge(j: Journal) {
  const s = j.snapshot(120), target = s.goal?.targetKg;
  if (!target) return null;
  const all = [...s.health.values()].flatMap((d) => (d.weight ? [{ date: d.date, kg: d.weight.kg }] : [])), h = heading(all, target, s.today);
  const now = [h?.fit?.kgAtTo, h?.weighs.at(-1)?.kg ?? latest(all, s.today)?.kg].filter((x): x is number => x != null);
  return { s, h, off: weightIsOff(j, s.today, now.length ? Math.min(...now) : null) };
}

/** The card on Today. Null without a target, without weigh-ins, or when weight is not our subject. */
export function course(j: Journal): Course | null {
  const x = judge(j);
  if (!x?.h || x.off) return null;
  const { s, h } = x, lang: Lang = j.lang(), known = ageOf(s.profile, s.today) !== null && Boolean(s.profile.heightCm), state = known || h.state === "fast" ? h.state : "needs";
  const round = (v: number) => Math.round(v * 100) / 100, n = h.weighs.length, f = state === "needs" ? null : h.fit;
  const to = addDays(s.today, AHEAD), weeks = f ? daysBetween(f.from, to) / 7 : 0;
  return {
    state, title: say(lang, `co.${state}`), text: state === "learning" ? (n < MIN_WEIGHS ? say(lang, "co.learning.count", n, MIN_WEIGHS) : say(lang, "co.learning.days")) : say(lang, `co.${state}.text`),
    points: state === "needs" ? [] : h.weighs,
    line: f && { from: f.from, to: f.to, fromKg: round(f.kgAtFrom), toKg: round(f.kgAtTo) },
    // Opens where the line began four weeks ago: a pace inside it is the pace that counts as on course.
    corridor: f && { from: f.from, to, startKg: round(f.kgAtFrom), lowKg: round(f.kgAtFrom * (1 + PACE.fast * weeks)), highKg: round(f.kgAtFrom * (1 + PACE.slow * weeks)) },
  };
}

/** The same for the agents, in one line. */
export function courseFact(j: Journal): string | null {
  const x = judge(j);
  if (!x) return null;
  if (x.off) return "Off limits: something they told you, their age or their size makes weight a doctor's matter. Do not bring up weight, losing weight or eating less, and plan nothing for it.";
  const c = course(j);
  if (!c) return null;
  const then: Partial<Record<Course["state"], string>> = { slow: "If they bring it up, ask what gets in the way and look for something easier. Never a stricter plan.", fast: "They need to eat more, not less. If it is not on purpose, they should see a doctor.", needs: "Age or height is missing. Ask for it only when the talk is about weight." };
  const n = x.h!.weighs.length, kg = (v: number) => Math.round(v * 10) / 10;
  // Without the numbers behind it an agent asked "how do you know?" would deny having any.
  const why = `Read from ${n} weigh-in${n === 1 ? "" : "s"} in the last ${WINDOW} days${c.line ? `, the line through them goes from ${kg(c.line.fromKg)} kg on ${c.line.from} to ${kg(c.line.toKg)} kg on ${c.line.to}` : ""}. A good pace is about a quarter to 0.85% of body weight a week.`;
  return [`The card on Today says: ${c.title}. ${c.text}`, why, then[c.state]].filter(Boolean).join(" ");
}
