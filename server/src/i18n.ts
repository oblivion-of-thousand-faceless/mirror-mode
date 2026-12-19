// The fixed words the server itself puts on screen, in English and Ukrainian. Everything else is written by the agents in the
// user's language. Ukrainian is stored as \u escapes because this repository keeps its files free of Cyrillic; the English
// line above each entry says the same.

export type Lang = "en" | "uk";
/** Device languages look like "uk-UA". Anything we have no words for gets English. */
export const langOf = (language: string | null | undefined): Lang => (/^uk([-_]|$)/i.test(language ?? "") ? "uk" : "en");

const EN = {
  "greeting": "Hi, I'm Mirror. Just tell me what you eat, how you train and sleep, and what you need to get done. I keep track of it and shape your days around you. What would you most like to change right now?",
  "reading": "Reading your message",
  "listening": "Listening",
  "done": "Done.",
  "failed": "Something slipped on my side. Could you send that again?",
  "failedSaved": "What you see above is saved, but my answer got cut off. Send it again and I'll pick up from there.",
  "notHeard": "I couldn't make out that recording. Send it again, or type it.",
  "silence": "I didn't catch any words there. Say it once more?",
  "fileMissing": "One of the files got lost on the way. Please send the message again.",
  "limit": "We've reached today's limit. Let's go on tomorrow.",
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
  "steps": "{0} steps",
  "changed": "Changed: {0}",
  "removed": "Removed: {0}",
  "itemDone": "{0}: done",
  "itemSkipped": "{0}: not today",
  "itemOpen": "{0}: back on",
  "itemNow": "{0} instead of {1}",
  "itemRemoved": "{0}: off the plan",
  "noLonger": "No longer needed: {0}",
  "added": "New: {0}",
  "planToday": "Plan changed",
  "planTomorrow": "Tomorrow's plan changed",
  "planOther": "Plan for {0} changed",
  "remember": "I'll remember",
  "goalSet": "Your goal",
  "look": "Look: {0}",
  "itemTime": "{0} at {1}",
  "itemTarget": "{0}: {1}",
  "noted.training": "How you train",
  "noted.food": "How you eat",
  "noted.sleep": "Your sleep",
  "noted.focus": "What matters to you",
  "noted.body": "About you",
  "f.likes": "likes {0}",
  "f.dislikes": "not a fan of {0}",
  "f.avoids": "avoids {0}",
  "f.main": "main thing now: {0}",
  "f.wake": "up at {0}",
  "f.bed": "in bed at {0}",
  "f.need": "needs {0}",
  "f.kcal": "{0} kcal a day",
  "f.protein": "{0} g protein a day",
  "f.cm": "{0} cm",
  "f.bornOn": "born {0}",
  "f.bornIn": "born in {0}",
  "f.female": "woman",
  "f.male": "man",
  "untilToday": "just for today",
  "untilTomorrow": "until tomorrow",
  "untilDay": "until {0}",
  "today": "today",
  "tomorrow": "tomorrow",
  "yesterday": "yesterday",
  "itemMoves": "{0}: new exercises",
  "w.warmup": "{0} min of easy movement, then one light set of the first exercise",
  "w.hold": "Stop before your form slips",
  "w.perHand": "{0} kg per hand",
  "w.sec": "{0} s",
  "w.reps": "{0} reps",
  "f.gear": "trains with: {0}",
  "f.ok": "fine to load: {0}",
  "r.knee": "knee",
  "r.lower_back": "lower back",
  "r.shoulder": "shoulder",
  "r.elbow": "elbow",
  "r.wrist": "wrist",
  "r.hip": "hip",
  "r.ankle": "ankle",
  "r.neck": "neck",
  "g.full_gym": "a full gym",
  "g.dumbbells": "dumbbells",
  "g.barbell": "barbell",
  "g.rack": "rack",
  "g.bench": "bench",
  "g.machines": "machines",
  "g.cable": "cables",
  "g.pull_up_bar": "pull-up bar",
  "g.none": "bodyweight only",
  "k.best": "Works best {0}",
  "k.works": "Works well {0}",
  "k.time": "Mostly {0}",
  "k.stuckPart": "Not working out {0} yet",
  "k.stuck": "Not working out yet",
  "k.mostly": "Mostly works out",
  "k.often": "Often needs a change",
  "k.stuckPartNote": "It didn't happen {0} the last 3 times, so I look for another time or something smaller.",
  "k.stuckNote": "It didn't happen the last 3 times, so I look for something smaller or different.",
  "k.timeNote": "You trained {0} on {1} of {2} days.",
  "k.planned": "Planned",
  "in.morning": "in the morning",
  "in.afternoon": "in the afternoon",
  "in.evening": "in the evening",
  "P.morning": "Morning",
  "P.afternoon": "Afternoon",
  "P.evening": "Evening",
  "a.training": "Training",
  "a.food": "Food",
  "a.sleep": "Sleep",
  "a.focus": "Focus",
  "a.habits": "Habits",
  "a.mind": "Mind",
  "a.body": "Body",
  "k.sharingOff": "Not used while health sharing is off",
  "k.old": "An older one, not used at the moment",
  "k.noLonger": "No longer used: {0}",
  "k.fresh": "{0}: counting from scratch",
  "k.all": "All together",
  "k.stuckAnytime": "Not working out without a set time",
  "k.stuckAnytimeNote": "Without a set time it didn't happen the last 3 times, so I look for a time or something smaller.",
  "co.needs": "How is the pace?",
  "co.needs.text": "Tell me your age and height, and I can say whether the pace is good for you.",
  "co.learning": "Getting to know your weight",
  "co.learning.count": "{0} of {1} weigh-ins so far. Nothing else to count.",
  "co.learning.days": "A few more days, then I can say where it is heading.",
  "co.stale": "No weigh-in lately",
  "co.stale.text": "Step on the scale when it suits you, then I can say more.",
  "co.unsure": "Too early to say",
  "co.unsure.text": "Weight goes up and down by itself. A week or two more will show.",
  "co.on": "On course",
  "co.on.text": "Your weight is going where you want it. Nothing to count.",
  "co.slow": "Slower than planned",
  "co.slow.text": "That happens. Tell me what gets in the way, and we find something easier.",
  "co.fast": "Quicker than is good for you",
  "co.fast.text": "Eat a bit more. If you are not doing this on purpose, see a doctor.",
  "co.there": "You are there",
  "co.there.text": "Now it is only about staying. Nothing to count.",
  "k.photo": "with a photo",
  "l.aim": "What you want",
  "l.mainFocus": "Main thing now",
  "l.usualDay": "Your usual day",
  "l.goal": "Goal",
  "l.wakeTime": "Up at",
  "l.bedTime": "In bed at",
  "l.sleepNeedMinutes": "Sleep you need",
  "l.trainingLikes": "You like",
  "l.trainingDislikes": "Not for you",
  "l.trainingLevel": "Your level",
  "l.equipment": "You train with",
  "l.foodStyle": "How you eat",
  "l.foodLikes": "You like",
  "l.foodDislikes": "You avoid",
  "l.kcalTarget": "Energy a day",
  "l.proteinTarget": "Protein a day",
  "l.limits": "Careful with",
  "l.okRegions": "Fine to load",
  "l.age": "Age",
  "l.heightCm": "Height",
  "l.other": "Also",
};
export type Word = keyof typeof EN;
const UK: Record<Word, string> = {
  // Hi, I'm Mirror. Just tell me what you eat, how you train and sleep, and what you need to get done. I keep track of it and shape your days around you. What would you most like to change right now?
  "greeting": "\u041f\u0440\u0438\u0432\u0456\u0442, \u044f Mirror. \u041f\u0440\u043e\u0441\u0442\u043e \u0440\u043e\u0437\u043f\u043e\u0432\u0456\u0434\u0430\u0439, \u0449\u043e \u0457\u0441\u0438, \u044f\u043a \u0442\u0440\u0435\u043d\u0443\u0454\u0448\u0441\u044f \u0456 \u0441\u043f\u0438\u0448 \u0442\u0430 \u0449\u043e \u0445\u043e\u0447\u0435\u0448 \u0432\u0441\u0442\u0438\u0433\u043d\u0443\u0442\u0438. \u042f \u0432\u0441\u0435 \u0437\u0430\u043d\u043e\u0442\u0443\u044e \u0456 \u0441\u043a\u043b\u0430\u0434\u0430\u0442\u0438\u043c\u0443 \u0434\u043d\u0456 \u043f\u0456\u0434 \u0442\u0435\u0431\u0435. \u0429\u043e \u0442\u043e\u0431\u0456 \u0437\u0430\u0440\u0430\u0437 \u043d\u0430\u0439\u0431\u0456\u043b\u044c\u0448\u0435 \u0445\u043e\u0447\u0435\u0442\u044c\u0441\u044f \u0437\u043c\u0456\u043d\u0438\u0442\u0438?",
  // Reading your message
  "reading": "\u0427\u0438\u0442\u0430\u044e \u043f\u043e\u0432\u0456\u0434\u043e\u043c\u043b\u0435\u043d\u043d\u044f",
  // Listening
  "listening": "\u0421\u043b\u0443\u0445\u0430\u044e",
  // Done.
  "done": "\u0413\u043e\u0442\u043e\u0432\u043e.",
  // Something slipped on my side. Could you send that again?
  "failed": "\u0429\u043e\u0441\u044c \u0437\u0431\u0438\u043b\u043e\u0441\u044f \u043d\u0430 \u043c\u043e\u0454\u043c\u0443 \u0431\u043e\u0446\u0456. \u041d\u0430\u0434\u0456\u0448\u043b\u0435\u0448 \u0449\u0435 \u0440\u0430\u0437?",
  // What you see above is saved, but my answer got cut off. Send it again and I'll pick up from there.
  "failedSaved": "\u0422\u0435, \u0449\u043e \u0432\u0438\u0449\u0435, \u0437\u0431\u0435\u0440\u0435\u0436\u0435\u043d\u043e, \u0430\u043b\u0435 \u0432\u0456\u0434\u043f\u043e\u0432\u0456\u0434\u044c \u043e\u0431\u0456\u0440\u0432\u0430\u043b\u0430\u0441\u044f. \u041d\u0430\u0434\u0456\u0448\u043b\u0438 \u0449\u0435 \u0440\u0430\u0437, \u0456 \u044f \u043f\u0440\u043e\u0434\u043e\u0432\u0436\u0443 \u0437 \u0446\u044c\u043e\u0433\u043e \u043c\u0456\u0441\u0446\u044f.",
  // I couldn't make out that recording. Send it again, or type it.
  "notHeard": "\u041d\u0435 \u0432\u0434\u0430\u043b\u043e\u0441\u044f \u0440\u043e\u0437\u0456\u0431\u0440\u0430\u0442\u0438 \u0437\u0430\u043f\u0438\u0441. \u041d\u0430\u0434\u0456\u0448\u043b\u0438 \u0449\u0435 \u0440\u0430\u0437 \u0430\u0431\u043e \u043d\u0430\u043f\u0438\u0448\u0438.",
  // I didn't catch any words there. Say it once more?
  "silence": "\u0421\u043b\u0456\u0432 \u0443 \u0437\u0430\u043f\u0438\u0441\u0456 \u043d\u0435 \u0447\u0443\u0442\u0438. \u0421\u043a\u0430\u0436\u0435\u0448 \u0449\u0435 \u0440\u0430\u0437?",
  // One of the files got lost on the way. Please send the message again.
  "fileMissing": "\u041e\u0434\u0438\u043d \u0456\u0437 \u0444\u0430\u0439\u043b\u0456\u0432 \u0437\u0430\u0433\u0443\u0431\u0438\u0432\u0441\u044f \u0434\u043e\u0440\u043e\u0433\u043e\u044e. \u041d\u0430\u0434\u0456\u0448\u043b\u0438 \u043f\u043e\u0432\u0456\u0434\u043e\u043c\u043b\u0435\u043d\u043d\u044f \u0449\u0435 \u0440\u0430\u0437, \u0431\u0443\u0434\u044c \u043b\u0430\u0441\u043a\u0430.",
  // We've reached today's limit. Let's go on tomorrow.
  "limit": "\u041b\u0456\u043c\u0456\u0442 \u043d\u0430 \u0441\u044c\u043e\u0433\u043e\u0434\u043d\u0456 \u0432\u0438\u0447\u0435\u0440\u043f\u0430\u043d\u043e. \u041f\u0440\u043e\u0434\u043e\u0432\u0436\u0438\u043c\u043e \u0437\u0430\u0432\u0442\u0440\u0430.",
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
  // {0}: back on
  "itemOpen": "{0}: \u0437\u043d\u043e\u0432\u0443 \u0432 \u043f\u043b\u0430\u043d\u0456",
  // {0} instead of {1}
  "itemNow": "{0}, \u0430 \u043d\u0435 {1}",
  // {0}: off the plan
  "itemRemoved": "{0}: \u043f\u0440\u0438\u0431\u0440\u0430\u043d\u043e",
  // No longer needed: {0}
  "noLonger": "\u0411\u0456\u043b\u044c\u0448\u0435 \u043d\u0435 \u0442\u0440\u0435\u0431\u0430: {0}",
  // New: {0}
  "added": "\u041d\u043e\u0432\u0435: {0}",
  // Plan changed
  "planToday": "\u041f\u043b\u0430\u043d \u0437\u043c\u0456\u043d\u0435\u043d\u043e",
  // Tomorrow's plan changed
  "planTomorrow": "\u041f\u043b\u0430\u043d \u043d\u0430 \u0437\u0430\u0432\u0442\u0440\u0430 \u0437\u043c\u0456\u043d\u0435\u043d\u043e",
  // Plan for {0} changed
  "planOther": "\u041f\u043b\u0430\u043d \u043d\u0430 {0} \u0437\u043c\u0456\u043d\u0435\u043d\u043e",
  // I'll remember
  "remember": "\u041f\u0430\u043c'\u044f\u0442\u0430\u0442\u0438\u043c\u0443",
  // Your goal
  "goalSet": "\u0422\u0432\u043e\u044f \u0446\u0456\u043b\u044c",
  // Look: {0}
  "look": "\u0412\u0438\u0433\u043b\u044f\u0434: {0}",
  // {0} at {1}
  "itemTime": "{0} \u043e {1}",
  // {0}: {1}
  "itemTarget": "{0}: {1}",
  // How you train
  "noted.training": "\u0422\u0432\u043e\u0457 \u0442\u0440\u0435\u043d\u0443\u0432\u0430\u043d\u043d\u044f",
  // How you eat
  "noted.food": "\u0422\u0432\u043e\u0454 \u0445\u0430\u0440\u0447\u0443\u0432\u0430\u043d\u043d\u044f",
  // Your sleep
  "noted.sleep": "\u0422\u0432\u0456\u0439 \u0441\u043e\u043d",
  // What matters to you
  "noted.focus": "\u0429\u043e \u0434\u043b\u044f \u0442\u0435\u0431\u0435 \u0432\u0430\u0436\u043b\u0438\u0432\u043e",
  // About you
  "noted.body": "\u041f\u0440\u043e \u0442\u0435\u0431\u0435",
  // likes {0}
  "f.likes": "\u043f\u043e\u0434\u043e\u0431\u0430\u0454\u0442\u044c\u0441\u044f: {0}",
  // not a fan of {0}
  "f.dislikes": "\u043d\u0435 \u043f\u043e\u0434\u043e\u0431\u0430\u0454\u0442\u044c\u0441\u044f: {0}",
  // avoids {0}
  "f.avoids": "\u0443\u043d\u0438\u043a\u0430\u0454: {0}",
  // main thing now: {0}
  "f.main": "\u0433\u043e\u043b\u043e\u0432\u043d\u0435 \u0437\u0430\u0440\u0430\u0437: {0}",
  // up at {0}
  "f.wake": "\u043f\u0456\u0434\u0439\u043e\u043c \u043e {0}",
  // in bed at {0}
  "f.bed": "\u0441\u043e\u043d \u043e {0}",
  // needs {0}
  "f.need": "\u043f\u043e\u0442\u0440\u0456\u0431\u043d\u043e {0}",
  // {0} kcal a day
  "f.kcal": "{0} \u043a\u043a\u0430\u043b \u043d\u0430 \u0434\u0435\u043d\u044c",
  // {0} g protein a day
  "f.protein": "{0} \u0433 \u0431\u0456\u043b\u043a\u0430 \u043d\u0430 \u0434\u0435\u043d\u044c",
  // {0} cm
  "f.cm": "{0} \u0441\u043c",
  // born {0}
  "f.bornOn": "\u0434\u0430\u0442\u0430 \u043d\u0430\u0440\u043e\u0434\u0436\u0435\u043d\u043d\u044f: {0}",
  // born in {0}
  "f.bornIn": "\u0440\u0456\u043a \u043d\u0430\u0440\u043e\u0434\u0436\u0435\u043d\u043d\u044f: {0}",
  // woman
  "f.female": "\u0436\u0456\u043d\u043a\u0430",
  // man
  "f.male": "\u0447\u043e\u043b\u043e\u0432\u0456\u043a",
  // just for today
  "untilToday": "\u043b\u0438\u0448\u0435 \u043d\u0430 \u0441\u044c\u043e\u0433\u043e\u0434\u043d\u0456",
  // until tomorrow
  "untilTomorrow": "\u0434\u043e \u0437\u0430\u0432\u0442\u0440\u0430",
  // until {0}
  "untilDay": "\u0434\u043e {0}",
  // today
  "today": "\u0441\u044c\u043e\u0433\u043e\u0434\u043d\u0456",
  // tomorrow
  "tomorrow": "\u0437\u0430\u0432\u0442\u0440\u0430",
  // yesterday
  "yesterday": "\u0432\u0447\u043e\u0440\u0430",
  // {0}: new exercises
  "itemMoves": "{0}: \u043d\u043e\u0432\u0456 \u0432\u043f\u0440\u0430\u0432\u0438",
  // {0} min of easy movement, then one light set of the first exercise
  "w.warmup": "{0} \u0445\u0432 \u043b\u0435\u0433\u043a\u043e\u0433\u043e \u0440\u0443\u0445\u0443, \u043f\u043e\u0442\u0456\u043c \u043e\u0434\u0438\u043d \u043b\u0435\u0433\u043a\u0438\u0439 \u043f\u0456\u0434\u0445\u0456\u0434 \u043f\u0435\u0440\u0448\u043e\u0457 \u0432\u043f\u0440\u0430\u0432\u0438",
  // Stop before your form slips
  "w.hold": "\u0417\u0443\u043f\u0438\u043d\u0438\u0441\u044c, \u0449\u043e\u0439\u043d\u043e \u0442\u0435\u0445\u043d\u0456\u043a\u0430 \u043f\u043e\u0447\u043d\u0435 \u043f\u0441\u0443\u0432\u0430\u0442\u0438\u0441\u044f",
  // {0} kg per hand
  "w.perHand": "{0} \u043a\u0433 \u0443 \u043a\u043e\u0436\u043d\u0456\u0439 \u0440\u0443\u0446\u0456",
  // {0} s
  "w.sec": "{0} \u0441",
  // {0} reps
  "w.reps": "{0} \u043f\u043e\u0432\u0442\u043e\u0440\u0435\u043d\u044c",
  // trains with: {0}
  "f.gear": "\u0454 \u0434\u043b\u044f \u0442\u0440\u0435\u043d\u0443\u0432\u0430\u043d\u044c: {0}",
  // fine to load: {0}
  "f.ok": "\u043c\u043e\u0436\u043d\u0430 \u043d\u0430\u0432\u0430\u043d\u0442\u0430\u0436\u0443\u0432\u0430\u0442\u0438: {0}",
  // knee
  "r.knee": "\u043a\u043e\u043b\u0456\u043d\u043e",
  // lower back
  "r.lower_back": "\u043f\u043e\u043f\u0435\u0440\u0435\u043a",
  // shoulder
  "r.shoulder": "\u043f\u043b\u0435\u0447\u0435",
  // elbow
  "r.elbow": "\u043b\u0456\u043a\u043e\u0442\u044c",
  // wrist
  "r.wrist": "\u0437\u0430\u043f'\u044f\u0441\u0442\u043e\u043a",
  // hip
  "r.hip": "\u043a\u0443\u043b\u044c\u0448\u043e\u0432\u0438\u0439 \u0441\u0443\u0433\u043b\u043e\u0431",
  // ankle
  "r.ankle": "\u0433\u043e\u043c\u0456\u043b\u043a\u043e\u0441\u0442\u043e\u043f",
  // neck
  "r.neck": "\u0448\u0438\u044f",
  // a full gym
  "g.full_gym": "\u043f\u043e\u0432\u043d\u0438\u0439 \u0437\u0430\u043b",
  // dumbbells
  "g.dumbbells": "\u0433\u0430\u043d\u0442\u0435\u043b\u0456",
  // barbell
  "g.barbell": "\u0448\u0442\u0430\u043d\u0433\u0430",
  // rack
  "g.rack": "\u0441\u0442\u0456\u0439\u043a\u0430",
  // bench
  "g.bench": "\u043b\u0430\u0432\u043a\u0430",
  // machines
  "g.machines": "\u0442\u0440\u0435\u043d\u0430\u0436\u0435\u0440\u0438",
  // cables
  "g.cable": "\u0431\u043b\u043e\u043a\u0438",
  // pull-up bar
  "g.pull_up_bar": "\u043f\u0435\u0440\u0435\u043a\u043b\u0430\u0434\u0438\u043d\u0430",
  // bodyweight only
  "g.none": "\u043b\u0438\u0448\u0435 \u0432\u0430\u0433\u0430 \u0442\u0456\u043b\u0430",
  // Works best {0}
  "k.best": "\u041d\u0430\u0439\u043a\u0440\u0430\u0449\u0435 {0}",
  // Works well {0}
  "k.works": "\u0414\u043e\u0431\u0440\u0435 \u0432\u0438\u0445\u043e\u0434\u0438\u0442\u044c {0}",
  // Mostly {0}
  "k.time": "\u0417\u0434\u0435\u0431\u0456\u043b\u044c\u0448\u043e\u0433\u043e {0}",
  // Not working out {0} yet
  "k.stuckPart": "\u041f\u043e\u043a\u0438 \u043d\u0435 \u0441\u043a\u043b\u0430\u0434\u0430\u0454\u0442\u044c\u0441\u044f {0}",
  // Not working out yet
  "k.stuck": "\u041f\u043e\u043a\u0438 \u043d\u0435 \u0441\u043a\u043b\u0430\u0434\u0430\u0454\u0442\u044c\u0441\u044f",
  // Mostly works out
  "k.mostly": "\u0417\u0434\u0435\u0431\u0456\u043b\u044c\u0448\u043e\u0433\u043e \u0432\u0434\u0430\u0454\u0442\u044c\u0441\u044f",
  // Often needs a change
  "k.often": "\u0427\u0430\u0441\u0442\u043e \u0434\u043e\u0432\u043e\u0434\u0438\u0442\u044c\u0441\u044f \u043c\u0456\u043d\u044f\u0442\u0438",
  // It didn't happen {0} the last 3 times, so I look for another time or something smaller.
  "k.stuckPartNote": "\u041e\u0441\u0442\u0430\u043d\u043d\u0456 3 \u0440\u0430\u0437\u0438 {0} \u043d\u0435 \u0432\u0438\u0439\u0448\u043b\u043e, \u0442\u043e\u0436 \u0448\u0443\u043a\u0430\u044e \u0456\u043d\u0448\u0438\u0439 \u0447\u0430\u0441 \u0430\u0431\u043e \u043c\u0435\u043d\u0448\u0438\u0439 \u0432\u0430\u0440\u0456\u0430\u043d\u0442.",
  // It didn't happen the last 3 times, so I look for something smaller or different.
  "k.stuckNote": "\u041e\u0441\u0442\u0430\u043d\u043d\u0456 3 \u0440\u0430\u0437\u0438 \u043d\u0435 \u0432\u0438\u0439\u0448\u043b\u043e, \u0442\u043e\u0436 \u0448\u0443\u043a\u0430\u044e \u0449\u043e\u0441\u044c \u043c\u0435\u043d\u0448\u0435 \u0430\u0431\u043e \u0456\u043d\u0448\u0435.",
  // You trained {0} on {1} of {2} days.
  "k.timeNote": "\u0422\u0440\u0435\u043d\u0443\u0432\u0430\u043d\u043d\u044f {0}: {1} \u0437 {2} \u0434\u043d\u0456\u0432.",
  // Planned
  "k.planned": "\u0417\u0430 \u043f\u043b\u0430\u043d\u043e\u043c",
  // in the morning
  "in.morning": "\u0437\u0440\u0430\u043d\u043a\u0443",
  // in the afternoon
  "in.afternoon": "\u0432\u0434\u0435\u043d\u044c",
  // in the evening
  "in.evening": "\u0432\u0432\u0435\u0447\u0435\u0440\u0456",
  // Morning
  "P.morning": "\u0417\u0440\u0430\u043d\u043a\u0443",
  // Afternoon
  "P.afternoon": "\u0412\u0434\u0435\u043d\u044c",
  // Evening
  "P.evening": "\u0412\u0432\u0435\u0447\u0435\u0440\u0456",
  // Training
  "a.training": "\u0422\u0440\u0435\u043d\u0443\u0432\u0430\u043d\u043d\u044f",
  // Food
  "a.food": "\u0407\u0436\u0430",
  // Sleep
  "a.sleep": "\u0421\u043e\u043d",
  // Focus
  "a.focus": "\u0424\u043e\u043a\u0443\u0441",
  // Habits
  "a.habits": "\u0417\u0432\u0438\u0447\u043a\u0438",
  // Mind
  "a.mind": "\u041d\u0430\u0441\u0442\u0440\u0456\u0439",
  // Body
  "a.body": "\u0422\u0456\u043b\u043e",
  // Not used while health sharing is off
  "k.sharingOff": "\u041d\u0435 \u0432\u0438\u043a\u043e\u0440\u0438\u0441\u0442\u043e\u0432\u0443\u044e, \u043f\u043e\u043a\u0438 \u0434\u043e\u0441\u0442\u0443\u043f \u0434\u043e \u0434\u0430\u043d\u0438\u0445 \u0437\u0434\u043e\u0440\u043e\u0432'\u044f \u0432\u0438\u043c\u043a\u043d\u0435\u043d\u043e",
  // An older one, not used at the moment
  "k.old": "\u0414\u0430\u0432\u043d\u0454, \u0437\u0430\u0440\u0430\u0437 \u043d\u0435 \u0432\u0438\u043a\u043e\u0440\u0438\u0441\u0442\u043e\u0432\u0443\u044e",
  // No longer used: {0}
  "k.noLonger": "\u0411\u0456\u043b\u044c\u0448\u0435 \u043d\u0435 \u0432\u0440\u0430\u0445\u043e\u0432\u0443\u044e: {0}",
  // {0}: counting from scratch
  "k.fresh": "{0}: \u0440\u0430\u0445\u0443\u044e \u0437 \u043d\u0443\u043b\u044f",
  // All together
  "k.all": "\u0420\u0430\u0437\u043e\u043c",
  // Not working out without a set time
  "k.stuckAnytime": "\u0411\u0435\u0437 \u0432\u0438\u0437\u043d\u0430\u0447\u0435\u043d\u043e\u0433\u043e \u0447\u0430\u0441\u0443 \u043d\u0435 \u0441\u043a\u043b\u0430\u0434\u0430\u0454\u0442\u044c\u0441\u044f",
  // Without a set time it didn't happen the last 3 times, so I look for a time or something smaller.
  "k.stuckAnytimeNote": "\u041e\u0441\u0442\u0430\u043d\u043d\u0456 3 \u0440\u0430\u0437\u0438 \u0431\u0435\u0437 \u0432\u0438\u0437\u043d\u0430\u0447\u0435\u043d\u043e\u0433\u043e \u0447\u0430\u0441\u0443 \u043d\u0435 \u0432\u0438\u0439\u0448\u043b\u043e, \u0442\u043e\u0436 \u0448\u0443\u043a\u0430\u044e \u0447\u0430\u0441 \u0430\u0431\u043e \u043c\u0435\u043d\u0448\u0438\u0439 \u0432\u0430\u0440\u0456\u0430\u043d\u0442.",
  // How is the pace?
  "co.needs": "\u042f\u043a\u0438\u0439 \u0442\u0435\u043c\u043f?",
  // Tell me your age and height, and I can say whether the pace is good for you.
  "co.needs.text": "\u0421\u043a\u0430\u0436\u0438 \u0441\u0432\u0456\u0439 \u0432\u0456\u043a \u0456 \u0437\u0440\u0456\u0441\u0442, \u0456 \u044f \u0441\u043a\u0430\u0436\u0443, \u0447\u0438 \u0446\u0435\u0439 \u0442\u0435\u043c\u043f \u0442\u043e\u0431\u0456 \u043f\u0456\u0434\u0445\u043e\u0434\u0438\u0442\u044c.",
  // Getting to know your weight
  "co.learning": "\u0417\u043d\u0430\u0439\u043e\u043c\u043b\u044e\u0441\u044f \u0437 \u0442\u0432\u043e\u0454\u044e \u0432\u0430\u0433\u043e\u044e",
  // {0} of {1} weigh-ins so far. Nothing else to count.
  "co.learning.count": "\u0417\u0432\u0430\u0436\u0443\u0432\u0430\u043d\u044c \u043f\u043e\u043a\u0438 {0} \u0437 {1}. \u0411\u0456\u043b\u044c\u0448\u0435 \u043d\u0456\u0447\u043e\u0433\u043e \u0440\u0430\u0445\u0443\u0432\u0430\u0442\u0438 \u043d\u0435 \u0442\u0440\u0435\u0431\u0430.",
  // A few more days, then I can say where it is heading.
  "co.learning.days": "\u0429\u0435 \u043a\u0456\u043b\u044c\u043a\u0430 \u0434\u043d\u0456\u0432, \u0456 \u044f \u0441\u043a\u0430\u0436\u0443, \u043a\u0443\u0434\u0438 \u0432\u043e\u043d\u0430 \u0440\u0443\u0445\u0430\u0454\u0442\u044c\u0441\u044f.",
  // No weigh-in lately
  "co.stale": "\u0414\u0430\u0432\u043d\u043e \u043d\u0435 \u0431\u0443\u043b\u043e \u0437\u0432\u0430\u0436\u0443\u0432\u0430\u043d\u043d\u044f",
  // Step on the scale when it suits you, then I can say more.
  "co.stale.text": "\u0421\u0442\u0430\u043d\u044c \u043d\u0430 \u0432\u0430\u0433\u0438, \u043a\u043e\u043b\u0438 \u0431\u0443\u0434\u0435 \u0437\u0440\u0443\u0447\u043d\u043e, \u0442\u043e\u0434\u0456 \u0441\u043a\u0430\u0436\u0443 \u0431\u0456\u043b\u044c\u0448\u0435.",
  // Too early to say
  "co.unsure": "\u0429\u0435 \u0437\u0430\u0440\u0430\u043d\u043e \u043a\u0430\u0437\u0430\u0442\u0438",
  // Weight goes up and down by itself. A week or two more will show.
  "co.unsure.text": "\u0412\u0430\u0433\u0430 \u0439 \u0441\u0430\u043c\u0430 \u0441\u0442\u0440\u0438\u0431\u0430\u0454 \u0442\u0443\u0434\u0438-\u0441\u044e\u0434\u0438. \u0417\u0430 \u0442\u0438\u0436\u0434\u0435\u043d\u044c-\u0434\u0432\u0430 \u0441\u0442\u0430\u043d\u0435 \u0432\u0438\u0434\u043d\u043e.",
  // On course
  "co.on": "\u0423\u0441\u0435 \u0437\u0430 \u043f\u043b\u0430\u043d\u043e\u043c",
  // Your weight is going where you want it. Nothing to count.
  "co.on.text": "\u0412\u0430\u0433\u0430 \u0440\u0443\u0445\u0430\u0454\u0442\u044c\u0441\u044f \u0442\u0443\u0434\u0438, \u043a\u0443\u0434\u0438 \u0442\u0438 \u0445\u043e\u0447\u0435\u0448. \u0420\u0430\u0445\u0443\u0432\u0430\u0442\u0438 \u043d\u0456\u0447\u043e\u0433\u043e \u043d\u0435 \u0442\u0440\u0435\u0431\u0430.",
  // Slower than planned
  "co.slow": "\u041f\u043e\u0432\u0456\u043b\u044c\u043d\u0456\u0448\u0435, \u043d\u0456\u0436 \u043f\u043b\u0430\u043d\u0443\u0432\u0430\u043b\u0438",
  // That happens. Tell me what gets in the way, and we find something easier.
  "co.slow.text": "\u0422\u0430\u043a \u0431\u0443\u0432\u0430\u0454. \u0421\u043a\u0430\u0436\u0438, \u0449\u043e \u0437\u0430\u0432\u0430\u0436\u0430\u0454, \u0456 \u0437\u043d\u0430\u0439\u0434\u0435\u043c\u043e \u0449\u043e\u0441\u044c \u043f\u0440\u043e\u0441\u0442\u0456\u0448\u0435.",
  // Quicker than is good for you
  "co.fast": "\u0428\u0432\u0438\u0434\u0448\u0435, \u043d\u0456\u0436 \u0442\u043e\u0431\u0456 \u043d\u0430 \u043a\u043e\u0440\u0438\u0441\u0442\u044c",
  // Eat a bit more. If you are not doing this on purpose, see a doctor.
  "co.fast.text": "\u0407\u0436 \u0442\u0440\u043e\u0445\u0438 \u0431\u0456\u043b\u044c\u0448\u0435. \u042f\u043a\u0449\u043e \u0446\u0435 \u043d\u0435 \u043d\u0430\u0432\u043c\u0438\u0441\u043d\u043e, \u0437\u0432\u0435\u0440\u043d\u0438\u0441\u044c \u0434\u043e \u043b\u0456\u043a\u0430\u0440\u044f.",
  // You are there
  "co.there": "\u0422\u0438 \u0432\u0436\u0435 \u043d\u0430 \u043c\u0456\u0441\u0446\u0456",
  // Now it is only about staying. Nothing to count.
  "co.there.text": "\u0422\u0435\u043f\u0435\u0440 \u043b\u0438\u0448\u0435 \u0432\u0442\u0440\u0438\u043c\u0430\u0442\u0438. \u0420\u0430\u0445\u0443\u0432\u0430\u0442\u0438 \u043d\u0456\u0447\u043e\u0433\u043e \u043d\u0435 \u0442\u0440\u0435\u0431\u0430.",
  // with a photo
  "k.photo": "\u0437 \u0444\u043e\u0442\u043e",
  // What you want
  "l.aim": "\u0427\u043e\u0433\u043e \u0442\u0438 \u0445\u043e\u0447\u0435\u0448",
  // Main thing now
  "l.mainFocus": "\u0413\u043e\u043b\u043e\u0432\u043d\u0435 \u0437\u0430\u0440\u0430\u0437",
  // Your usual day
  "l.usualDay": "\u0422\u0432\u0456\u0439 \u0437\u0432\u0438\u0447\u0430\u0439\u043d\u0438\u0439 \u0434\u0435\u043d\u044c",
  // Goal
  "l.goal": "\u041c\u0435\u0442\u0430",
  // Up at
  "l.wakeTime": "\u041f\u0456\u0434\u0439\u043e\u043c",
  // In bed at
  "l.bedTime": "\u0412\u0456\u0434\u0431\u0456\u0439",
  // Sleep you need
  "l.sleepNeedMinutes": "\u0421\u043a\u0456\u043b\u044c\u043a\u0438 \u0441\u043d\u0443 \u0442\u0440\u0435\u0431\u0430",
  // You like
  "l.trainingLikes": "\u0422\u043e\u0431\u0456 \u043f\u043e\u0434\u043e\u0431\u0430\u0454\u0442\u044c\u0441\u044f",
  // Not for you
  "l.trainingDislikes": "\u041d\u0435 \u0442\u0432\u043e\u0454",
  // Your level
  "l.trainingLevel": "\u0422\u0432\u0456\u0439 \u0440\u0456\u0432\u0435\u043d\u044c",
  // You train with
  "l.equipment": "\u0427\u0438\u043c \u0442\u0440\u0435\u043d\u0443\u0454\u0448\u0441\u044f",
  // How you eat
  "l.foodStyle": "\u042f\u043a \u0442\u0438 \u0457\u0441\u0438",
  // You like
  "l.foodLikes": "\u0422\u043e\u0431\u0456 \u043f\u043e\u0434\u043e\u0431\u0430\u0454\u0442\u044c\u0441\u044f",
  // You avoid
  "l.foodDislikes": "\u0422\u0438 \u0443\u043d\u0438\u043a\u0430\u0454\u0448",
  // Energy a day
  "l.kcalTarget": "\u0415\u043d\u0435\u0440\u0433\u0456\u044f \u043d\u0430 \u0434\u0435\u043d\u044c",
  // Protein a day
  "l.proteinTarget": "\u0411\u0456\u043b\u043e\u043a \u043d\u0430 \u0434\u0435\u043d\u044c",
  // Careful with
  "l.limits": "\u041e\u0431\u0435\u0440\u0435\u0436\u043d\u043e \u0437",
  // Fine to load
  "l.okRegions": "\u041c\u043e\u0436\u043d\u0430 \u043d\u0430\u0432\u0430\u043d\u0442\u0430\u0436\u0443\u0432\u0430\u0442\u0438",
  // Age
  "l.age": "\u0412\u0456\u043a",
  // Height
  "l.heightCm": "\u0417\u0440\u0456\u0441\u0442",
  // Also
  "l.other": "\u0422\u0430\u043a\u043e\u0436",
};
const WORDS = { en: EN, uk: UK };

