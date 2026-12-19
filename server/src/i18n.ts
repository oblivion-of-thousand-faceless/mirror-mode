// The fixed words the server itself puts on screen, in English and Ukrainian. Everything else is written by the agents in the
// user's language. Ukrainian is stored as \u escapes because this repository keeps its files free of Cyrillic; the English
// line above each entry says the same.

export type Lang = "en" | "uk";
/** Device languages look like "uk-UA". Anything we have no words for gets English. */
export const langOf = (language: string | null | undefined): Lang => (/^uk([-_]|$)/i.test(language ?? "") ? "uk" : "en");

const EN = {
  "greeting": "Hi, I'm Mirror. You just talk to me, and I keep track of your food, training, sleep and work and plan your days around you. So, what would you most like to change right now?",
  "reading": "Reading your message",
  "listening": "Listening",
  "done": "Done.",
  "failed": "That did not go through on my side. Please send it again.",
  "failedSaved": "I saved what you see below, but could not finish my answer. Send it again and I will pick up from there.",
  "notHeard": "I could not listen to that recording. Send it again, or type it for me.",
  "silence": "I could not hear anything in that recording. Could you say it again?",
  "fileMissing": "One of the files did not arrive. Please send the message again.",
  "limit": "That is all for today. Mirror is back tomorrow.",
  "kcal": "{0} kcal",
  "protein": "{0} g protein",
  "estimate": "About {0} (estimate)",
  "about": "About {0}",
  "min": "{0} min",
  "hours": "{0} h",
  "hoursMin": "{0} h {1} min",
  "kg": "{0} kg",
  "sleepOf": "{0} of sleep",
  "sleep": "Sleep",
  "range": "{0} to {1}",
  "bed": "bed {0}",
  "up": "up {0}",
  "energyOf": "energy {0} of 5",
  "EnergyOf": "Energy {0} of 5",
  "moodOf": "mood {0} of 5",
  "mood": "Mood",
  "habit": "Habit",
  "habitDone": "Done",
  "habitNot": "Not today",
  "finished": "finished",
  "newHabit": "New habit: {0}",
  "perWeek": "{0} times a week",
  "steps": "{0} steps",
  "changed": "Changed: {0}",
  "removed": "Removed: {0}",
  "itemDone": "{0}: done",
  "itemSkipped": "{0}: not today",
  "itemOpen": "{0}: open again",
  "itemNow": "{0} is now {1}",
  "itemAdjusted": "{0} adjusted",
  "itemRemoved": "{0} removed",
  "noLonger": "No longer: {0}",
  "until": "Until {0}: {1}",
  "added": "Added {0}",
  "planToday": "Plan changed",
  "planTomorrow": "Tomorrow's plan changed",
  "planOther": "Plan for {0} changed",
  "noted": "Noted about you",
  "remember": "Will remember",
  "goalSet": "Goal set",
  "look": "Look: {0}",
  "p.aim": "Wants",
  "p.trainingLikes": "Likes",
  "p.trainingDislikes": "Dislikes",
  "p.trainingLevel": "Training so far",
  "p.foodStyle": "Eating",
  "p.foodLikes": "Likes to eat",
  "p.foodDislikes": "Avoids",
  "p.limits": "Careful with",
  "p.usualDay": "Day",
  "p.mainFocus": "Main focus",
  "p.wakeTime": "Up at",
  "p.bedTime": "Bed at",
  "p.sleepNeedMinutes": "Sleep need (min)",
  "p.kcalTarget": "kcal target",
  "p.proteinTarget": "Protein target (g)",
  "p.heightCm": "Height (cm)",
  "p.birthYear": "Born",
  "p.name": "Name",
  "p.sex": "Sex",
  "p.other": "Also",
};
export type Word = keyof typeof EN;
const UK: Record<Word, string> = {
  // Hi, I'm Mirror. You just talk to me, and I keep track of your food, training, sleep and work and plan your days around you. So, what would you most like to change right now?
  "greeting": "\u041f\u0440\u0438\u0432\u0456\u0442, \u044f Mirror. \u0422\u0438 \u043f\u0440\u043e\u0441\u0442\u043e \u0433\u043e\u0432\u043e\u0440\u0438\u0448 \u0437\u0456 \u043c\u043d\u043e\u044e, \u0430 \u044f \u0441\u0442\u0435\u0436\u0443 \u0437\u0430 \u0457\u0436\u0435\u044e, \u0442\u0440\u0435\u043d\u0443\u0432\u0430\u043d\u043d\u044f\u043c\u0438, \u0441\u043d\u043e\u043c \u0456 \u0440\u043e\u0431\u043e\u0442\u043e\u044e \u0442\u0430 \u043f\u043b\u0430\u043d\u0443\u044e \u0434\u043d\u0456 \u043f\u0456\u0434 \u0442\u0435\u0431\u0435. \u041e\u0442\u0436\u0435, \u0449\u043e \u0442\u043e\u0431\u0456 \u0437\u0430\u0440\u0430\u0437 \u043d\u0430\u0439\u0431\u0456\u043b\u044c\u0448\u0435 \u0445\u043e\u0447\u0435\u0442\u044c\u0441\u044f \u0437\u043c\u0456\u043d\u0438\u0442\u0438?",
  // Reading your message
  "reading": "\u0427\u0438\u0442\u0430\u044e \u043f\u043e\u0432\u0456\u0434\u043e\u043c\u043b\u0435\u043d\u043d\u044f",
  // Listening
  "listening": "\u0421\u043b\u0443\u0445\u0430\u044e",
  // Done.
  "done": "\u0413\u043e\u0442\u043e\u0432\u043e.",
  // That did not go through on my side. Please send it again.
  "failed": "\u0429\u043e\u0441\u044c \u043d\u0435 \u0441\u043f\u0440\u0430\u0446\u044e\u0432\u0430\u043b\u043e \u043d\u0430 \u043c\u043e\u0454\u043c\u0443 \u0431\u043e\u0446\u0456. \u041d\u0430\u0434\u0456\u0448\u043b\u0438 \u0449\u0435 \u0440\u0430\u0437, \u0431\u0443\u0434\u044c \u043b\u0430\u0441\u043a\u0430.",
  // I saved what you see below, but could not finish my answer. Send it again and I will pick up from there.
  "failedSaved": "\u0422\u0435, \u0449\u043e \u043d\u0438\u0436\u0447\u0435, \u0437\u0431\u0435\u0440\u0435\u0436\u0435\u043d\u043e, \u0430\u043b\u0435 \u0437\u0430\u043a\u0456\u043d\u0447\u0438\u0442\u0438 \u0432\u0456\u0434\u043f\u043e\u0432\u0456\u0434\u044c \u043d\u0435 \u0432\u0438\u0439\u0448\u043b\u043e. \u041d\u0430\u0434\u0456\u0448\u043b\u0438 \u0449\u0435 \u0440\u0430\u0437, \u0456 \u044f \u043f\u0440\u043e\u0434\u043e\u0432\u0436\u0443 \u0437 \u0446\u044c\u043e\u0433\u043e \u043c\u0456\u0441\u0446\u044f.",
  // I could not listen to that recording. Send it again, or type it for me.
  "notHeard": "\u041d\u0435 \u0432\u0434\u0430\u043b\u043e\u0441\u044f \u043f\u0440\u043e\u0441\u043b\u0443\u0445\u0430\u0442\u0438 \u0437\u0430\u043f\u0438\u0441. \u041d\u0430\u0434\u0456\u0448\u043b\u0438 \u0449\u0435 \u0440\u0430\u0437 \u0430\u0431\u043e \u043d\u0430\u043f\u0438\u0448\u0438 \u0442\u0435\u043a\u0441\u0442\u043e\u043c.",
  // I could not hear anything in that recording. Could you say it again?
  "silence": "\u0423 \u0437\u0430\u043f\u0438\u0441\u0456 \u043d\u0456\u0447\u043e\u0433\u043e \u043d\u0435 \u0447\u0443\u0442\u0438. \u0421\u043a\u0430\u0436\u0435\u0448 \u0449\u0435 \u0440\u0430\u0437?",
  // One of the files did not arrive. Please send the message again.
  "fileMissing": "\u041e\u0434\u0438\u043d \u0456\u0437 \u0444\u0430\u0439\u043b\u0456\u0432 \u043d\u0435 \u0434\u0456\u0439\u0448\u043e\u0432. \u041d\u0430\u0434\u0456\u0448\u043b\u0438 \u043f\u043e\u0432\u0456\u0434\u043e\u043c\u043b\u0435\u043d\u043d\u044f \u0449\u0435 \u0440\u0430\u0437, \u0431\u0443\u0434\u044c \u043b\u0430\u0441\u043a\u0430.",
  // That is all for today. Mirror is back tomorrow.
  "limit": "\u041d\u0430 \u0441\u044c\u043e\u0433\u043e\u0434\u043d\u0456 \u0432\u0441\u0435. Mirror \u043f\u043e\u0432\u0435\u0440\u043d\u0435\u0442\u044c\u0441\u044f \u0437\u0430\u0432\u0442\u0440\u0430.",
  // {0} kcal
  "kcal": "{0} \u043a\u043a\u0430\u043b",
  // {0} g protein
  "protein": "{0} \u0433 \u0431\u0456\u043b\u043a\u0430",
  // About {0} (estimate)
  "estimate": "\u041f\u0440\u0438\u0431\u043b\u0438\u0437\u043d\u043e {0} (\u043e\u0446\u0456\u043d\u043a\u0430)",
  // About {0}
  "about": "\u041f\u0440\u0438\u0431\u043b\u0438\u0437\u043d\u043e {0}",
  // {0} min
  "min": "{0} \u0445\u0432",
  // {0} h
  "hours": "{0} \u0433\u043e\u0434",
  // {0} h {1} min
  "hoursMin": "{0} \u0433\u043e\u0434 {1} \u0445\u0432",
  // {0} kg
  "kg": "{0} \u043a\u0433",
  // {0} of sleep
  "sleepOf": "{0} \u0441\u043d\u0443",
  // Sleep
  "sleep": "\u0421\u043e\u043d",
  // {0} to {1}
  "range": "{0} - {1}",
  // bed {0}
  "bed": "\u0432\u0456\u0434\u0431\u0456\u0439 {0}",
  // up {0}
  "up": "\u043f\u0456\u0434\u0439\u043e\u043c {0}",
  // energy {0} of 5
  "energyOf": "\u0435\u043d\u0435\u0440\u0433\u0456\u044f {0} \u0437 5",
  // Energy {0} of 5
  "EnergyOf": "\u0415\u043d\u0435\u0440\u0433\u0456\u044f {0} \u0437 5",
  // mood {0} of 5
  "moodOf": "\u043d\u0430\u0441\u0442\u0440\u0456\u0439 {0} \u0437 5",
  // Mood
  "mood": "\u041d\u0430\u0441\u0442\u0440\u0456\u0439",
  // Habit
  "habit": "\u0417\u0432\u0438\u0447\u043a\u0430",
  // Done
  "habitDone": "\u0417\u0440\u043e\u0431\u043b\u0435\u043d\u043e",
  // Not today
  "habitNot": "\u041d\u0435 \u0441\u044c\u043e\u0433\u043e\u0434\u043d\u0456",
  // finished
  "finished": "\u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043d\u043e",
  // New habit: {0}
  "newHabit": "\u041d\u043e\u0432\u0430 \u0437\u0432\u0438\u0447\u043a\u0430: {0}",
  // {0} times a week
  "perWeek": "{0} \u0440\u0430\u0437\u0456\u0432 \u043d\u0430 \u0442\u0438\u0436\u0434\u0435\u043d\u044c",
  // {0} steps
  "steps": "{0} \u043a\u0440\u043e\u043a\u0456\u0432",
  // Changed: {0}
  "changed": "\u0417\u043c\u0456\u043d\u0435\u043d\u043e: {0}",
  // Removed: {0}
  "removed": "\u041f\u0440\u0438\u0431\u0440\u0430\u043d\u043e: {0}",
  // {0}: done
  "itemDone": "{0}: \u0437\u0440\u043e\u0431\u043b\u0435\u043d\u043e",
  // {0}: not today
  "itemSkipped": "{0}: \u043d\u0435 \u0441\u044c\u043e\u0433\u043e\u0434\u043d\u0456",
  // {0}: open again
  "itemOpen": "{0}: \u0437\u043d\u043e\u0432\u0443 \u0432 \u043f\u043b\u0430\u043d\u0456",
  // {0} is now {1}
  "itemNow": "{0} \u0442\u0435\u043f\u0435\u0440 {1}",
  // {0} adjusted
  "itemAdjusted": "{0}: \u0443\u0442\u043e\u0447\u043d\u0435\u043d\u043e",
  // {0} removed
  "itemRemoved": "{0}: \u043f\u0440\u0438\u0431\u0440\u0430\u043d\u043e",
  // No longer: {0}
  "noLonger": "\u0411\u0456\u043b\u044c\u0448\u0435 \u043d\u0435 \u0434\u0456\u0454: {0}",
  // Until {0}: {1}
  "until": "\u0414\u043e {0}: {1}",
  // Added {0}
  "added": "\u0414\u043e\u0434\u0430\u043d\u043e: {0}",
  // Plan changed
  "planToday": "\u041f\u043b\u0430\u043d \u0437\u043c\u0456\u043d\u0435\u043d\u043e",
  // Tomorrow's plan changed
  "planTomorrow": "\u041f\u043b\u0430\u043d \u043d\u0430 \u0437\u0430\u0432\u0442\u0440\u0430 \u0437\u043c\u0456\u043d\u0435\u043d\u043e",
  // Plan for {0} changed
  "planOther": "\u041f\u043b\u0430\u043d \u043d\u0430 {0} \u0437\u043c\u0456\u043d\u0435\u043d\u043e",
  // Noted about you
  "noted": "\u041d\u043e\u0442\u0430\u0442\u043a\u0430 \u043f\u0440\u043e \u0442\u0435\u0431\u0435",
  // Will remember
  "remember": "\u041f\u0430\u043c'\u044f\u0442\u0430\u0442\u0438\u043c\u0443",
  // Goal set
  "goalSet": "\u0426\u0456\u043b\u044c \u0437\u0431\u0435\u0440\u0435\u0436\u0435\u043d\u043e",
  // Look: {0}
  "look": "\u0412\u0438\u0433\u043b\u044f\u0434: {0}",
  // Wants
  "p.aim": "\u0425\u043e\u0447\u0435",
  // Likes
  "p.trainingLikes": "\u041f\u043e\u0434\u043e\u0431\u0430\u0454\u0442\u044c\u0441\u044f",
  // Dislikes
  "p.trainingDislikes": "\u041d\u0435 \u043f\u043e\u0434\u043e\u0431\u0430\u0454\u0442\u044c\u0441\u044f",
  // Training so far
  "p.trainingLevel": "\u0414\u043e\u0441\u0432\u0456\u0434 \u0442\u0440\u0435\u043d\u0443\u0432\u0430\u043d\u044c",
  // Eating
  "p.foodStyle": "\u0425\u0430\u0440\u0447\u0443\u0432\u0430\u043d\u043d\u044f",
  // Likes to eat
  "p.foodLikes": "\u041b\u044e\u0431\u0438\u0442\u044c \u0457\u0441\u0442\u0438",
  // Avoids
  "p.foodDislikes": "\u0423\u043d\u0438\u043a\u0430\u0454",
  // Careful with
  "p.limits": "\u041e\u0431\u0435\u0440\u0435\u0436\u043d\u043e \u0437",
  // Day
  "p.usualDay": "\u0414\u0435\u043d\u044c",
  // Main focus
  "p.mainFocus": "\u0413\u043e\u043b\u043e\u0432\u043d\u0435 \u0437\u0430\u0440\u0430\u0437",
  // Up at
  "p.wakeTime": "\u041f\u0456\u0434\u0439\u043e\u043c \u043e",
  // Bed at
  "p.bedTime": "\u0421\u043e\u043d \u043e",
  // Sleep need (min)
  "p.sleepNeedMinutes": "\u041f\u043e\u0442\u0440\u0456\u0431\u043d\u043e \u0441\u043d\u0443 (\u0445\u0432)",
  // kcal target
  "p.kcalTarget": "\u0426\u0456\u043b\u044c \u043a\u043a\u0430\u043b",
  // Protein target (g)
  "p.proteinTarget": "\u0426\u0456\u043b\u044c \u0431\u0456\u043b\u043a\u0430 (\u0433)",
  // Height (cm)
  "p.heightCm": "\u0417\u0440\u0456\u0441\u0442 (\u0441\u043c)",
  // Born
  "p.birthYear": "\u0420\u0456\u043a \u043d\u0430\u0440\u043e\u0434\u0436\u0435\u043d\u043d\u044f",
  // Name
  "p.name": "\u0406\u043c'\u044f",
  // Sex
  "p.sex": "\u0421\u0442\u0430\u0442\u044c",
  // Also
  "p.other": "\u0422\u0430\u043a\u043e\u0436",
};
const WORDS = { en: EN, uk: UK };

