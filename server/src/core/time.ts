// Local date and time helpers in the user's time zone. The server itself always runs in UTC.
import { say, type Lang } from "../i18n.ts";

export function localParts(tz: string, d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, weekday: "long",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value])) as Record<string, string>;
  const hour = p.hour === "24" ? "00" : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${hour}:${p.minute}`, second: p.second ?? "00", weekday: p.weekday ?? "" };
}

/** The app's day ends at 04:00, so something said after midnight still belongs to the evening before. */
export const DAY_CUT = "04:00";
export function journalDate(tz: string, d = new Date()) {
  const l = localParts(tz, d);
  return l.time < DAY_CUT ? addDays(l.date, -1) : l.date;
}

export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);
export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

/** The instant of a local wall-clock time. Two passes settle the offset around daylight saving changes. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const wall = Date.parse(`${date}T${time}:00Z`);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const l = localParts(tz, new Date(guess));
    const offset = Date.parse(`${l.date}T${l.time}:${l.second}Z`) - guess;
    guess = wall - offset;
  }
  return new Date(guess);
}

/** The instant of a time that belongs to a journal day: 00:30 on Friday's journal day is Saturday 00:30 on the calendar. */
export const journalInstant = (date: string, time: string, tz: string) => zonedToUtc(time < DAY_CUT ? addDays(date, 1) : date, time, tz);

/** Sort key that keeps times after midnight at the end of their journal day. */
export const dayKey = (time: string | null) => (time === null ? "2" : (time < DAY_CUT ? "1" : "0") + time);

export function isTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && addDays(s, 0) === s;
export const isTime = (s: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const fmtMinutes = (min: number, lang: Lang = "en") => {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h === 0 ? say(lang, "min", m) : m === 0 ? say(lang, "hours", h) : say(lang, "hoursMin", h, m);
};
