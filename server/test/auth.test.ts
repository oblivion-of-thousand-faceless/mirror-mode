import { beforeEach, describe, expect, it } from "vitest";
import { b64url, newSession, sha256hex, sign, verify, verifyApple, type Claims } from "../src/auth.ts";
import { ai, call, env, gate, inside, resetAi, signIn, tiny, until } from "./helpers.ts";

beforeEach(resetAi);
const SECRET = env.SESSION_SECRET!;

describe("sessions", () => {
  it("refuses missing, tampered, expired, foreign-purpose and unknown-user tokens", async () => {
    const u = await signIn();
    expect((await u.req("GET", "/v1/me")).status).toBe(200);
    const [body, mac] = u.token.split(".") as [string, string];
    const other = JSON.parse(atob(body.replace(/-/g, "+").replace(/_/g, "/")));
    const forged = `${b64url(new TextEncoder().encode(JSON.stringify({ ...other, sub: "dev_someone" })))}.${mac}`;
    const claims = (await verify<Claims>(SECRET, "session", u.token))!;
    const bad = {
      none: null, garbage: "x", forged, cut: `${body}.${mac.slice(0, -2)}`,
      expired: await newSession(SECRET, u.userId, claims.epoch, Date.now() - 91 * 864e5),
      otherSecret: await sign("another-secret-another-secret-123456", "session", claims),
      otherPurpose: await sign(SECRET, "whoop", claims),
      oldEpoch: await newSession(SECRET, u.userId, crypto.randomUUID()),
      unknownUser: await newSession(SECRET, "dev_never_seen", crypto.randomUUID()),
    };
    for (const [name, token] of Object.entries(bad)) {
      const r = await call(token, "GET", "/v1/me");
      expect([name, r.status, r.body.error.code]).toEqual([name, 401, "unauthorized"]);
    }
  });

  it("refuses everything when the secret is missing or weak", async () => {
    const u = await signIn();
    for (const SESSION_SECRET of [undefined, "short"]) for (const [m, p, b] of [["GET", "/v1/me"], ["POST", "/v1/auth/dev", { name: "a" }]] as const) {
      expect((await call(u.token, m, p, b, { env: { ...env, SESSION_SECRET } })).status).toBe(503);
    }
  });

  it("gives dev sign-in and dev routes only on localhost with the flag", async () => {
    const body = { name: "devcheck" };
    expect((await call(null, "POST", "/v1/auth/dev", body)).body).toMatchObject({ userId: "dev_devcheck", isNew: true });
    expect((await call(null, "POST", "/v1/auth/dev", body)).body.isNew).toBe(false);
    expect((await call(null, "POST", "/v1/auth/dev", body, { origin: "https://api.example.com" })).status).toBe(404);
    expect((await call(null, "POST", "/v1/auth/dev", body, { origin: "http://localhost.example.com" })).status).toBe(404);
    expect((await call(null, "POST", "/v1/auth/dev", body, { env: { ...env, DEV_AUTH: undefined } })).status).toBe(404);
    const u = await signIn();
    expect((await call(u.token, "POST", "/dev/import", {}, { origin: "https://api.example.com" })).status).toBe(404);
    expect((await call(null, "POST", `/dev/mcp/${u.userId}/${crypto.randomUUID()}`, {})).status).toBe(404); // no bridge configured
  });

  it("signs out one session or all of them", async () => {
    const a = await signIn("signout"), b = await signIn("signout");
    expect((await a.req("POST", "/v1/auth/signout", {})).status).toBe(204);
    expect((await a.req("GET", "/v1/me")).status).toBe(401);
    expect((await b.req("GET", "/v1/me")).status).toBe(200);
    const c = await signIn("signout");
    await c.req("POST", "/v1/auth/signout", { everywhere: true });
    expect((await b.req("GET", "/v1/me")).status).toBe(401);
    const d = await signIn("signout");
    expect(d.isNew).toBe(false);
    expect((await d.req("GET", "/v1/me")).status).toBe(200);
  });

  it("checks Apple tokens: signature, audience, issuer, time and nonce", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const jwk = { ...((await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey), kid: "k1" };
    const enc = (o: object) => b64url(new TextEncoder().encode(JSON.stringify(o)));
    const make = async (claims: object, header: object = { alg: "RS256", kid: "k1" }) => {
      const head = `${enc(header)}.${enc({ iss: "https://appleid.apple.com", aud: "app.test", sub: "001", iat: Math.floor(Date.now() / 1000), exp: Date.now() / 1000 + 600, nonce: await sha256hex("raw"), ...claims })}`;
      return `${head}.${b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(head))))}`;
    };
    const check = async (token: string, nonce = "raw") => verifyApple(token, nonce, "app.test", async () => [jwk]);
    expect((await check(await make({}))).userId).toMatch(/^u_[0-9a-f]{32}$/);
    const good = await make({});
    for (const [t, n] of [[await make({ aud: "other" })], [await make({ iss: "https://evil" })], [await make({ exp: 1 })], [await make({ iat: undefined })], [good, "other"], [await make({}, { alg: "none", kid: "k1" })], [await make({}, { alg: "RS256", kid: "k2" })], [`${good.slice(0, -6)}AAAAAA`], ["a.b.c"]] as [string, string?][]) {
      await expect(check(t, n)).rejects.toMatchObject({ code: "unauthorized" });
    }
  });
});

