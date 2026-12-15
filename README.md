# Mirror Mode

A personal health coach built as a small multi-agent system. You talk to it the way you would text a friend: a voice note, a photo of lunch, a picture of the scale. An orchestrator agent reads it, logs meals, sets, weight and mood into a SQLite journal, and hands the new data to specialist coach agents (gym and nutrition). Each coach keeps its own memory, plans the next day and leaves notes for the other coaches. The app shows only the result: today's state, the coaches' tasks and a body map.

<p align="center">
  <img src="docs/screenshots/coach-chat.png" width="250" alt="Coach chat: the user reports meals and a workout, each tool call shows as a checked step such as Meal logged, and the gym and nutrition coaches reply">
  <img src="docs/screenshots/today.png" width="250" alt="Today: the coaches' decision for the day and three day tasks, two of them ticked off">
  <img src="docs/screenshots/body.png" width="250" alt="Body: weight trend toward the goal and a muscle map tinted by strength trend">
</p>
<p align="center"><sub>Web app on a phone-size screen: coach chat with live tool steps, today's plan from the coaches, body progress. All data in the screenshots is fictional demo data.</sub></p>

The point of the project is the agent architecture: one router agent, specialist agents with private memory, a narrow and checked tool surface, and the same tools served both to a model API (tool calling) and to the Claude Code CLI (over MCP).

## Architecture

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

There are two generations in this repo:

| Folder | What it is |
|---|---|
| `ios/` | SwiftUI iPhone app: chat with voice notes, photos, live processing steps, `/gym` and `/food` slash commands, and a "Me" tab with a tinted muscle map. Talks to the communicator. |
| `communicator/` | Version 1, runs on a laptop. A Node.js server that stores messages, transcribes voice locally with whisper.cpp, and runs the unmodified `claude` CLI inside one folder per coach (`CLAUDE.md` instructions plus a `memory/` folder). Streams each step back to the app over Server-Sent Events. |
| `app/` | Version 2, a web app and a Cloudflare Worker. One `Home` agent per user (Cloudflare Agents SDK on a Durable Object) holds the journal, chat, coach memory and settings in its own SQLite. Coaches run through the Vercel AI SDK on any provider (Anthropic, OpenAI, xAI, Google), or locally on the Claude Code CLI over MCP. |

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

### Laptop communicator and iPhone app (communicator/, ios/)
Requirements: macOS with Xcode, Node 24+, Claude Code signed in, `brew install whisper-cpp ffmpeg xcodegen`, and the `ggml-large-v3-turbo.bin` speech model in `~/MirrorMode/models/`.

```bash
cd communicator && npm start          # creates ~/MirrorMode with a config.json and the coach folders
cd ios && xcodegen generate && open MirrorMode.xcodeproj
```

In the app, tap the `mirror_mode` wordmark and enter the laptop address (`http://127.0.0.1:8787` from the simulator) and the token from `~/MirrorMode/config.json`. See `communicator/config.example.json` for every option.

`python3 communicator/test/seed_demo.py` adds ten days of demo data; `communicator/tools/reset-test-data.sh` removes it.

### Checks
```bash
cd app && npm run typecheck && npm run build
cd communicator && npm run check
```

## Privacy
Personal data never lives in this repo. In version 1 everything (journal, coach memory, photos, audio, `ABOUT_ME.md`, `config.json`) stays in `~/MirrorMode` on the laptop; in version 2 it lives in the user's own Durable Object and R2 bucket. A pre-commit hook in `.githooks/` blocks commits that contain private files (`ABOUT_ME.md`, `config.json`, databases, notes) or non-English text. Enable it with `git config core.hooksPath .githooks`.

## Not medical advice
The coaches are not doctors. Their prompts tell them to stop and send the user to a doctor when something looks unsafe.

## Third-party assets
- Body illustration and muscle masks: [js-rich-body-highlighter](https://github.com/crmapache/js-rich-body-highlighter), MIT. Licence text in `ios/MirrorMode/Resources/Body/` and `app/public/body/`.
- Righteous font: SIL Open Font License.

## License
MIT, see `LICENSE`.
