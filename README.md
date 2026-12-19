# Mirror Mode

A health and focus companion you only talk to. Say what you ate, how you slept, what hurts or what has to be finished today, by voice, text or photo. Agents turn it into a journal and one plan for the day, show a receipt for everything they saved, and change the plan when life changes. There are no forms and no checkboxes.

<p align="center">
  <img src="docs/screenshots/ios-today-ember.png" width="200" alt="Today: one decision for the day, the next plan item at 11:00 and the rest of the plan">
  <img src="docs/screenshots/ios-coach-ember.png" width="200" alt="Conversation: a photo of a salmon bowl becomes a receipt with calories and protein and an Undo button">
  <img src="docs/screenshots/ios-you-ember.png" width="200" alt="You: a muscle map showing the quads still recovering">
  <img src="docs/screenshots/ios-today-paper.png" width="200" alt="The same Today screen in the light Paper theme">
</p>
<p align="center"><sub>The native iPhone app in two of its four themes. All data in the screenshots is fictional demo data.</sub></p>

**Status:** in development. The iPhone app and its server run locally; nothing is deployed or on the App Store yet.

The point of the project is the agent architecture: one voice in front, specialist agents behind it, a narrow and checked tool surface, and the same tools served both to a model API (tool calling) and to the Claude Code CLI (over MCP).

## The iPhone app and its server

| Folder | What it is |
|---|---|
| `ios/` | Native SwiftUI app: Today, the conversation, You (muscle map, trends, calendar) and four themes. Works from a local cache, keeps unsent messages on disk and reads Apple Health when the user allows it. Design: `docs/IOS_DESIGN.md`. |
| `server/` | Cloudflare Worker with two Durable Objects per person: `Account` (sessions, deletion) and `Person` (SQLite journal, chat, plans, jobs, agents). Contract: `docs/API.md`. Details: `server/README.md`. |

How a message travels: the phone stores it first and sends it with its own id, so a retry saves nothing twice. Mirror, the one agent the user talks to, logs through typed tools and asks a specialist (training, food, sleep, focus) when it needs one. Every write returns a receipt with Undo. If something hurts, the tools store a limit that expires, and the plan is rebuilt around it.

Health values reach the model only while the user allows it. WHOOP support exists behind `FEATURE_WHOOP` and is off.

## Earlier versions: architecture

```
 iPhone app (SwiftUI)          Web app (React)
        |  HTTP + SSE                 |  WebSocket (Agents SDK)
        v                             v
 communicator (Node, laptop)    Home agent (Cloudflare Durable Object, one per user)
        |                             |
        |  voice: whisper.cpp         |  voice: Workers AI Whisper
        v                             v
 orchestrator agent  ---- hand_off / note_to_coach ---->  gym coach, nutrition coach
        |                                                         |
        +--------------------- coach tools -----------------------+
                                   |
                 model API tool calling, or MCP to the local Claude CLI
                                   |
                                   v
            SQLite journal + per-coach memory + day tasks + goal
```

The earlier versions are kept for reference:

| Folder | What it is |
|---|---|
| `communicator/` | Version 1, runs on a laptop. A Node.js server that stores messages, transcribes voice locally with whisper.cpp, and runs the unmodified `claude` CLI inside one folder per coach (`CLAUDE.md` instructions plus a `memory/` folder). Streams each step back over Server-Sent Events. Its iPhone client is in the git history of `ios/`. |
| `app/` | Version 2, a web app and a Cloudflare Worker. One `Home` agent per user (Cloudflare Agents SDK on a Durable Object) holds the journal, chat, coach memory and settings in its own SQLite. Coaches run through the Vercel AI SDK on any provider, or locally on the Claude Code CLI over MCP. |

### How one message flows (app/)
1. The client calls `sendMessage` on the user's `Home` agent. Photos and voice notes go to R2.
2. Voice is transcribed with Whisper (Workers AI).
3. The orchestrator runs with its prompt, the user's facts, the journal schema and today's context. It logs everything it can see (meals with estimated macros, sets, weight, mood) through tools and calls `hand_off` when coaches should react.
4. The gym and nutrition coaches run on the handed-off data, update their memory notes, set the day's tasks and may leave each other a note (for example, nutrition tells gym about an over-plan day, and gym adds a short easy cardio block).
5. Each tool call becomes a live step in the chat ("Meal logged"), marked done only when the write actually succeeded.
6. Scheduled jobs on the agent run the morning plan, the WHOOP sync and the memory search index.

<p align="center"><img src="docs/screenshots/calendar.png" width="280" alt="Calendar: each day is green when the coaches closed every task as done, red when one was missed"></p>

### Coach tools
Defined once in `app/src/server/coaches/tools.ts` with Zod schemas. Writes are limited to journal tables and to the coach's own memory.

| Tool | Who | What it does |
|---|---|---|
| `query_journal` | all | One read-only `SELECT`/`WITH` on the journal, up to 200 rows. |
| `write_journal` | all | One `INSERT`/`UPDATE`/`DELETE` on an allow-listed journal table. |
| `search_memory` | all | Semantic search over diary, meals, chat and coach notes (bge-m3 embeddings). |
| `read_memory` | all | Read any coach's or the shared memory notes. |
| `mark_task` | all | Mark one of the user's day tasks done or missed, with a reason. |
| `hand_off`, `set_goal`, `set_summary` | orchestrator | Wake coaches, save a goal from a photo, set the one-line day summary. |
| `write_memory`, `set_day_tasks`, `note_to_coach` | gym, nutrition | Own memory notes, the 1 to 3 daily tasks, coach-to-coach notes. |

SQL from the model is checked before it runs: a single statement only, reads must start with `SELECT` or `WITH`, writes must target an allow-listed table.

