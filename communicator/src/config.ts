import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type Config = {
  port: number;
  host: string;
  token: string;
  timezone: string;
  models: { orchestrator: string; coach: string };
  claudeBin: string;
  whisperBin: string;
  whisperModel: string;
  ffmpegBin: string;
  runTimeoutMs: number;
  /** How agents refer to the person in prompts. */
  userName: string;
  /** Hint words for speech recognition (names, gym and food terms, any language). */
  whisperPrompt: string;
  /** Daily nutrition plan the week balance is measured against. */
  plan: { kcal: number; proteinG: number };
  /** Optional: weight at the start, and a target used until a goal photo sets one. */
  startWeight?: number;
  targetWeight?: number;
  /** Used for the body model and BMI fallback. */
  heightCm: number;
  age: number;
  /** Local time for the morning brief, HH:MM. */
  morningTime: string;
  /** WHOOP API credentials; the importer stays off until these exist. */
  whoop?: { clientId: string; clientSecret: string; refreshToken?: string; redirectUri: string };
};

export const HOME = process.env.MIRROR_HOME ?? join(homedir(), "MirrorMode");

export const paths = {
  home: HOME,
  config: join(HOME, "config.json"),
  data: join(HOME, "data"),
  commDb: join(HOME, "data", "communicator.sqlite"),
  journalDb: join(HOME, "data", "mirror.sqlite"),
  inbox: join(HOME, "inbox"),
  outbox: join(HOME, "outbox"),
  coaches: join(HOME, "coaches"),
  shared: join(HOME, "shared"),
  logs: join(HOME, "logs"),
};

for (const dir of [paths.data, paths.inbox, paths.outbox, paths.coaches, paths.shared, paths.logs]) {
  mkdirSync(dir, { recursive: true });
}

const defaults = (): Config => ({
  port: 8787,
  host: "0.0.0.0",
  token: randomBytes(24).toString("base64url"),
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  models: { orchestrator: "opus", coach: "sonnet" },
  claudeBin: join(homedir(), ".local", "bin", "claude"),
  whisperBin: "/opt/homebrew/bin/whisper-cli",
  whisperModel: join(HOME, "models", "ggml-large-v3-turbo.bin"),
  ffmpegBin: "/opt/homebrew/bin/ffmpeg",
  runTimeoutMs: 8 * 60 * 1000,
  userName: "the user",
  whisperPrompt: "Gym, bench press, kcal, protein, WHOOP.",
  plan: { kcal: 2000, proteinG: 150 },
  heightCm: 180,
  age: 30,
  morningTime: "07:30",
});

export function loadConfig(): Config {
  mkdirSync(HOME, { recursive: true });
  if (!existsSync(paths.config)) {
    writeFileSync(paths.config, JSON.stringify(defaults(), null, 2));
  }
  const stored = JSON.parse(readFileSync(paths.config, "utf8"));
  return { ...defaults(), ...stored, models: { ...defaults().models, ...stored.models }, plan: { ...defaults().plan, ...stored.plan } };
}
