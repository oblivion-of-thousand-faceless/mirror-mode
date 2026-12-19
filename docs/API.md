# Mirror Mode API v1

Contract between the iPhone app (`ios/`) and the server (`server/`). JSON, camelCase. `Authorization: Bearer <session>` on everything except `/v1/auth/*` and `/v1/health-check`. Instants are ISO 8601 UTC with milliseconds, days `YYYY-MM-DD` in the user's time zone, local times `HH:MM`. `?` means nullable and always present. Clients ignore unknown fields and unknown enum values.

Errors: HTTP status plus `{"error":{"code":"...","message":"..."}}`. Codes: `unauthorized` 401, `forbidden` 403, `not_found` 404, `invalid` 400, `too_large` 413, `limit` 429 (with `retryAt`), `consent_required` 403, `conflict` 409, `unavailable` 503.

```ts
type Area = "training" | "food" | "sleep" | "focus" | "habits" | "mind" | "body";

// ---- auth
GET  /v1/auth/challenge -> {nonce: string, expiresAt: string}   // no session needed; valid 10 minutes, for one sign-in
POST /v1/auth/apple   {identityToken, authorizationCode, nonce, name?}  -> Session
// nonce is the value from /v1/auth/challenge, unchanged. Give Apple its SHA-256 as lowercase hex (request.nonce).
// unauthorized if the nonce was used or ran out, or if Apple issued the token before the last deletion or sign-out everywhere.
// After a lost answer or any error start over: new challenge, new Apple request.
// conflict while an earlier account is still being deleted; try again in a minute.
POST /v1/auth/dev     {name}                                            -> Session   // only DEV_AUTH=1 and localhost
Session = {token: string, userId: string, isNew: boolean}
POST /v1/auth/signout {everywhere?: boolean} -> 204

// ---- me
GET /v1/me -> Me
PATCH /v1/me {timezone?, language?, theme?} -> Me
Me = {userId, name?, onboarded: boolean, timezone, language?, theme?,
      consent: {version?: number, acceptedAt?: string, healthToAi: boolean},
      limits: {messagesLeft: number, resetsAt: string}, aiProvider: string,
      processors: {name: string, purpose: "replies"|"voice"}[],   // everyone who receives data; name them all before consent
      features: {whoop: boolean}}
PUT /v1/consent {version: number, accepted: boolean, healthToAi: boolean} -> Me
// Messages are refused with consent_required until accepted.
// Send the device language with PATCH /v1/me right after sign-in: the greeting, receipts and error replies come in English or
// Ukrainian, and the greeting changes language only until the first message.

// ---- chat
GET  /v1/messages?before=<seq>&limit=<n, max 100> -> {messages: Message[], hasOlder: boolean}   // ascending
POST /v1/messages {id: uuid, text?: string, attachments?: {kind: "photo"|"audio", mime, data: base64, durationSec?}[], about?: About} -> 202 {message: Message}
GET  /v1/changes?cursor=<string>&wait=<0..20> -> {cursor: string, messages: Message[], dataChanged: boolean}
About = {topic: "energy"|"sleep"|"food"|"movement"|"habits"|"item"|"muscle"|"weight"|"trend"|"day"|"known"|"course", ref?: string}
// What "Ask about this" was tapped on. Never send values; the server looks them up under the current consent.
// ref: item = plan item id (required), habits = habit id, muscle = muscle id, trend = series id, all others = a date (default today).
// known = the ref of a line from /v1/known (required), unchanged. Only its form is checked; a line that is gone is named as gone.
// invalid for an unknown topic, or a ref that does not exist for this user.
// Sending the same id again: returns the stored message, or runs it again if its status is "error".
// A repeat must carry the same attachments as the first time. Without them it works only if the files already arrived; otherwise invalid.
// limit (429) has a message in the user's language.
// Without a cursor: returns the current cursor at once. messages = new or changed since the cursor.
Message = {seq: number, rev: number, id: string, role: "user"|"mirror", text: string, transcript?: string,
           attachments: {kind: "photo"|"audio", key: string, mime: string, durationSec?: number}[],
           status: "queued"|"working"|"done"|"error", activity?: string, receipts: Receipt[],
           replyTo?: string, createdAt: string}
// The reply is its own message (role mirror, replyTo = user's id), created at once with status "working" and an activity line.
Receipt = {id: string, area: Area, kind: string, title: string, detail?: string, undoable: boolean, undone: boolean, at: string}
POST /v1/receipts/<id>/undo -> {receipt: Receipt}        // idempotent; conflict if edited later
GET  /v1/media/<key> -> bytes

// ---- screens
GET /v1/today -> Today
Today = {date, weekday, planState: "onboarding"|"waiting"|"planning"|"ready", headline?: string, reason?: string,
         items: PlanItem[], next?: {date, headline?: string, items: PlanItem[]},
         energy?: {score: number, label: string, confidence: "low"|"medium"|"high", parts: {id, label, value: number, text: string}[]},
         sleep?: {minutes: number, usualMinutes?: number, bedtime?: string, wake?: string, source: Source},
         food: {kcal: number, kcalTarget?: number, proteinG: number, proteinTarget?: number, meals: number},
         movement?: {steps?: number, usualSteps?: number, workoutMinutes?: number},
         habits: Habit[], causes: {tone: "good"|"bad"|"neutral", text: string}[],
         // Where the weight is heading; null without a target weight below today's, without weigh-ins, or when weight is a doctor's matter.
         // `line` and `corridor` are null until there are 8 weigh-ins over 14 days. The corridor opens from startKg to lowKg..highKg.
         course: {state: "needs"|"learning"|"stale"|"unsure"|"on"|"slow"|"fast"|"there", title: string, text: string, points: {date, kg}[],
                  line: {from, to, fromKg, toKg}|null, corridor: {from, to, startKg, lowKg, highKg}|null}|null,
         health: {connected: boolean, lastSync?: string}}
PlanItem = {id: string, date, area: Area, title, target?: string, why?: string, when?: string, isMain: boolean,
            status: "open"|"done"|"skipped", note?: string, workout?: Workout}
// workout: only for strength training with exercises; null for a run, a walk, everything else, plans made before it existed, and a
// session whose exercises had to be taken out because of a new limit (a new plan follows). Keep "Ask about this" for those.
// It comes with every PlanItem: today, next and day. Example: server/contract/today-workout.json.
Workout = {minutes?: number, warmup?: string, exercises: PlannedExercise[]}   // 1 to 6 exercises, in the order to do them
PlannedExercise = {move: string, name: string, muscle: string, secondary: string[], equipment: string, sets: number,
                   repsLow?: number, repsHigh?: number, seconds?: number,   // either both reps (equal for a fixed number) or seconds
                   perSide: boolean, restSec: number, weightKg?: number, weightPer?: "total"|"hand", effort?: string,
                   last?: string /* "3 x 8, 12 kg per hand, Monday" */, setup: string, steps: string[], watch: string[]}
// move = catalogue id, the key for the figure. Skip the figure for an id you do not know; the texts are always there.
// All texts come in the language of Me.language at the time of the request. muscle and secondary are muscle ids.
// weightKg is null until the user has logged a weight for this move; weightPer goes with it: "hand" = each dumbbell.
// setup = stance, grip, shoulders. steps = 3 or 4 lines. watch = 2 or 3 common mistakes.
Habit = {id: string, title, icon: string /* SF Symbol */, last7: (boolean|null)[], doneToday: boolean, perWeek?: number}
Source = "chat" | "apple_health" | "whoop"

GET /v1/calendar?from&to -> {firstDate?: string, days: {date, done: number, total: number, state: "none"|"open"|"full"|"partial"}[]}
GET /v1/day?date -> {date, headline?: string, items: PlanItem[], entries: Entry[]}
Entry = {id: string, area: Area, kind: string, time?: string, title, detail?: string, photoKey?: string, source: Source}
GET /v1/body -> {weight: {points: {date, kg: number, trend: number}[], latestKg?: number, trendKg?: number, goalKg?: number},
                 muscles: {id: string, load: number /* 0..1 */, sets7d: number, lastTrained?: string, hoursSince?: number,
                           trend: "up"|"flat"|"down"|"none", trendPct?: number, note: string}[],
                 goal?: {text?: string, targetKg?: number, photoKey?: string}}
GET /v1/trends?days=30 -> {series: {id: "sleep"|"energy"|"mood"|"weight"|"protein"|"steps"|"hrv"|"restingHr"|"focus", title, unit, area: Area,
                           points: {date, value: number}[], usualLow?: number, usualHigh?: number, summary: string}[]}
// Only series with at least 3 points are returned.
GET /v1/known -> {noticed: {ref: string, area: Area, text: string, parts: {part?: "morning"|"afternoon"|"evening", label: string, done: number, of: number}[], notes: string[]}[],
                  limits: Fact[], said: Fact[], remembered: Fact[], paused: boolean}
Fact = {ref: string, area: Area, label?: string, text: string, detail?: string, droppable: boolean}
// Everything the agents go by, in the user's language. noticed = counted from the last 28 days; open items are left out, not missed.
// part = null for the whole count. Morning ends at 12:00, evening starts at 17:00 and lasts until 04:00.
// paused = findings from health data are left out because sharing it is off. detail says until when, or why something is not used.
// Nothing here is edited by a request. The user says what is wrong, with About {topic: "known", ref}; a wrong thing is then
// corrected or no longer used, with a receipt that can be undone. Limits, what somebody avoids and the goal can only be corrected.

// ---- health
// Days more than 400 days back or after tomorrow, and more than 30 workouts on one day, are left out and not counted in accepted.
// At most 500 requests a day.
POST /v1/health {days: HealthDay[], workouts: HealthWorkout[], deletedIds: string[]} -> {accepted: number}
HealthDay = {date, sleepMinutes?, bedtime?, wake?, hrvSdnnMs?, restingHr?, steps?, activeKcal?, weightKg?}
HealthWorkout = {id, date, start: string, type: string, minutes: number, kcal?: number}

// ---- WHOOP, behind the server flag FEATURE_WHOOP, off by default
// WHOOP's API terms do not allow use in AI products without written permission. While the flag is off these routes
// answer not_found, nothing is scheduled or fetched, and the app shows no trace of WHOOP.
POST   /v1/connections/whoop/start -> {url: string}      // opened in ASWebAuthenticationSession, returns to mirrormode://whoop
DELETE /v1/connections/whoop -> 204                      // revokes the grant and deletes imported values
GET    /v1/connections -> {connections: {id: "whoop", connected: boolean, lastSync?: string}[]}

// ---- data
GET /v1/export -> application/json, everything as JSON
DELETE /v1/account -> 204
GET /v1/health-check -> {ok: true}
```

Limits: 60 messages a day (counted by UTC day, also across deleting and reopening an account), 150 model runs a day in total, 4 photos per message (2 MB each), audio 5 MB, request body 10 MB.

Muscle ids: chest, shoulders, biceps, triceps, forearms, traps, upper_back, lats, lower_back, abs, obliques, glutes, quads, hamstrings, adductors, calves.

Move ids: goblet_squat, back_squat, romanian_deadlift, split_squat, leg_press, hip_thrust, leg_curl, calf_raise, bench_press, dumbbell_bench_press, push_up, overhead_press, lateral_raise, lat_pulldown, pull_up, seated_row, dumbbell_row, biceps_curl, triceps_pushdown, plank.