export const say = (lang: Lang, key: Word, ...args: (string | number)[]) => WORDS[lang][key].replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ""));
/** Two spellings of the same greeting, to recognise it when the language becomes known later. */
export const isGreeting = (text: string) => text === EN.greeting || text === UK.greeting;

const QUALITY = { en: ["very poor", "poor", "okay", "good", "great"],
  // the same five, worst to best
  uk: ["\u0434\u0443\u0436\u0435 \u043f\u043e\u0433\u0430\u043d\u043e", "\u043f\u043e\u0433\u0430\u043d\u043e", "\u043d\u043e\u0440\u043c\u0430\u043b\u044c\u043d\u043e", "\u0434\u043e\u0431\u0440\u0435", "\u0447\u0443\u0434\u043e\u0432\u043e"] };
export const quality = (lang: Lang, n: number) => QUALITY[lang][n - 1] ?? null;

/** Ukrainian counts 1, 2 to 4 and 5 or more differently. */
export function setsWord(lang: Lang, n: number) {
  if (lang === "en") return `${n} ${n === 1 ? "set" : "sets"}`;
  const d = n % 10, h = n % 100;
  // set, sets (2 to 4), sets (5 and more)
  const word = d === 1 && h !== 11 ? "\u043f\u0456\u0434\u0445\u0456\u0434" : d >= 2 && d <= 4 && (h < 12 || h > 14) ? "\u043f\u0456\u0434\u0445\u043e\u0434\u0438" : "\u043f\u0456\u0434\u0445\u043e\u0434\u0456\u0432";
  return `${n} ${word}`;
}

