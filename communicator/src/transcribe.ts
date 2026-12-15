import { execFile } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { promisify } from "node:util";
import type { Config } from "./config.ts";

const run = promisify(execFile);

// Voice note → text with whisper.cpp on this laptop. Ukrainian and English, language auto-detected.
export async function transcribe(cfg: Config, audioPath: string): Promise<{ text: string; durationSec: number }> {
  const wav = `${audioPath}.16k.wav`;
  await run(cfg.ffmpegBin, ["-y", "-loglevel", "error", "-i", audioPath, "-ar", "16000", "-ac", "1", wav], { timeout: 60_000 });
  const probe = await run(cfg.ffmpegBin, ["-i", wav, "-f", "null", "-"], { timeout: 30_000 }).catch((e) => e);
  const m = /time=(\d+):(\d+):(\d+\.\d+)/.exec(String(probe.stderr ?? ""));
  const durationSec = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
  const outBase = `${audioPath}.transcript`;
  await run(
    cfg.whisperBin,
    ["-m", cfg.whisperModel, "-f", wav, "-l", "auto", "-otxt", "-of", outBase, "-np", "--prompt", cfg.whisperPrompt],
    { timeout: 180_000 },
  );
  const text = readFileSync(`${outBase}.txt`, "utf8").replace(/\s+/g, " ").trim();
  rmSync(wav, { force: true });
  return { text, durationSec: Math.round(durationSec) };
}