### The MCP bridge
In production a coach runs through the AI SDK with a provider API key, and the tools above are passed as ordinary function tools. For local development the same tools are served over the Model Context Protocol, so a coach can run on the developer's own Claude Code subscription instead of API credits:

1. `runCoach` (`app/src/server/coaches/run.ts`) asks the `Home` agent to open a bridge run. The agent registers the run under a random id and returns a per-run MCP URL (`/agents/home/<user>/mcp/<run-id>`) protected by a bearer token.
2. On that URL `Home.bridgeMcp` (`app/src/server/home.ts`) builds an `McpServer` and registers every coach tool with its original description and Zod input schema, so both paths share one implementation.
3. `app/tools/claude-bridge.mjs` writes an MCP config with that URL and starts `claude -p` with `--strict-mcp-config`, only `mcp__app__*` tools allowed, and shell, file-write and web tools explicitly disallowed. Photos are written to a temporary folder that only `Read` can open.
4. Each MCP tool call updates the live step in the chat, exactly as in the API path. When the run ends the run id is removed and the MCP URL stops working.

### The Me / Body view
Computed straight from the journal, with no model calls: muscle load and recovery per muscle group (fatigue decays with a ~36 h time constant), strength trend per muscle from estimated one-rep max (Epley), calories and protein against plan, a smoothed weight trend with an ETA, a daily energy score from recovery, sleep, fatigue and fuel, and a 1, 3 and 6 month body forecast (adaptive expenditure, Forbes fat/lean split).

![Today on desktop: what shaped the plan (late bedtime, short sleep, a personal pattern), the energy score and vitals against the user's usual range](docs/screenshots/today-desktop.png)

## Stack
- **Agents:** Claude (Opus and Sonnet) by default; Vercel AI SDK for multi-provider tool calling; Model Context Protocol (`@modelcontextprotocol/server`); Claude Code CLI as a local agent runtime.
- **Backend:** TypeScript, Cloudflare Workers, Agents SDK on Durable Objects, SQLite, R2, Workers AI (Whisper, bge-m3 embeddings for RAG); Node.js 24 for the laptop communicator.
- **Clients:** React 19 + Vite; SwiftUI (iOS), generated with XcodeGen.
- **Speech:** whisper.cpp (local) or Workers AI Whisper.
- **Integrations:** WHOOP API v2 (OAuth, webhooks with HMAC check), Apple Health export.

## Run locally

### iPhone app and server (ios/, server/)
Requirements: macOS with Xcode 27, Node 24+, `brew install xcodegen`, and either a model API key or Claude Code installed and signed in. First set up `server/` as described in `server/README.md`, then:

```bash
cd server && npm run dev:bridge       # terminal 1
cd server && npm run dev              # terminal 2, http://127.0.0.1:8788
cd ios && xcodegen generate && open MirrorMode.xcodeproj
```

Debug builds offer "Continue on this Mac" instead of Sign in with Apple. Launch with `-demo` to look around with fictional data and no server. Release builds take the server address from `ios/Config/Release.xcconfig`; archiving fails while the placeholder is there.

### Web app and Worker (app/)
Requirements: Node 24+, and either a model API key or Claude Code installed and signed in.

```bash
cd app
npm install
cp .dev.vars.example .dev.vars        # fill in IMPORT_TOKEN and one model key
node tools/claude-bridge.mjs          # optional: run coaches on your local Claude Code CLI
npm run dev                           # http://localhost:5173
```

To look around without a model key, load the fictional demo data (five weeks of meals, workouts, sleep, day tasks and a coach chat) into a separate `demo` agent, then open `http://localhost:5173/?home=demo`:

```bash
node scripts/seed-demo.mjs            # needs npm run dev running; reads IMPORT_TOKEN from .dev.vars
```

The demo agent never runs coaches on its own, so it spends no model calls. The screenshots in this README come from it.

Voice notes and memory search use Workers AI, which runs on Cloudflare even in local dev: run `npx wrangler login` and uncomment the `ai` binding in `wrangler.jsonc`. Without it, typed chat and photos still work.

### Laptop communicator (communicator/)
Requirements: macOS, Node 24+, Claude Code signed in, `brew install whisper-cpp ffmpeg`, and the `ggml-large-v3-turbo.bin` speech model in `~/MirrorMode/models/`.

```bash
cd communicator && npm start          # creates ~/MirrorMode with a config.json and the coach folders
```

See `communicator/config.example.json` for every option. `python3 communicator/test/seed_demo.py` adds ten days of demo data; `communicator/tools/reset-test-data.sh` removes it.

### Checks
```bash
cd server && npm test && npm run typecheck
cd app && npm run typecheck && npm run build
cd communicator && npm run check
```

## Privacy
Personal data never lives in this repo. In version 1 everything (journal, coach memory, photos, audio, `ABOUT_ME.md`, `config.json`) stays in `~/MirrorMode` on the laptop; in the Cloudflare versions it lives in the user's own Durable Object and under their prefix in R2. A pre-commit hook in `.githooks/` blocks commits that contain private files (`ABOUT_ME.md`, `config.json`, databases, notes) or non-English text. Enable it with `git config core.hooksPath .githooks`.

## Not medical advice
The coaches are not doctors. Their prompts tell them to stop and send the user to a doctor when something looks unsafe.

## Third-party assets
- Body illustration and muscle masks: [js-rich-body-highlighter](https://github.com/crmapache/js-rich-body-highlighter), MIT. Licence text in `ios/MirrorMode/Resources/Body/` and `app/public/body/`.
- Righteous font: SIL Open Font License.

## License
MIT, see `LICENSE`.
