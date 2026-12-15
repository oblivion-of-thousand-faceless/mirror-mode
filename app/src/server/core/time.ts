// Local date/time helpers in the user's timezone.

export function localParts(tz: string, d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    weekday: "short",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const hour = p.hour === "24" ? "00" : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${hour}:${p.minute}`, weekday: p.weekday };
}

// The app's "day" ends at 04:00, so a dump after midnight still belongs to the evening before.
export function journalDate(tz: string, d = new Date()) {
  const shifted = new Date(d.getTime() - 4 * 60 * 60 * 1000);
  return localParts(tz, shifted).date;
}
