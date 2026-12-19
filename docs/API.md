# Mirror Mode API v1

Contract between the iPhone app (`ios/`) and the server (`server/`). JSON, camelCase. `Authorization: Bearer <session>` on everything except `/v1/auth/*` and `/v1/health-check`. Instants are ISO 8601 UTC with milliseconds, days `YYYY-MM-DD` in the user's time zone, local times `HH:MM`. `?` means nullable and always present. Clients ignore unknown fields and unknown enum values.

Errors: HTTP status plus `{"error":{"code":"...","message":"..."}}`. Codes: `unauthorized` 401, `forbidden` 403, `not_found` 404, `invalid` 400, `too_large` 413, `limit` 429 (with `retryAt`), `consent_required` 403, `conflict` 409, `unavailable` 503.

```ts
type Area = "training" | "food" | "sleep" | "focus" | "habits" | "mind" | "body";

// ---- auth
POST /v1/auth/apple   {identityToken, authorizationCode, nonce, name?}  -> Session
POST /v1/auth/dev     {name}                                            -> Session   // only DEV_AUTH=1 and localhost
Session = {token: string, userId: string, isNew: boolean}
POST /v1/auth/signout {everywhere?: boolean} -> 204

// ---- me
GET /v1/me -> Me
PATCH /v1/me {timezone?, language?, theme?} -> Me
Me = {userId, name?, onboarded: boolean, timezone, language?, theme?,
      consent: {version?: number, acceptedAt?: string, healthToAi: boolean},
      limits: {messagesLeft: number, resetsAt: string}, aiProvider: string,
      features: {whoop: boolean}}
PUT /v1/consent {version: number, accepted: boolean, healthToAi: boolean} -> Me
// Messages are refused with consent_required until accepted.

// ---- chat
GET  /v1/messages?before=<seq>&limit=<n, max 100> -> {messages: Message[], hasOlder: boolean}   // ascending
POST /v1/messages {id: uuid, text?: string, attachments?: {kind: "photo"|"audio", mime, data: base64, durationSec?}[], about?: string} -> 202 {message: Message}
GET  /v1/changes?cursor=<string>&wait=<0..20> -> {cursor: string, messages: Message[], dataChanged: boolean}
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
         health: {connected: boolean, lastSync?: string}}
PlanItem = {id: string, date, area: Area, title, target?: string, why?: string, when?: string, isMain: boolean,
            status: "open"|"done"|"skipped", note?: string}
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

// ---- health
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

Limits: 60 messages a day, 4 photos per message (2 MB each), audio 5 MB, request body 10 MB.

Muscle ids: chest, shoulders, biceps, triceps, forearms, traps, upper_back, lats, lower_back, abs, obliques, glutes, quads, hamstrings, adductors, calves.
