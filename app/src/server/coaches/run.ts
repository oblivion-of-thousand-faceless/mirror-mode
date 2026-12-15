// Runs one coach on one prompt: its instructions, knowledge and the user's facts as the system prompt, tools for everything it does.
import { generateText, isStepCount, type ModelMessage } from "ai";
import schema from "../core/schema.sql?raw";
import orchestratorPrompt from "./prompts/orchestrator.md?raw";
import gymPrompt from "./prompts/gym.md?raw";
import gymKnowledge from "./prompts/gym-knowledge.md?raw";
import foodPrompt from "./prompts/food.md?raw";
import foodKnowledge from "./prompts/food-knowledge.md?raw";
import { languageModel, type ModelChoice, type ModelEnv } from "./models.ts";
import { coachTools, describeTool, type CoachNote, type CoachSlug, type Handoff, type ToolHost } from "./tools.ts";

export const COACH_TITLES: Record<CoachSlug, string> = { orchestrator: "Orchestrator", gym: "Gym coach", food: "Nutrition coach" };

const PROMPTS: Record<CoachSlug, string> = {
  orchestrator: orchestratorPrompt,
  gym: `${gymPrompt}\n\n---\n\n${gymKnowledge}`,
  food: `${foodPrompt}\n\n---\n\n${foodKnowledge}`,
};

export type RunInput = {
  host: ToolHost;
  env: ModelEnv;
  model: ModelChoice;
  coach: CoachSlug;
  journalDate: string;
  context: string; // now, settings, goal: facts every run needs
  prompt: string;
  images?: { data: Uint8Array; mediaType: string; key: string }[];
  /** Called when a tool starts; may return a callback that marks the step done or failed by the tool's result. */
  onStep?: (label: string) => ((ok: boolean) => void) | void;
  /** Local development: run on the developer's Claude subscription through tools/claude-bridge.mjs instead of an API key. */
  bridge?: BridgeHost;
};

/** The agent side of the bridge: exposes this run's tools over MCP for the CLI to call. */
export type BridgeHost = {
  url: string;
  open(run: { coach: CoachSlug; journalDate: string; out: RunOutput; onStep?: (label: string) => ((ok: boolean) => void) | void }): { mcpUrl: string; token: string; close(): void };
};
export type RunOutput = { handoff: Handoff | null; notes: CoachNote[]; wrote: Set<string> };

export type RunResult = { text: string; handoff: Handoff | null; notes: CoachNote[]; wrote: Set<string> };

export async function runCoach(i: RunInput): Promise<RunResult> {
  const about = i.host.memoryRead("shared", "ABOUT_ME.md") ?? "";
  const out: RunOutput = { handoff: null, notes: [], wrote: new Set<string>() };
  const system = [
    PROMPTS[i.coach],
    `## ABOUT_ME\n${about}`,
    `## Journal schema (SQLite)\n${schema}`,
    `## Context\n${i.context}`,
  ].join("\n\n---\n\n");
  if (i.bridge) {
    const run = i.bridge.open({ coach: i.coach, journalDate: i.journalDate, out, onStep: i.onStep });
    try {
      const images = (i.images ?? []).map((img) => ({ key: img.key, mediaType: img.mediaType, data: btoa(Array.from(img.data, (b) => String.fromCharCode(b)).join("")) }));
      const res = await fetch(`${i.bridge.url}/run`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(7 * 60_000),
        body: JSON.stringify({ system, prompt: i.prompt, images, mcpUrl: run.mcpUrl, token: run.token }),
      });
      const j = (await res.json()) as { text: string; isError: boolean };
      if (j.isError) throw new Error(j.text);
      return { text: j.text, ...out };
    } finally {
      run.close();
    }
  }
  const content: Exclude<ModelMessage["content"], string> = [{ type: "text", text: i.prompt }];
  for (const img of i.images ?? []) {
    content.push({ type: "text", text: `Photo key: ${img.key}` });
    content.push({ type: "file", mediaType: img.mediaType, data: img.data });
  }
  const res = await generateText({
    model: languageModel(i.model, i.env),
    system,
    messages: [{ role: "user", content } as ModelMessage],
    tools: coachTools(i.host, i.coach, i.journalDate, out),
    stopWhen: isStepCount(16),
    onToolExecutionStart: ({ toolCall }) => {
      const label = describeTool(toolCall.toolName, toolCall.input);
      if (label) i.onStep?.(label);
    },
  });
  return { text: res.text.trim(), ...out };
}