describe("one person cannot reach another", () => {
  it("keeps chat, receipts and media apart", async () => {
    const a = await signIn(), b = await signIn();
    ai.mirror.push({ tools: [{ name: "log_meal", input: { name: "Secret soup", kcal: 200 } }] }, { text: "Nice soup." });
    const { reply } = await a.say("soup", { attachments: [{ kind: "photo", mime: "image/jpeg", data: tiny }] });
    const key = (await a.get("/v1/messages")).messages.find((m: any) => m.attachments.length).attachments[0].key;
    const own = await a.req("GET", `/v1/media/${key}`);
    expect([own.status, own.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect((await b.req("GET", `/v1/media/${key}`)).status).toBe(404);
    for (const k of [`../${a.userId}/${key}`, `u/${a.userId}/${key}`, `..%2F${a.userId}%2F${key}`]) expect((await b.req("GET", `/v1/media/${k}`)).status).toBe(404);
    expect((await call(null, "GET", `/v1/media/${key}`)).status).toBe(401);
    expect(JSON.stringify(await b.get("/v1/messages"))).not.toContain("soup");
    expect((await b.req("POST", `/v1/receipts/${reply.receipts[0].id}/undo`)).status).toBe(404);
    expect(JSON.stringify(await b.get("/v1/export"))).not.toContain("soup");
  });
});

describe("deleting an account", () => {
  it("removes data and files, kills old tokens for good, and stops running work", async () => {
    const u = await signIn("leaver");
    await u.say("a photo", { attachments: [{ kind: "photo", mime: "image/jpeg", data: tiny }] });
    expect((await env.MEDIA.list({ prefix: `u/${u.userId}/` })).objects.length).toBe(1);
    const before = await u.get("/v1/export");
    expect(before.messages.length).toBe(3);
    expect(before.media.length).toBe(1);
    expect(JSON.stringify(before)).not.toMatch(/epoch|secret|refresh/i);

    // A model run is still going while the account is deleted, and a poll is waiting.
    const g = gate();
    ai.mirror.push(async () => { await g.wait(); return { tools: [{ name: "log_weight", input: { kg: 80 } }] }; });
    await u.req("POST", "/v1/messages", { id: crypto.randomUUID(), text: "80 kg" });
    await until(async () => g.reached);
    const { cursor } = await u.get("/v1/changes");
    const poll = u.req("GET", `/v1/changes?cursor=${cursor}&wait=20`);
    expect((await u.req("DELETE", "/v1/account")).status).toBe(204);
    expect((await poll).status).toBe(401);
    g.open = true;
    expect((await u.req("GET", "/v1/me")).status).toBe(401);
    expect((await env.MEDIA.list({ prefix: `u/${u.userId}/` })).objects.length).toBe(0);

    const again = await signIn("leaver", { consent: false });
    expect(again.isNew).toBe(true);
    expect((await u.req("GET", "/v1/messages")).status).toBe(401); // the token from before the deletion stays dead
    expect((await again.get("/v1/messages")).messages.length).toBe(1);
    expect((await again.get("/v1/me"))).toMatchObject({ onboarded: false, consent: { version: null } });
    expect(await inside(again, (_, s) => s.storage.sql.exec("SELECT COUNT(*) AS n FROM entries").one().n)).toBe(0);
  });
});
