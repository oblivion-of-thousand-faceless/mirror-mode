// Which model a coach runs on. The owner's keys are Worker secrets; any provider the AI SDK supports can be added here.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createXai } from "@ai-sdk/xai";
import type { LanguageModel } from "ai";

export type Provider = "anthropic" | "openai" | "xai" | "google";
export type ModelChoice = { provider: Provider; model: string };

export const defaultModel: ModelChoice = { provider: "anthropic", model: "claude-sonnet-5-5" };

export type ModelEnv = { ANTHROPIC_API_KEY?: string; OPENAI_API_KEY?: string; XAI_API_KEY?: string; GOOGLE_API_KEY?: string };

/** Builds the model with the key for its provider. Throws a plain message when the key is missing. */
export function languageModel(choice: ModelChoice, env: ModelEnv): LanguageModel {
  const need = (key: string | undefined, name: string) => {
    if (!key) throw new Error(`No ${name} key yet: add it to the app's secrets.`);
    return key;
  };
  switch (choice.provider) {
    case "anthropic": return createAnthropic({ apiKey: need(env.ANTHROPIC_API_KEY, "Claude") })(choice.model);
    case "openai": return createOpenAI({ apiKey: need(env.OPENAI_API_KEY, "OpenAI") })(choice.model);
    case "xai": return createXai({ apiKey: need(env.XAI_API_KEY, "xAI") })(choice.model);
    case "google": return createGoogleGenerativeAI({ apiKey: need(env.GOOGLE_API_KEY, "Google") })(choice.model);
  }
}
