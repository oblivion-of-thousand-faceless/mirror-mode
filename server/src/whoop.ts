// WHOOP API v2: OAuth and the sync of sleep, recovery and cycles. Nothing here runs unless FEATURE_WHOOP is on,
// because WHOOP's terms do not allow use in AI products without written permission.
import type { Env } from "./env.ts";
import { ApiError } from "./http.ts";
import type { Store } from "./store.ts";

const API = "https://api.prod.whoop.com";
const SCOPE = "offline read:recovery read:cycles read:sleep";
type WhoopEnv = Pick<Env, "WHOOP_CLIENT_ID" | "WHOOP_CLIENT_SECRET">;

/** WHOOP no longer accepts the stored grant; the user has to connect again. */
export class WhoopRevoked extends Error {}

export function whoopLoginUrl(env: WhoopEnv, redirectUri: string, state: string) {
  if (!env.WHOOP_CLIENT_ID || !env.WHOOP_CLIENT_SECRET) throw new ApiError("unavailable", "WHOOP is not configured.");
  const u = new URL(`${API}/oauth/oauth2/auth`);
  for (const [k, v] of Object.entries({ client_id: env.WHOOP_CLIENT_ID, redirect_uri: redirectUri, response_type: "code", scope: SCOPE, state })) u.searchParams.set(k, v);
  return u.toString();
}

/** `valid` is asked after every wait: an answer that arrives after a disconnect must not bring the connection back. */
async function token(env: WhoopEnv, store: Store, valid: () => boolean, params: Record<string, string>) {
  const res = await fetch(`${API}/oauth/oauth2/token`, {
    method: "POST", signal: AbortSignal.timeout(15_000),
    body: new URLSearchParams({ client_id: env.WHOOP_CLIENT_ID ?? "", client_secret: env.WHOOP_CLIENT_SECRET ?? "", ...params }),
  });
  if (res.status === 400 || res.status === 401) throw new WhoopRevoked();
  if (!res.ok) throw new Error(`WHOOP token ${res.status}`);
  const j = (await res.json()) as { access_token: string; refresh_token?: string };
  if (!valid()) {
    await endGrant(j.access_token);
    throw new Error("WHOOP was disconnected meanwhile");
  }
  // WHOOP invalidates the old refresh token on every use.
  if (j.refresh_token) store.setSecret("whoop.refresh", j.refresh_token);
  return j.access_token;
}

const endGrant = (access: string) => fetch(`${API}/developer/v2/user/access`, { method: "DELETE", headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(10_000) }).then(() => {}, () => console.warn("WHOOP revoke failed"));

export const whoopExchange = (env: WhoopEnv, store: Store, valid: () => boolean, code: string, redirectUri: string) => token(env, store, valid, { grant_type: "authorization_code", code, redirect_uri: redirectUri });

async function records(access: string, path: string, start: Date) {
  const out: any[] = [];
  let next: string | null | undefined;
  for (let page = 0; page < 12; page++) { // 25 a page; the cap keeps a bad page token from looping forever
    const q = new URLSearchParams({ limit: "25", start: start.toISOString(), ...(next ? { nextToken: next } : {}) });
    const res = await fetch(`${API}/developer${path}?${q}`, { headers: { authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`WHOOP ${path} ${res.status}`);
    const r = (await res.json()) as { records?: any[]; next_token?: string | null };
    out.push(...(r.records ?? []));
    next = r.next_token;
    if (!next) break;
  }
  return out;
}

/** Local wall clock for an instant and WHOOP's "+01:00" offset. */
function local(t: string, offset: string | undefined) {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(offset ?? "");
  const ms = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000 : 0;
  return new Date(Date.parse(t) + ms).toISOString();
}

/** Sixty days the first time, so personal baselines exist, then the last ten. */
export async function whoopSync(env: WhoopEnv, store: Store, valid: () => boolean, access?: string) {
  const refresh = store.secret("whoop.refresh");
  if (!access && !refresh) return;
  const bearer = access ?? (await token(env, store, valid, { grant_type: "refresh_token", refresh_token: refresh!, scope: "offline" }));
  const have = store.get("SELECT COUNT(*) AS n FROM health_days WHERE source = 'whoop'")?.n as number;
  const start = new Date(Date.now() - (have < 30 ? 60 : 10) * 864e5);
  const [recovery, sleep, cycles] = await Promise.all([records(bearer, "/v2/recovery", start), records(bearer, "/v2/activity/sleep", start), records(bearer, "/v2/cycle", start)]);
  if (!valid()) return; // disconnected or deleted while the requests were running
  const put = (date: string, fields: Record<string, number | string | null>) => {
    const cols = Object.keys(fields).filter((k) => fields[k] != null);
    store.run("INSERT INTO health_days (date, source, updated_at) VALUES (?, 'whoop', ?) ON CONFLICT (date, source) DO NOTHING", date, new Date().toISOString());
    if (cols.length) store.run(`UPDATE health_days SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE date = ? AND source = 'whoop'`, ...cols.map((c) => fields[c]), new Date().toISOString(), date);
  };
  store.tx(() => {
    // Sleep belongs to the day it ends on; recovery is scored on waking, so it shares that day.
    const dayOf = new Map<string, string>();
    for (const s of sleep) {
      if (s.nap || s.score_state !== "SCORED") continue;
      const date = local(s.end, s.timezone_offset).slice(0, 10), st = s.score.stage_summary;
      dayOf.set(String(s.id), date);
      put(date, { sleep_min: Math.round((st.total_in_bed_time_milli - st.total_awake_time_milli) / 60_000), bedtime: local(s.start, s.timezone_offset).slice(11, 16), wake: local(s.end, s.timezone_offset).slice(11, 16) });
    }
    for (const r of recovery) {
      if (r.score_state !== "SCORED") continue;
      put(dayOf.get(String(r.sleep_id)) ?? String(r.created_at).slice(0, 10), { hrv_rmssd: r.score.hrv_rmssd_milli, rhr: r.score.resting_heart_rate });
    }
    for (const c of cycles) if (c.score_state === "SCORED") put(local(c.start, c.timezone_offset).slice(0, 10), { active_kcal: Math.round(c.score.kilojoule / 4.184) });
    store.setMeta("whoop.lastSync", new Date().toISOString());
  });
}

/** Names one connection; disconnecting moves it on, which makes everything still under way worthless. */
export const whoopGeneration = (store: Store) => store.meta<number>("whoop.generation") ?? 0;

/** Forgets the connection at once and then ends the grant on WHOOP's side as well as it can. */
export async function whoopDisconnect(env: WhoopEnv, store: Store) {
  const refresh = store.secret("whoop.refresh");
  store.tx(() => {
    store.setMeta("whoop.generation", whoopGeneration(store) + 1);
    store.setSecret("whoop.refresh", null);
    store.setSecret("whoop.state", null);
    store.run("DELETE FROM health_days WHERE source = 'whoop'");
    store.setMeta("whoop.lastSync", null);
  });
  if (!refresh) return;
  try {
    const res = await fetch(`${API}/oauth/oauth2/token`, { method: "POST", signal: AbortSignal.timeout(15_000), body: new URLSearchParams({ client_id: env.WHOOP_CLIENT_ID ?? "", client_secret: env.WHOOP_CLIENT_SECRET ?? "", grant_type: "refresh_token", refresh_token: refresh, scope: "offline" }) });
    if (res.ok) await endGrant(((await res.json()) as { access_token: string }).access_token);
  } catch {
    console.warn("WHOOP revoke failed");
  }
}