export const say = (lang: Lang, key: Word, ...args: (string | number)[]) => WORDS[lang][key].replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ""));
/** True for the greeting in either language, to recognise it when the language becomes known later. */
export const isGreeting = (text: string) => text === EN.greeting || text === UK.greeting;

const QUALITY = { en: ["very poor", "poor", "okay", "good", "great"],
  // the same five, worst to best
  uk: ["\u0434\u0443\u0436\u0435 \u043f\u043e\u0433\u0430\u043d\u043e", "\u043f\u043e\u0433\u0430\u043d\u043e", "\u043d\u043e\u0440\u043c\u0430\u043b\u044c\u043d\u043e", "\u0434\u043e\u0431\u0440\u0435", "\u0447\u0443\u0434\u043e\u0432\u043e"] };
export const quality = (lang: Lang, n: number) => QUALITY[lang][n - 1] ?? null;

/** Ukrainian counts 1, 2 to 4 and 5 or more differently. */
const ukForm = (n: number) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? 0 : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 1 : 2; };
const counted = (one: string, few: string, many: string) => (n: number) => `${n} ${[one, few, many][ukForm(n)]}`;
// 1 set, 2 sets, 5 sets
const ukSets = counted("\u043f\u0456\u0434\u0445\u0456\u0434", "\u043f\u0456\u0434\u0445\u043e\u0434\u0438", "\u043f\u0456\u0434\u0445\u043e\u0434\u0456\u0432");
// 1 time, 2 times, 5 times a week
const ukTimes = counted("\u0440\u0430\u0437 \u043d\u0430 \u0442\u0438\u0436\u0434\u0435\u043d\u044c", "\u0440\u0430\u0437\u0438 \u043d\u0430 \u0442\u0438\u0436\u0434\u0435\u043d\u044c", "\u0440\u0430\u0437\u0456\u0432 \u043d\u0430 \u0442\u0438\u0436\u0434\u0435\u043d\u044c");
// 1 year, 2 years, 5 years old
const ukYears = counted("\u0440\u0456\u043a", "\u0440\u043e\u043a\u0438", "\u0440\u043e\u043a\u0456\u0432");
// 1 rep, 2 reps, 5 reps
const ukReps = counted("\u043f\u043e\u0432\u0442\u043e\u0440", "\u043f\u043e\u0432\u0442\u043e\u0440\u0438", "\u043f\u043e\u0432\u0442\u043e\u0440\u0456\u0432");
/** How hard a set should feel, as what would still have been possible. */
export const repsLeft = (lang: Lang, n: number) => (lang === "uk" ? `\u0417\u0443\u043f\u0438\u043d\u0438\u0441\u044c, \u043a\u043e\u043b\u0438 \u0441\u0438\u043b \u043b\u0438\u0448\u0430\u0454\u0442\u044c\u0441\u044f \u043f\u0440\u0438\u0431\u043b\u0438\u0437\u043d\u043e \u043d\u0430 ${ukReps(n)}` : `Stop with about ${n} good ${n === 1 ? "rep" : "reps"} left`);
export const setsWord = (lang: Lang, n: number) => (lang === "uk" ? ukSets(n) : `${n} ${n === 1 ? "set" : "sets"}`);
export const timesAWeek = (lang: Lang, n: number) => (lang === "uk" ? ukTimes(n) : n === 1 ? "once a week" : n === 2 ? "twice a week" : `${n} times a week`);
export const yearsOld = (lang: Lang, n: number) => (lang === "uk" ? ukYears(n) : `${n} years old`);

