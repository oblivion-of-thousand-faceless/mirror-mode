// Session tokens and Sign in with Apple.
import { ApiError } from "./http.ts";

const enc = new TextEncoder();
const DAY = 86_400;
export const SESSION_DAYS = 90;

export type Claims = { sub: string; iat: number; exp: number; epoch: string; jti: string };

export const b64url = (bytes: Uint8Array) => {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const sha256hex = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))), (b) => b.toString(16).padStart(2, "0")).join("");

/** Without a strong secret nothing can be signed or checked, so every request is refused. */
function hmacKey(secret: string | undefined) {
  if (!secret || secret.length < 32) throw new ApiError("unavailable", "The server is not configured.");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

/** `purpose` keeps one kind of signed value from being accepted as another. */
export async function sign(secret: string | undefined, purpose: string, payload: object) {
  const key = await hmacKey(secret);
  const body = b64url(enc.encode(JSON.stringify(payload)));
  return `${body}.${b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${purpose}.${body}`))))}`;
}

export async function verify<T extends { exp: number }>(secret: string | undefined, purpose: string, token: string, now = Date.now()): Promise<T | null> {
  const key = await hmacKey(secret);
  const [body, mac, rest] = token.split(".");
  if (!body || !mac || rest !== undefined || token.length > 2000) return null;
  try {
    // subtle.verify compares in constant time.
    if (!(await crypto.subtle.verify("HMAC", key, unb64url(mac), enc.encode(`${purpose}.${body}`)))) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64url(body))) as T;
    return typeof p.exp === "number" && p.exp * 1000 > now ? p : null;
  } catch {
    return null;
  }
}

export function newSession(secret: string | undefined, sub: string, epoch: string, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const claims: Claims = { sub, iat, exp: iat + SESSION_DAYS * DAY, epoch, jti: crypto.randomUUID() };
  return sign(secret, "session", claims);
}

// ---------------------------------------------------------------- Apple

const CHALLENGE_SECONDS = 600;
type Challenge = { n: string; exp: number };

/** A signed, short-lived value. Nothing is stored until it is used, so asking for many costs the server nothing. */
export async function newChallenge(secret: string | undefined) {
  const exp = Math.floor(Date.now() / 1000) + CHALLENGE_SECONDS;
  return { nonce: await sign(secret, "challenge", { n: crypto.randomUUID(), exp } satisfies Challenge), expiresAt: new Date(exp * 1000).toISOString() };
}
export const readChallenge = (secret: string | undefined, nonce: string) => verify<Challenge>(secret, "challenge", nonce);

/**
 * Exchanging Apple's authorization code gives the grant that has to be revoked when the account is deleted.
 * It needs a key from the Apple developer account; until that exists there is no implementation and sign-in works without it.
 */
export interface AppleCodes {
  exchange(code: string): Promise<string>;
  revoke(refreshToken: string): Promise<void>;
}
let codes: AppleCodes | null = null;
export const appleCodes = (_env: object): AppleCodes | null => codes;
export const useAppleCodesForTests = (c: AppleCodes | null) => { codes = c; };

type Jwk = JsonWebKey & { kid?: string };
let appleKeys: { at: number; keys: Jwk[] } | null = null;

async function appleKey(kid: string, load: () => Promise<Jwk[]>): Promise<Jwk | undefined> {
  const fresh = appleKeys && Date.now() - appleKeys.at < 3_600_000;
  const hit = fresh ? appleKeys!.keys.find((k) => k.kid === kid) : undefined;
  if (hit) return hit;
  // Apple rotates keys, so an unknown id reloads them, but not more than once a minute.
  if (appleKeys && Date.now() - appleKeys.at < 60_000) return undefined;
  appleKeys = { at: Date.now(), keys: await load() };
  return appleKeys.keys.find((k) => k.kid === kid);
}

export async function fetchAppleKeys(): Promise<Jwk[]> {
  const res = await fetch("https://appleid.apple.com/auth/keys", { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new ApiError("unavailable", "Apple sign-in is not reachable right now.");
  return ((await res.json()) as { keys: Jwk[] }).keys;
}

/** Checks an Apple identity token. The user id is derived from Apple's stable subject. */
export async function verifyApple(token: string, nonce: string, audience: string, load = fetchAppleKeys): Promise<{ userId: string; issuedAt: number }> {
  const bad = () => new ApiError("unauthorized", "The Apple sign-in could not be verified.");
  const parts = token.split(".");
  if (parts.length !== 3) throw bad();
  let header: { alg?: string; kid?: string }, claims: { iss?: string; aud?: string; exp?: number; iat?: number; sub?: string; nonce?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(unb64url(parts[0]!)));
    claims = JSON.parse(new TextDecoder().decode(unb64url(parts[1]!)));
  } catch {
    throw bad();
  }
  if (header.alg !== "RS256" || !header.kid) throw bad();
  const jwk = await appleKey(header.kid, load);
  if (!jwk) throw bad();
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  let ok = false;
  try {
    ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64url(parts[2]!), enc.encode(`${parts[0]}.${parts[1]}`));
  } catch { /* an undecodable signature is a wrong signature */ }
  if (!ok) throw bad();
  // The phone sends the raw nonce; Apple was given its SHA-256.
  if (claims.iss !== "https://appleid.apple.com" || claims.aud !== audience || !claims.sub || !claims.exp || claims.exp * 1000 <= Date.now() || typeof claims.iat !== "number") throw bad();
  if (!claims.nonce || claims.nonce !== (await sha256hex(nonce))) throw bad();
  return { userId: `u_${(await sha256hex(`apple:${claims.sub}`)).slice(0, 32)}`, issuedAt: claims.iat };
}
