// Small fixes to the words agents and the server put on screen. Models are asked for all of this; code makes sure of it.
import { say, textLang, ukWeekday, type Lang } from "../i18n.ts";
import { dayKey, daysBetween } from "./time.ts";

/** "21 December", with the year only when it is not this one. */
export function dateWords(date: string, lang: Lang, thisYear = String(new Date().getUTCFullYear())) {
  const words = new Intl.DateTimeFormat(lang === "uk" ? "uk" : "en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
  return date.startsWith(thisYear) ? words : `${words} ${date.slice(0, 4)}`;
}
const weekday = (date: string, lang: Lang, use: "until" | "for") => {
  const d = new Date(`${date}T12:00:00Z`);
  return lang === "uk" ? ukWeekday(d.getUTCDay(), use) : d.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
};
/** "until Monday": how long something holds, the last day included. */
export function untilWords(until: string, today: string, lang: Lang) {
  const n = daysBetween(today, until);
  if (n <= 0) return say(lang, "untilToday");
  return n === 1 ? say(lang, "untilTomorrow") : say(lang, "untilDay", n <= 6 ? weekday(until, lang, "until") : dateWords(until, lang, today.slice(0, 4)));
}
/** "yesterday", "Monday" or "21 December". */
export function dayWords(date: string, today: string, lang: Lang) {
  const n = daysBetween(today, date);
  if (n === 0 || n === 1 || n === -1) return say(lang, n === 0 ? "today" : n === 1 ? "tomorrow" : "yesterday");
  return Math.abs(n) <= 6 ? weekday(date, lang, "for") : dateWords(date, lang, today.slice(0, 4));
}
/** The same for something that happened on that day: Ukrainian needs "on" before a weekday. */
export function happenedWords(date: string, today: string, lang: Lang) {
  const n = daysBetween(date, today), words = dayWords(date, today, lang);
  return lang === "uk" && n >= 2 && n <= 6 ? `\u0443 ${words}` : words;
}

/** No long dashes and no raw dates in anything a person reads. */
export const tidy = (s: string) => s.replace(/\s*[\u2014\u2013]\s*(?=\D)/g, ", ").replace(/[\u2014\u2013]/g, "-")
  .replace(/\b\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b/g, (d) => dateWords(d, textLang(s))).trim();
/** Cut at a word, never in the middle of one. */
export const shorten = (s: string, n: number) => {
  const t = tidy(s);
  return t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, "").replace(/[\s,;:.]+$/, "")}…` : t;
};
export const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** For the middle of a sentence. Names written in capitals stay. */
export const lowerFirst = (s: string) => (/^\p{Lu}\p{Lu}|^I\b/u.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** A plan item is a thing, not an order: "Do a gym session" is "Gym session". */
export const itemTitle = (s: string) => upperFirst(tidy(s).replace(/^(?:do|take|have|eat|go for|go on|get in)\s+(?:an?|some)\s+(?=\S)/i, "").replace(/^do\s+(?:(?:the|your)\s+)?(?!not\b|nothing\b)(?=\S)/i, ""));

const CLOCK = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])(?!\s*(?:h\b|hours?|min|\/|km|\u0433\u043e\u0434|\u0445\u0432))/g; // not a length such as "1:30 h", in either language
const DEADLINE = /\b(by|before|until|till|latest)\b|(^|\s)\u0434\u043e\s/i; // the last one is Ukrainian for "until" and "by"

/**
 * An item has one time. When `when` and a clock time inside the target disagree, `trust` says which one is meant: the target in a
 * fresh item, the new time when the user just moved it. Doing something before a deadline is no contradiction, except for sleep,
 * where the time in the target is the bedtime itself.
 */
export function settleTimes<T extends { area: string; target?: string | null; when?: string | null }>(i: T, trust: "target" | "when"): T {
  const times = [...(i.target ?? "").matchAll(CLOCK)].map((m) => `${m[1]!.padStart(2, "0")}:${m[2]}`), first = times[0];
  if (!first || !i.when || i.when === first) return i;
  const beforeDeadline = times.length === 1 && i.area !== "sleep" && DEADLINE.test(i.target!) && dayKey(i.when) < dayKey(first);
  if (beforeDeadline) return i;
  if (trust === "when") return { ...i, target: times.length === 1 && !(i.area !== "sleep" && DEADLINE.test(i.target!)) ? i.target!.replace(CLOCK, i.when) : null };
  return { ...i, when: i.area !== "sleep" && times.length === 1 && DEADLINE.test(i.target!) ? null : first };
}
