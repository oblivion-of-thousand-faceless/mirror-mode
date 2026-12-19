# Mirror Mode server

The backend of the iPhone app in `../ios`. A Cloudflare Worker in front of one Durable Object per person. The contract is `../docs/API.md`.

```
phone -> Worker (src/index.ts)    checks the session, body size and flags
           -> Account (DO)        who may come in: epoch, sign-out, deletion
           -> Person (DO)         SQLite journal, chat, plans, jobs, agents
           -> R2                  photos and voice notes under the owner's prefix
```

## Run it locally

```sh
cd server
npm install
cp .dev.vars.example .dev.vars        # fill SESSION_SECRET and BRIDGE_TOKEN with random values
npm run dev:bridge                    # terminal 1: agents run on your own Claude Code CLI (port 8792)
npm run dev                           # terminal 2: http://127.0.0.1:8788, data in .state/
npm run seed                          # optional: the fictional user "demo" with 30 days of data
npm run seed -- --contract            # rewrites contract/*.json from a throwaway user
```

With an API key instead of the bridge, leave `CLAUDE_BRIDGE_URL` empty and set `ANTHROPIC_API_KEY` (or change `MODEL_PROVIDER` and `MODEL_NAME`).

Voice notes are transcribed by Workers AI, which always runs on Cloudflare. `npm run dev` is fully local and answers a voice note with a clear error; `npm run dev:voice` connects to Workers AI and needs `wrangler login` and a registered workers.dev subdomain.

`npm test` runs everything against the real Workers runtime with a scripted model. `npm run typecheck` checks the types.

## How it works

- **One voice.** `agents/prompts.ts` has Mirror, onboarding, the planner and the specialists' frame. Specialists are data in `agents/registry.ts`; Mirror reaches them through `ask_specialist`.
- **Typed tools, no SQL.** `agents/tools.ts` checks every argument. `journal.ts` writes the change, what was there before and the receipt in one transaction, keyed by message and content, so a repeated run saves nothing twice. Undo restores the earlier version and refuses when something was edited later.
- **Detached work.** A message or a plan is a row in `jobs`. The run lives outside the request and the alarm, has a time limit, and is marked as failed if the object restarts. The phone repeats a failed message with the same id.
- **One plan a day.** At most four items, one main. Finished items and constraints survive every replan. A draft made before the user changed something is refused, and a plan the user shaped is not overwritten.
- **Honest numbers.** Screens are computed in `core/` without a model. Missing data is null. Energy needs two real inputs.
- **Health data** reaches the agents only while the user allows it (`healthToAi`). Screens show it either way.
- **WHOOP** is behind `FEATURE_WHOOP` and off. Do not switch it on without WHOOP's written permission.

## Development-only routes

`POST /v1/auth/dev`, `POST /dev/import` and `/dev/mcp/*` need `DEV_AUTH=1` and a localhost address. Never set `DEV_AUTH` or `CLAUDE_BRIDGE_URL` in production.

## Before the first deploy

Create the R2 bucket `mirror-mode-media`, then set the secrets with `wrangler secret put`: `SESSION_SECRET` (at least 32 characters) and the model key. Set `APPLE_AUDIENCE` to the app's bundle id.