// Sunday to Saturday, as they read after "until" and after "for" or "on".
const UK_UNTIL = "\u043d\u0435\u0434\u0456\u043b\u0456 \u043f\u043e\u043d\u0435\u0434\u0456\u043b\u043a\u0430 \u0432\u0456\u0432\u0442\u043e\u0440\u043a\u0430 \u0441\u0435\u0440\u0435\u0434\u0438 \u0447\u0435\u0442\u0432\u0435\u0440\u0433\u0430 \u043f'\u044f\u0442\u043d\u0438\u0446\u0456 \u0441\u0443\u0431\u043e\u0442\u0438".split(" ");
const UK_FOR = "\u043d\u0435\u0434\u0456\u043b\u044e \u043f\u043e\u043d\u0435\u0434\u0456\u043b\u043e\u043a \u0432\u0456\u0432\u0442\u043e\u0440\u043e\u043a \u0441\u0435\u0440\u0435\u0434\u0443 \u0447\u0435\u0442\u0432\u0435\u0440 \u043f'\u044f\u0442\u043d\u0438\u0446\u044e \u0441\u0443\u0431\u043e\u0442\u0443".split(" ");
export const ukWeekday = (day: number, use: "until" | "for") => (use === "until" ? UK_UNTIL : UK_FOR)[day]!;

