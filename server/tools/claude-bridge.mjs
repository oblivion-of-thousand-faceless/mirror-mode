// Local development only: runs the agents on the developer's own Claude subscription through the unmodified Claude Code CLI,
// so testing on a laptop spends no API credits. The deployed server uses an API key and never calls this.
//
// The local Worker POSTs { system, prompt, images, mcpUrl, token, model } to /run. The bridge writes the photos to a
// temporary folder, starts `claude -p` with the app's tools as an MCP server, and returns the final text.
// POST /transcribe takes a voice note and returns { text } from a local whisper.cpp. It needs WHISPER_MODEL in .dev.vars.
// Usage: npm run dev:bridge   (listens on 127.0.0.1:8792)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.BRIDGE_PORT ?? 8792);
const CLAUDE = process.env.CLAUDE_BIN ?? "claude";
const SECRET = process.env.BRIDGE_TOKEN;
const TIMEOUT_MS = 4.5 * 60_000; // a little longer than the Worker waits, as a safety net
const MAX_BODY = 20 * 1024 * 1024;
if (!SECRET) {
  console.error("BRIDGE_TOKEN is missing. Set it in server/.dev.vars.");
  process.exit(1);
}

function run({ system, prompt, images = [], mcpUrl, token, model = "sonnet" }, onGone) {
  const dir = mkdtempSync(join(tmpdir(), "mm-agent-"));
  const files = images.map((img, i) => {
    const ext = { "image/png": "png", "image/webp": "webp" }[img.mediaType] ?? "jpg";
    const path = join(dir, `photo-${i + 1}.${ext}`);
    writeFileSync(path, Buffer.from(img.data, "base64"));
    return { path, key: img.key };
  });
  const mcpConfig = join(dir, "mcp.json"), systemFile = join(dir, "system.md");
  writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { app: { type: "http", url: mcpUrl, headers: { authorization: `Bearer ${token}` } } } }), { mode: 0o600 });
  writeFileSync(systemFile, `${system}\n\n---\n\nYou act only through the app's tools (mcp__app__*). Read is allowed only for the photo files listed in the message.`);
  const text = files.length ? `${prompt}\n\nPhotos (open each with Read; use the key when a tool asks for a photo key):\n${files.map((f) => `- key ${f.key}: ${f.path}`).join("\n")}` : prompt;
  const args = [
    "-p", "--output-format", "json", "--model", model, "--system-prompt-file", systemFile, "--mcp-config", mcpConfig, "--strict-mcp-config",
    "--allowedTools", "mcp__app__*", ...(files.length ? [`Read(${dir}/**)`] : []),
    "--disallowedTools", "Bash", "Write", "Edit", "WebFetch", "WebSearch", "Task", "Glob", "Grep",
  ];
  return new Promise((done) => {
    // The prompt goes in through stdin: user text must never be readable as a command line flag.
    const child = spawn(CLAUDE, args, { cwd: dir, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "", settled = false;
    const finish = (r) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      done(r);
    };
    const timer = setTimeout(() => child.kill("SIGTERM"), TIMEOUT_MS);
    onGone(() => child.kill("SIGTERM")); // the Worker gave up, so the run must stop too
    child.stdin.on("error", () => {});
    child.stdin.end(text);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => finish({ text: `Claude CLI did not start: ${e.message}`, isError: true }));
    child.on("close", (code) => {
      try {
        const j = JSON.parse(out);
        finish({ text: String(j.result ?? "").trim(), isError: Boolean(j.is_error) });
      } catch {
        finish({ text: `Claude CLI failed (exit ${code}): ${(err || out).slice(0, 300)}`, isError: true });
      }
    });
  });
}

/** Runs a program with a time limit and gives back what it printed. */
function exec(bin, args, ms) {
  return new Promise((ok, no) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), ms);
    child.stdout.on("data", (d) => (out += d));
    child.on("error", (e) => { clearTimeout(timer); no(e); });
    child.on("close", (code) => { clearTimeout(timer); code === 0 ? ok(out) : no(new Error(`${bin} exit ${code}`)); });
  });
}

async function transcribe(audio) {
  if (!process.env.WHISPER_MODEL) throw new Error("WHISPER_MODEL is not set");
  const dir = mkdtempSync(join(tmpdir(), "mm-voice-"));
  try {
    const source = join(dir, "note"), wav = join(dir, "note.wav");
    writeFileSync(source, audio);
    // whisper.cpp wants 16 kHz mono.
    await exec(process.env.FFMPEG_BIN ?? "ffmpeg", ["-nostdin", "-loglevel", "error", "-y", "-i", source, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav], 20_000);
    const out = await exec(process.env.WHISPER_BIN ?? "whisper-cli", ["-m", process.env.WHISPER_MODEL, "-l", "auto", "-nt", "-np", "-f", wav], 80_000);
    return out.replace(/\[BLANK_AUDIO\]/g, "").replace(/\s+/g, " ").trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

createServer(async (req, res) => {
  const send = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  const speech = req.url === "/transcribe";
  if (req.method !== "POST" || (!speech && req.url !== "/run")) return send(404, { error: "not found" });
  // Without this any page open in a browser could start runs on this machine.
  if (req.headers.authorization !== `Bearer ${SECRET}` || !String(req.headers["content-type"]).startsWith(speech ? "audio/" : "application/json")) return send(401, { error: "unauthorized" });
  try {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) return send(413, { error: "too large" });
      chunks.push(c);
    }
    const started = Date.now();
    if (speech) {
      try {
        const text = await transcribe(Buffer.concat(chunks));
        console.log(`${new Date().toISOString().slice(11, 19)} transcribed in ${Math.round((Date.now() - started) / 1000)} s`);
        return send(200, { text });
      } catch (e) {
        console.log(`transcription ERROR ${e.message}`);
        return send(500, { error: "transcription failed" });
      }
    }
    const result = await run(JSON.parse(Buffer.concat(chunks).toString("utf8")), (stop) => res.on("close", () => { if (!res.writableEnded) stop(); }));
    console.log(`${new Date().toISOString().slice(11, 19)} run ${result.isError ? "ERROR" : "ok"} ${Math.round((Date.now() - started) / 1000)} s`);
    if (!res.destroyed) send(200, result);
  } catch {
    if (!res.headersSent) send(400, { error: "bad request" });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`READY claude bridge on 127.0.0.1:${PORT}`));
