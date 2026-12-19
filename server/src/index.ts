// The Worker: checks who is asking, then hands the request to that person's Durable Object. No other way leads there.
import type { Account, SignInProof } from "./account.ts";
import { newChallenge, newSession, readChallenge, sign, verify, verifyApple, type Claims } from "./auth.ts";
import { devAllowed, whoopOn, type Env } from "./env.ts";
import { ApiError, readJson, respond, toReply, type Reply } from "./http.ts";
import { LIMITS } from "./input.ts";

export { Account } from "./account.ts";
export { Person } from "./person.ts";

const SMALL_BODY = 64 * 1024;
const BODY_LIMITS: Record<string, number> = { "/v1/messages": LIMITS.body, "/v1/health": 2 * 1024 * 1024, "/dev/import": LIMITS.body };
const missing = () => new ApiError("not_found", "There is nothing here.");

async function session(env: Env, userId: string, name: string | null, proof: SignInProof | null): Promise<Reply> {
  const opened = await env.ACCOUNT.getByName(userId).open(userId, proof);
  if (!opened.ok && opened.why === "replayed") throw new ApiError("unauthorized", "This sign-in was already used or is out of date. Please sign in again.");
  if (!opened.ok) throw new ApiError("conflict", "The old account is still being deleted. Try again in a minute.");
  await env.PERSON.getByName(userId).open(userId, opened.epoch, name, opened.prefix);
  return { status: 200, body: { token: await newSession(env.SESSION_SECRET, userId, opened.epoch), userId, isNew: opened.isNew } };
}

async function authenticate(env: Env, request: Request): Promise<{ claims: Claims; prefix: string; account: DurableObjectStub<Account> }> {
  const no = () => new ApiError("unauthorized", "Please sign in again.");
  const token = /^Bearer ([\w.-]+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  // A missing secret is reported before anything else, also without a token.
  const claims = await verify<Claims>(env.SESSION_SECRET, "session", token ?? "");
  if (!claims || typeof claims.sub !== "string") throw no();
  const account = env.ACCOUNT.getByName(claims.sub);
  const valid = await account.check(claims.epoch, claims.jti);
  if (!valid) throw no();
  return { claims, prefix: valid.prefix, account };
}

const text = (v: unknown, max: number) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);

async function signIn(env: Env, url: URL, request: Request): Promise<Reply> {
  if (url.pathname === "/v1/auth/dev") {
    if (!devAllowed(env, url)) throw missing();
    const { name } = (await readJson(request, SMALL_BODY)) as { name?: unknown };
    if (typeof name !== "string" || !/^[a-z0-9_-]{1,32}$/i.test(name)) throw new ApiError("invalid", "name must be 1 to 32 letters, digits, - or _.");
    return session(env, `dev_${name.toLowerCase()}`, null, null);
  }
  const b = (await readJson(request, SMALL_BODY)) as Record<string, unknown>;
  const token = text(b.identityToken, 8000), nonce = text(b.nonce, 500);
  if (!token || !nonce) throw new ApiError("invalid", "identityToken and nonce are required.");
  // Only a nonce this server gave out counts, and the account accepts it once.
  const challenge = await readChallenge(env.SESSION_SECRET, nonce);
  if (!challenge) throw new ApiError("unauthorized", "The sign-in took too long. Please try again.");
  const { userId, issuedAt } = await verifyApple(token, nonce, env.APPLE_AUDIENCE);
  return session(env, userId, text(b.name, 80), { nonce: challenge.n, nonceExp: challenge.exp, issuedAt, code: text(b.authorizationCode, 2000) });
}

async function media(env: Env, prefix: string, key: string): Promise<Response> {
  // The owner's prefix comes from the session, so a key can only ever lead to the caller's own files.
  if (!/^\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}-\d\.[a-z0-9]{2,4}$/.test(key)) throw missing();
  const obj = await env.MEDIA.get(`${prefix}${key}`);
  if (!obj) throw missing();
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream", "content-length": String(obj.size), "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    },
  });
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url), path = url.pathname, route = `${request.method} ${path}`;
    let direct: Response | undefined;
    const reply = await toReply(async () => {
      if (route === "GET /v1/health-check") return { ok: true };
      if (route === "GET /v1/auth/challenge") return newChallenge(env.SESSION_SECRET);
      if (route === "POST /v1/auth/apple" || route === "POST /v1/auth/dev") { direct = respond(await signIn(env, url, request)); return; }
      const mcp = /^\/dev\/mcp\/([\w-]{1,80})\/([0-9a-f-]{36})$/.exec(path);
      if (mcp) {
        if (!devAllowed(env, url) || !env.CLAUDE_BRIDGE_URL) throw missing();
        if (request.method !== "POST") { direct = new Response(null, { status: 405 }); return; } // the CLI may ask for a stream; there is none
        // The types of Durable Object calls cannot express "any JSON", hence the cast.
        const r = (await env.PERSON.getByName(mcp[1]!).mcp(mcp[2]!, request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "", await readJson(request, 1024 * 1024))) as Reply;
        direct = r.body === null ? new Response(null, { status: r.status }) : Response.json(r.body, { status: r.status });
        return;
      }
      if (path.startsWith("/v1/connections") && !whoopOn(env)) throw missing();
      if (route === "GET /v1/connections/whoop/callback") {
        const state = url.searchParams.get("state") ?? "", who = await verify<{ sub: string; exp: number }>(env.SESSION_SECRET, "whoop", state);
        const ok = who && (await env.PERSON.getByName(who.sub).whoopCallback(state, url.searchParams.get("code") ?? "", `${url.origin}${path}`));
        direct = new Response(null, { status: 302, headers: { location: `mirrormode://whoop?ok=${ok ? 1 : 0}` } });
        return;
      }
      if (path.startsWith("/dev/") && !devAllowed(env, url)) throw missing();

      const { claims, prefix, account } = await authenticate(env, request);
      if (route === "POST /v1/auth/signout") {
        const b = (await readJson(request, SMALL_BODY)) as { everywhere?: unknown };
        await account.signOut(claims.jti, claims.exp, b.everywhere === true);
        return undefined;
      }
      if (route === "DELETE /v1/account") { await account.remove(); return undefined; }
      if (request.method === "GET" && path.startsWith("/v1/media/")) { direct = await media(env, prefix, path.slice("/v1/media/".length)); return; }

      let body = request.method === "GET" || request.method === "DELETE" ? null : await readJson(request, BODY_LIMITS[path] ?? SMALL_BODY);
      if (route === "POST /v1/connections/whoop/start") body = { state: await sign(env.SESSION_SECRET, "whoop", { sub: claims.sub, exp: Math.floor(Date.now() / 1000) + 600, n: crypto.randomUUID() }) };
      direct = respond(await env.PERSON.getByName(claims.sub).handle({ epoch: claims.epoch, method: request.method, path, query: Object.fromEntries(url.searchParams), body, origin: url.origin }) as Reply);
    });
    return direct ?? respond(reply);
  },
} satisfies ExportedHandler<Env>;