/** Which language a piece of free text is in, as far as it matters for a date inside it. */
export const textLang = (text: string): Lang => (/\p{Script=Cyrillic}/u.test(text) ? "uk" : "en");

/** "None", "No injuries", "No known allergies": an answer worth keeping, but nothing to show. "No running" is a real fact. */
const NOTHING = /^(none|no|nothing|n\/?a|unknown|not (mentioned|specified|stated|known|sure)|no (known |current |particular |specific |major )?(injur\w*|limit\w*|restrict\w*|allerg\w*|condition\w*|issues?|problems?|pain|dislikes?|preferences?)((,| or| and|, or) (injur\w*|limit\w*|restrict\w*|allerg\w*|condition\w*|issues?|problems?|pain|dislikes?|preferences?))*)( (so far|mentioned|reported|right now|stated))?[.!]?$/i;
// none, no, without injuries / limits / allergies / problems / pain
const UK_NOTHING = new RegExp("^(\u043d\u0435\u043c\u0430\u0454|\u043d\u0435\u043c\u0430|\u043d\u0456|\u043d\u0456\u0447\u043e\u0433\u043e|(\u0431\u0435\u0437|\u043d\u0435\u043c\u0430\u0454|\u043d\u0435\u043c\u0430|\u0436\u043e\u0434\u043d\u0438\u0445) (\u0442\u0440\u0430\u0432\u043c|\u043e\u0431\u043c\u0435\u0436\u0435\u043d|\u0430\u043b\u0435\u0440\u0433\u0456|\u043f\u0440\u043e\u0431\u043b\u0435\u043c|\u0431\u043e\u043b)\\p{L}*|(\u0442\u0440\u0430\u0432\u043c|\u043e\u0431\u043c\u0435\u0436\u0435\u043d|\u0430\u043b\u0435\u0440\u0433\u0456|\u043f\u0440\u043e\u0431\u043b\u0435\u043c|\u0431\u043e\u043b)\\p{L}* (\u043d\u0435\u043c\u0430\u0454|\u043d\u0435\u043c\u0430))[.!]?$", "iu");
/** Words that turn something down: forget, stop, wrong, not any more, from scratch. Needed before anything known is dropped. */
const REFUSES = /n['\u02bc\u2019]t(?!\p{L})|(?<!\p{L})(not|never|no longer|dont|wrong|forget|remove|delete|drop|stop|ignore|from scratch|start over)(?!\p{L})/iu;
// not, untrue, forget, remove, delete, throw out, stop, from zero, from the start, anew
const UK_REFUSES = /(?<!\p{L})(\u043d\u0435|\u043d\u0435\u043f\u0440\u0430\u0432\u0434\u0430|\u0437\u0430\u0431\u0443\u0434\u044c|\u043f\u0440\u0438\u0431\u0435\u0440\u0438|\u0432\u0438\u0434\u0430\u043b\u0438|\u0432\u0438\u043a\u0438\u043d\u044c|\u043f\u0435\u0440\u0435\u0441\u0442\u0430\u043d\u044c|\u0437 \u043d\u0443\u043b\u044f|\u0441\u043f\u043e\u0447\u0430\u0442\u043a\u0443|\u043d\u0430\u043d\u043e\u0432\u043e)(?!\p{L})/iu;
/** "Don't forget this", "I don't want this deleted" and the same in Ukrainian ask for the opposite. */
const KEEPS = /(n['\u02bc\u2019]t|not|never|dont)\s+([^.,;!?]{0,30}\s)?(forget|forgotten|removed?|deleted?|drop|dropped|ignored?|stop)(?!\p{L})/iu;
const UK_KEEPS = /(?<!\p{L})\u043d\u0435\s+([^.,;!?]{0,30}\s)?(\u0437\u0430\u0431\u0443|\u043f\u0440\u0438\u0431\u0438\u0440\u0430|\u043f\u0440\u0438\u0431\u0435\u0440\u0438|\u043f\u0440\u0438\u0431\u0440\u0430|\u0432\u0438\u0434\u0430\u043b|\u0432\u0438\u043a\u0438\u0434|\u0432\u0438\u043a\u0438\u043d\u044c|\u043f\u0435\u0440\u0435\u0441\u0442\u0430)/iu;
export const refuses = (text: string) => !KEEPS.test(text) && !UK_KEEPS.test(text) && (REFUSES.test(text) || UK_REFUSES.test(text));
export const saysNothing = (text: string) => NOTHING.test(text.trim()) || UK_NOTHING.test(text.trim());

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
