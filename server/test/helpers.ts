// Talks to the Worker over its public API and replaces only the language model, so the rest is the production path.
import { env as testEnv, runInDurableObject } from "cloudflare:test";
import { MockLanguageModelV4 } from "ai/test";
import { useModelForTests } from "../src/agents/models.ts";
import type { Env } from "../src/env.ts";
import worker from "../src/index.ts";

export const env = testEnv as unknown as Env;
type Step = { text?: string; tools?: { name: string; input: unknown }[]; fail?: string; hang?: boolean };
type Script = Step | ((prompt: string) => Step | Promise<Step>);

/** What each agent answers next, and what it was told. */
export const ai = { mirror: [] as Script[], planner: [] as Script[], specialist: [] as Script[], prompts: [] as { who: string; text: string; results: string }[] };
export const okPlan = (items?: object[]): Step => ({ tools: [{ name: "publish_plan", input: {
  headline: "One good session and one finished page", reason: "You like short mornings.",
  items: items ?? [{ area: "focus", title: "Finish the draft", isMain: true, when: null }, { area: "training", title: "Easy climbing", target: "45 min", isMain: false, when: null }],
} }] });

export function resetAi() {
  ai.mirror = []; ai.planner = []; ai.specialist = []; ai.prompts = [];
  useModelForTests(() => new MockLanguageModelV4({
    doGenerate: async (o) => {
      const system = JSON.stringify(o.prompt.filter((m) => m.role === "system"));
      const who = system.includes("You plan one day") ? "planner" : system.includes("You advise Mirror") ? "specialist" : "mirror";
      const text = o.prompt.filter((m) => m.role === "user").flatMap((m) => m.content).map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n");
      const results = JSON.stringify(o.prompt.filter((m) => m.role === "tool"));
      ai.prompts.push({ who, text, results });
      // After the script runs out the planner publishes once and then stops, and the others just talk.
      const next = ai[who].shift() ?? (who === "planner" && results === "[]" ? okPlan() : { text: "Got it." });
      const step = typeof next === "function" ? await next(text) : next;
      if (step.hang) await new Promise((_, no) => o.abortSignal?.addEventListener("abort", () => no(new Error("aborted"))));
      if (step.fail) throw new Error(step.fail);
      return {
        content: [...(step.text ? [{ type: "text" as const, text: step.text }] : []), ...(step.tools ?? []).map((t) => ({ type: "tool-call" as const, toolCallId: crypto.randomUUID(), toolName: t.name, input: JSON.stringify(t.input) }))],
        finishReason: { unified: step.tools ? ("tool-calls" as const) : ("stop" as const), raw: undefined }, warnings: [],
        usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } },
      };
    },
  }));
}

export type Api = Awaited<ReturnType<typeof signIn>>;
export async function call(token: string | null, method: string, path: string, body?: unknown, o: { origin?: string; env?: Env; headers?: Record<string, string> } = {}) {
  const res = await worker.fetch!(new Request(`${o.origin ?? "http://localhost:8788"}${path}`, {
    method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json", ...o.headers },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  }) as any, o.env ?? env);
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, headers: res.headers, body: type.includes("json") ? ((await res.json()) as any) : await res.arrayBuffer() };
}

let n = 0;
export async function signIn(name = `user${++n}x${Math.random().toString(36).slice(2, 8)}`, o: { consent?: boolean; timezone?: string } = {}) {
  const s = (await call(null, "POST", "/v1/auth/dev", { name })).body as { token: string; userId: string; isNew: boolean };
  const api = {
    ...s, name,
    get: async (path: string) => (await call(s.token, "GET", path)).body,
    req: (method: string, path: string, body?: unknown) => call(s.token, method, path, body),
    stub: () => env.PERSON.getByName(s.userId),
    /** Sends a message and waits for the reply to settle. */
    say: async (text: string, extra: object = {}) => {
      const id = crypto.randomUUID();
      const r = await call(s.token, "POST", "/v1/messages", { id, text, ...extra });
      if (r.status !== 202) throw new Error(`send ${r.status} ${JSON.stringify(r.body)}`);
      return { id, reply: await api.reply(id) };
    },
    reply: async (id: string) => until(async () => {
      const m = (await api.get("/v1/messages?limit=100")).messages.find((x: any) => x.replyTo === id);
      return m && m.status !== "working" ? m : null;
    }),
    planned: () => until(async () => { if ((await api.jobs()) !== 0) return null; const t = await api.get("/v1/today"); return t.planState !== "planning" ? t : null; }),
    jobs: async () => { return (await inside(api, (_, st) => st.storage.sql.exec("SELECT COUNT(*) AS n FROM jobs WHERE run_at < ?", Date.now() + 1000).one().n)) as number; },
  };
  if (o.consent !== false) await api.req("PUT", "/v1/consent", { version: 1, accepted: true, healthToAi: true });
  if (o.timezone) await api.req("PATCH", "/v1/me", { timezone: o.timezone });
  return api;
}

/** Looks into or stages a person's storage. The cast avoids the test library's circular RPC types. */
export const inside = (u: { stub(): unknown }, f: (person: any, state: any) => unknown): Promise<any> => (runInDurableObject as any)(u.stub(), f);
/** Holds a model call back. It polls, because a promise cannot be resolved across two Durable Objects. */
export const gate = () => {
  const g = { reached: false, open: false, wait: async () => { g.reached = true; while (!g.open) await new Promise((r) => setTimeout(r, 10)); } };
  return g;
};

export async function until<T>(f: () => Promise<T | null | undefined | false>, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 15));
  }
}
export const today = () => { const d = new Date(Date.now() - 4 * 3_600_000); return d.toISOString().slice(0, 10); }; // UTC users: the day ends at 04:00
export const plus = (d: string, k: number) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 864e5).toISOString().slice(0, 10);
export const tool = (name: string, input: unknown): Step => ({ tools: [{ name, input }] });
/** Finishes onboarding and waits for the first plans. */
export async function onboard(u: Api) {
  ai.mirror.push(tool("finish_onboarding", {}), { text: "Your first plan is on its way." });
  await u.say("that's me, let's start");
  await u.planned();
}
export const tiny = btoa("\xff\xd8\xff\xe0tiny jpeg for tests");
