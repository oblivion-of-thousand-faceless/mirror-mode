// Turns a voice note into words: Workers AI in production, a local Whisper behind the bridge in development.
import type { Env } from "./env.ts";
import { withDeadline } from "./limits.ts";

const LIMIT = 90_000;
const local = (env: Env) => env.DEV_AUTH === "1" && Boolean(env.CLAUDE_BRIDGE_URL);

/** Shown before consent, so the user knows who hears the recordings. */
export const speechProvider = (env: Env) => (local(env) ? "Whisper on the developer's computer" : "Cloudflare (Workers AI)");

export const transcribe = (env: Env, audio: Uint8Array, mime: string, signal: AbortSignal) => withDeadline(signal, LIMIT, (limit) => hear(env, audio, mime, limit));

async function hear(env: Env, audio: Uint8Array, mime: string, limit: AbortSignal): Promise<string> {
  if (local(env)) {
    const res = await fetch(`${env.CLAUDE_BRIDGE_URL}/transcribe`, { method: "POST", signal: limit, body: audio, headers: { "content-type": mime, authorization: `Bearer ${env.BRIDGE_TOKEN ?? ""}` } });
    if (!res.ok) throw new Error(`bridge transcription ${res.status}`);
    return ((await res.json()) as { text: string }).text.trim();
  }
  if (!env.AI) throw new Error("no speech model");
  let bin = "";
  for (let i = 0; i < audio.length; i += 0x8000) bin += String.fromCharCode(...audio.subarray(i, i + 0x8000));
  const run = env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: btoa(bin) }) as Promise<{ text?: string }>;
  // The binding takes no signal, so only the wait is limited.
  const timeout = new Promise<never>((_, no) => limit.addEventListener("abort", () => no(new Error("transcription timeout"))));
  return (await Promise.race([run, timeout])).text?.trim() ?? "";
}
