// Local development only: runs coaches on the developer's own Claude subscription through the unmodified Claude Code CLI,
// so testing on a laptop doesn't spend API credits. The deployed app uses an API key instead and never calls this.
//
// The local Worker POSTs { system, prompt, images, mcpUrl, token, model } to /run. The bridge writes the photos to a
// temporary folder, starts `claude -p` with the app's tools as an MCP server, and returns the final text.
// Usage: node tools/claude-bridge.mjs   (listens on 127.0.0.1:8791)
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = Number(process.env.BRIDGE_PORT ?? 8791);
const CLAUDE = process.env.CLAUDE_BIN ?? "claude";
const TIMEOUT_MS = 6 * 60 * 1000;

function run({ system, prompt, images = [], mcpUrl, token, model = "sonnet" }) {
  const dir = mkdtempSync(join(tmpdir(), "mm-coach-"));
  const files = images.map((img, i) => {
    const path = join(dir, `photo-${i + 1}.${img.mediaType.split("/")[1] ?? "jpg"}`);
    writeFileSync(path, Buffer.from(img.data, "base64"));
    return { path, key: img.key };
  });
  const mcpConfig = join(dir, "mcp.json");
  writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { app: { type: "http", url: mcpUrl, headers: { authorization: `Bearer ${token}` } } } }));
  const systemFile = join(dir, "system.md");
  writeFileSync(systemFile, `${system}\n\n---\n\nYou act only through the app's tools (mcp__app__*). Read is allowed only for the photo files listed in the message.`);
  const text = files.length
    ? `${prompt}\n\nPhotos (open each with Read; use the key when a tool asks for a photo key):\n${files.map((f) => `- key ${f.key}: ${f.path}`).join("\n")}`
    : prompt;
  const args = [
    "-p", text, "--output-format", "json", "--model", model,
    "--system-prompt-file", systemFile,
    "--mcp-config", mcpConfig, "--strict-mcp-config",
    "--allowedTools", "mcp__app__*", ...(files.length ? [`Read(${dir}/**)`] : []),
    "--disallowedTools", "Bash", "Write", "Edit", "WebFetch", "WebSearch", "Task", "Glob", "Grep",
  ];
  return new Promise((ok) => {
    const child = spawn(CLAUDE, args, { cwd: dir, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      try {
        const j = JSON.parse(out);
        ok({ text: String(j.result ?? "").trim(), isError: Boolean(j.is_error) });
      } catch {
        ok({ text: `Claude CLI failed (exit ${code}): ${(err || out).slice(0, 300)}`, isError: true });
      }
    });
  });
}

createServer(async (req, res) => {
  if (req.method !== "POST" || req.url !== "/run") return res.writeHead(404).end();
  let body = "";
  for await (const chunk of req) body += chunk;
  const started = Date.now();
  const result = await run(JSON.parse(body));
  console.log(`${new Date().toISOString().slice(11, 19)} run ${result.isError ? "ERROR" : "ok"} ${Math.round((Date.now() - started) / 1000)} s`);
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
}).listen(PORT, "127.0.0.1", () => console.log(`READY claude bridge on 127.0.0.1:${PORT}`));
