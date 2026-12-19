// Which model the agents run on. Keys are Worker secrets; any provider the AI SDK supports can be added here.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createXai } from "@ai-sdk/xai";
import type { LanguageModel } from "ai";
import type { Env } from "../env.ts";

const PROVIDERS = {
  anthropic: { title: "Anthropic (Claude)", key: "ANTHROPIC_API_KEY", make: (apiKey: string, m: string) => createAnthropic({ apiKey })(m) },
  openai: { title: "OpenAI", key: "OPENAI_API_KEY", make: (apiKey: string, m: string) => createOpenAI({ apiKey })(m) },
  xai: { title: "xAI", key: "XAI_API_KEY", make: (apiKey: string, m: string) => createXai({ apiKey })(m) },
  google: { title: "Google", key: "GOOGLE_API_KEY", make: (apiKey: string, m: string) => createGoogleGenerativeAI({ apiKey })(m) },
} as const;

const providerOf = (env: Env) => PROVIDERS[(env.MODEL_PROVIDER ?? "anthropic") as keyof typeof PROVIDERS] ?? PROVIDERS.anthropic;

/** Shown in the consent text, so the user knows who reads the messages. */
export const providerTitle = (env: Env) => providerOf(env).title;

let fake: (() => LanguageModel) | null = null;
/** Tests replace the model here, so everything around it stays the production path. */
export const useModelForTests = (make: (() => LanguageModel) | null) => { fake = make; };

export function languageModel(env: Env): LanguageModel {
  if (fake) return fake();
  const p = providerOf(env), key = env[p.key];
  if (!key) throw new Error(`${p.key} is not set`);
  return p.make(key, env.MODEL_NAME ?? "claude-sonnet-5-5");
}
