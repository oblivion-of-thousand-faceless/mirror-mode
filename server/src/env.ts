import type { Account } from "./account.ts";
import type { Person } from "./person.ts";

export type Env = {
  ACCOUNT: DurableObjectNamespace<Account>;
  PERSON: DurableObjectNamespace<Person>;
  MEDIA: R2Bucket;
  AI?: Ai;
  SESSION_SECRET?: string;
  APPLE_AUDIENCE: string;
  FEATURE_WHOOP?: string;
  DEV_AUTH?: string;
  CLAUDE_BRIDGE_URL?: string;
  BRIDGE_TOKEN?: string;
  APP_ORIGIN?: string;
  MODEL_PROVIDER?: string;
  MODEL_NAME?: string;
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  XAI_API_KEY?: string;
  GOOGLE_API_KEY?: string;
  WHOOP_CLIENT_ID?: string;
  WHOOP_CLIENT_SECRET?: string;
};

/** Development routes need the flag and a local address, so a flag set by mistake in production still opens nothing. */
export function isLocal(url: URL) {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
}
export const devAllowed = (env: Env, url: URL) => env.DEV_AUTH === "1" && isLocal(url);
export const whoopOn = (env: Env) => env.FEATURE_WHOOP === "1";
