// Mirror_Mode communicator: the phone talks to this, this talks to the user's own `claude`.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { resolve } from "node:path";
import { loadConfig, paths } from "./config.ts";
import { installHome, listCoaches } from "./home.ts";
import { lastMessages, listMessages, markInterruptedAsError, type Message } from "./db.ts";
import { accept, bus, type Incoming } from "./pipeline.ts";
import { buildProfile } from "./profile.ts";
import { ingestAppleHealth, syncWhoop, whoopCallback, whoopLoginUrl } from "./health.ts";
import { checkOutlook, morningBrief, startJobs } from "./jobs.ts";

const cfg = loadConfig();
installHome();
markInterruptedAsError();

const MAX_BODY = 60 * 1024 * 1024;

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function authed(req: IncomingMessage, url: URL) {
  const h = req.headers.authorization ?? "";
  return h === `Bearer ${cfg.token}` || url.searchParams.get("token") === cfg.token;
}

function readJson(req: IncomingMessage): Promise<any> {
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        fail(new Error("body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        ok(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch (e) {
        fail(e);
      }
    });
    req.on("error", fail);
  });
}

// Media URLs are relative to the home so the phone can fetch thumbnails it didn't send itself.
const publicMessage = (m: Message) => ({
  ...m,
  attachments: m.attachments.map((a) => ({ ...a, file: undefined, url: `/v1/media/${a.file.slice(paths.home.length + 1)}` })),
});

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  try {
    if (url.pathname === "/health") return send(res, 200, { ok: true, name: "mirror_mode communicator" });

    // WHOOP OAuth: open /v1/whoop/login in a browser on this laptop; WHOOP redirects back to the callback.
    if (req.method === "GET" && url.pathname === "/v1/whoop/callback") {
      await whoopCallback(cfg, url.searchParams.get("code") ?? "", url.searchParams.get("state") ?? "");
      const r = await syncWhoop(cfg);
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      return res.end(`WHOOP connected. Synced ${r?.days ?? 0} days. You can close this tab.`);
    }
    if (!authed(req, url)) return send(res, 401, { error: "unauthorized" });

    if (req.method === "POST" && url.pathname === "/v1/messages") {
      const body = (await readJson(req)) as Incoming;
      if (!body.text?.trim() && !body.attachments?.length) return send(res, 400, { error: "empty message" });
      return send(res, 202, publicMessage(accept(cfg, body)));
    }

    if (req.method === "GET" && url.pathname === "/v1/messages") {
      const thread = url.searchParams.get("thread") ?? "main";
      const after = url.searchParams.get("after");
      const limit = Math.min(Number(url.searchParams.get("limit") ?? 100), 500);
      const list = after ? listMessages(thread, Number(after), limit) : lastMessages(thread, limit);
      return send(res, 200, list.map(publicMessage));
    }

    if (req.method === "GET" && url.pathname === "/v1/coaches") return send(res, 200, listCoaches().filter((c) => c.slug !== "orchestrator"));

    if (req.method === "GET" && url.pathname === "/v1/profile") return send(res, 200, buildProfile(cfg));

    if (req.method === "POST" && url.pathname === "/v1/health/apple") {
      const r = ingestAppleHealth(await readJson(req));
      return send(res, 200, { ok: true, ...r });
    }
    if (req.method === "GET" && url.pathname === "/v1/whoop/login") {
      res.writeHead(302, { location: whoopLoginUrl(cfg) });
      return res.end();
    }
    if (req.method === "POST" && url.pathname === "/v1/jobs/brief") return send(res, 200, morningBrief(cfg, true));
    if (req.method === "POST" && url.pathname === "/v1/jobs/outlook") return send(res, 200, checkOutlook(cfg) ?? { changed: false });

    if (req.method === "GET" && url.pathname.startsWith("/v1/media/")) {
      const file = resolve(paths.home, decodeURIComponent(url.pathname.slice("/v1/media/".length)));
      const allowed = [paths.inbox, `${paths.home}/goal/`].some((d) => file.startsWith(d));
      if (!allowed || !existsSync(file)) return send(res, 404, { error: "not found" });
      res.writeHead(200, { "content-length": statSync(file).size });
      return createReadStream(file).pipe(res);
    }

    if (req.method === "GET" && url.pathname === "/v1/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      res.write(": connected\n\n");
      const onMessage = (m: Message) => res.write(`event: message\ndata: ${JSON.stringify(publicMessage(m))}\n\n`);
      bus.on("message", onMessage);
      const beat = setInterval(() => res.write(": ping\n\n"), 15_000);
      req.on("close", () => {
        bus.off("message", onMessage);
        clearInterval(beat);
      });
      return;
    }

    send(res, 404, { error: "not found" });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: (e as Error).message });
  }
});

startJobs(cfg);

server.listen(cfg.port, cfg.host, () => {
  const ips = Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => i!.address);
  console.log(`READY mirror_mode communicator on :${cfg.port} (${ips.join(", ")}) home=${paths.home}`);
});