// Words that point at a kind of entry without naming it ("delete my breakfast").
const KIND_WORDS: Record<string, string> = {
  meal: "food meal ate eaten drank breakfast lunch dinner supper snack kcal calories protein" + " " + "\u0457\u0436\u0430 \u0457\u0436\u0443 \u0457\u0436\u0456 \u0457\u0432 \u0457\u043b\u0430 \u0437\u02bc\u0457\u0432 \u0437'\u0457\u0432 \u0437'\u0457\u043b\u0430 \u043f\u043e\u0457\u0432 \u043f\u0438\u0432 \u043f\u0438\u043b\u0430 \u0441\u043d\u0456\u0434\u0430\u043d\u043e\u043a \u043e\u0431\u0456\u0434 \u0432\u0435\u0447\u0435\u0440\u044f \u0432\u0435\u0447\u0435\u0440\u044e \u043f\u0435\u0440\u0435\u043a\u0443\u0441 \u043a\u0430\u043b\u043e\u0440\u0456\u0457 \u043a\u043a\u0430\u043b \u0431\u0456\u043b\u043e\u043a",
  workout: "workout training session exercise trained gym run ran walk walked sets reps" + " " + "\u0442\u0440\u0435\u043d\u0443\u0432\u0430\u043d\u043d\u044f \u0442\u0440\u0435\u043d\u0443\u0432\u0430\u0432\u0441\u044f \u0442\u0440\u0435\u043d\u0443\u0432\u0430\u043b\u0430\u0441\u044c \u0437\u0430\u043d\u044f\u0442\u0442\u044f \u0432\u043f\u0440\u0430\u0432\u0430 \u0437\u0430\u043b \u0431\u0456\u0433 \u043f\u0440\u043e\u0431\u0456\u0436\u043a\u0430 \u043f\u0440\u043e\u0433\u0443\u043b\u044f\u043d\u043a\u0430 \u043f\u0456\u0434\u0445\u043e\u0434\u0438 \u043f\u043e\u0432\u0442\u043e\u0440\u0438",
  weight: "weight weigh weighed weighin scale kg kilos" + " " + "\u0432\u0430\u0433\u0430 \u0432\u0430\u0433\u0443 \u0432\u0430\u0436\u0443 \u0437\u0432\u0430\u0436\u0438\u0432\u0441\u044f \u0437\u0432\u0430\u0436\u0438\u043b\u0430\u0441\u044c \u043a\u0433 \u043a\u0456\u043b\u043e\u0433\u0440\u0430\u043c",
  sleep: "sleep slept night bed bedtime woke wake nap" + " " + "\u0441\u043e\u043d \u0441\u043d\u0443 \u0441\u043f\u0430\u0432 \u0441\u043f\u0430\u043b\u0430 \u043d\u0456\u0447 \u043b\u0456\u0433 \u043b\u044f\u0433\u043b\u0430 \u043f\u0440\u043e\u043a\u0438\u043d\u0443\u0432\u0441\u044f \u043f\u0440\u043e\u043a\u0438\u043d\u0443\u043b\u0430\u0441\u044c",
  mood: "mood feel felt feeling energy stress tired" + " " + "\u043d\u0430\u0441\u0442\u0440\u0456\u0439 \u043f\u043e\u0447\u0443\u0432\u0430\u044e\u0441\u044c \u043f\u043e\u0447\u0443\u0442\u0442\u044f \u0435\u043d\u0435\u0440\u0433\u0456\u044f \u0441\u0442\u0440\u0435\u0441 \u0432\u0442\u043e\u043c\u0430 \u0432\u0442\u043e\u043c\u043b\u0435\u043d\u0438\u0439",
  habit: "habit" + " " + "\u0437\u0432\u0438\u0447\u043a\u0430 \u0437\u0432\u0438\u0447\u043a\u0443",
  focus: "work worked focus study studied task session" + " " + "\u0440\u043e\u0431\u043e\u0442\u0430 \u0440\u043e\u0431\u043e\u0442\u0443 \u043f\u0440\u0430\u0446\u044e\u0432\u0430\u0432 \u043f\u0440\u0430\u0446\u044e\u0432\u0430\u043b\u0430 \u0444\u043e\u043a\u0443\u0441 \u043d\u0430\u0432\u0447\u0430\u043d\u043d\u044f \u0437\u0430\u0432\u0434\u0430\u043d\u043d\u044f",
  note: "note wrote diary" + " " + "\u043d\u043e\u0442\u0430\u0442\u043a\u0430 \u043d\u043e\u0442\u0430\u0442\u043a\u0443 \u0437\u0430\u043f\u0438\u0441 \u0449\u043e\u0434\u0435\u043d\u043d\u0438\u043a",
};
export const kindWords = (kind: string) => new Set((KIND_WORDS[kind] ?? "").split(" "));
/** Words too common to point at anything: and, the, with, for, was, that, not, from; the same in Ukrainian. */
export const COMMON = new Set("and the with for was were that this not from have had has are you about then also just \u0430\u043b\u0435 \u0430\u0431\u043e \u0432\u0456\u043d \u0432\u043e\u043d\u0430 \u0432\u043e\u043d\u043e \u0434\u043b\u044f \u0431\u0443\u0432 \u0431\u0443\u043b\u0430 \u0431\u0443\u043b\u043e \u0431\u0443\u043b\u043e \u0446\u0435 \u0442\u043e\u0439 \u0442\u0430\u043a \u0442\u0430\u043c \u0442\u0443\u0442 \u043c\u0435\u043d\u0435 \u043c\u0435\u043d\u0456 \u043c\u0456\u0439 \u043c\u043e\u044f".split(" "));
