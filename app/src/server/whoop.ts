// WHOOP API v2: OAuth login, sync of recovery, sleep and cycles into health_daily, and webhook signature checks.
import type { Db } from "./core/db.ts";

const WHOOP = {
  auth: "https://api.prod.whoop.com/oauth/oauth2/auth",
  token: "https://api.prod.whoop.com/oauth/oauth2/token",
  api: "https://api.prod.whoop.com/developer",
  scope: "offline read:recovery read:cycles read:sleep read:workout read:profile read:body_measurement",
};

/** Where the agent keeps WHOOP's rotating refresh token. WHOOP invalidates the old token on every refresh. */
export type TokenStore = { get(): string | null; set(token: string): void };
export type WhoopEnv = { WHOOP_CLIENT_ID?: string; WHOOP_CLIENT_SECRET?: string };

export function loginUrl(env: WhoopEnv, redirectUri: string, state: string) {
  if (!env.WHOOP_CLIENT_ID) throw new Error("WHOOP_CLIENT_ID is not set");
  const u = new URL(WHOOP.auth);
  u.searchParams.set("client_id", env.WHOOP_CLIENT_ID);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", WHOOP.scope);
  u.searchParams.set("state", state);
  return u.toString();
}

async function tokenRequest(env: WhoopEnv, store: TokenStore, params: Record<string, string>) {
  const body = new URLSearchParams({ client_id: env.WHOOP_CLIENT_ID ?? "", client_secret: env.WHOOP_CLIENT_SECRET ?? "", ...params });
  const res = await fetch(WHOOP.token, { method: "POST", body, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`WHOOP token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { access_token: string; refresh_token?: string };
  if (j.refresh_token) store.set(j.refresh_token);
  return j.access_token;
}

export function exchangeCode(env: WhoopEnv, store: TokenStore, code: string, redirectUri: string) {
  return tokenRequest(env, store, { grant_type: "authorization_code", code, redirect_uri: redirectUri });
}

async function get(access: string, path: string) {
  const res = await fetch(`${WHOOP.api}${path}`, { headers: { Authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`WHOOP ${path} ${res.status}`);
  return (await res.json()) as { records: any[]; next_token?: string | null };
}

/** All records since `start`, following WHOOP's page tokens (25 per page, capped so a bad token can't loop forever). */
async function getAll(access: string, path: string, start: Date) {
  const records: any[] = [];
  let token: string | null | undefined;
  for (let page = 0; page < 12; page++) {
    const q = new URLSearchParams({ limit: "25", start: start.toISOString() });
    if (token) q.set("nextToken", token);
    const r = await get(access, `${path}?${q}`);
    records.push(...(r.records ?? []));
    token = r.next_token;
    if (!token) break;
  }
  return records;
}

function upsert(db: Db, date: string, fields: Record<string, number | string | null>) {
  const cols = Object.keys(fields).filter((k) => fields[k] != null);
  if (!cols.length) return;
  db.prepare("INSERT INTO health_daily (date, source) VALUES (?, 'whoop') ON CONFLICT(date, source) DO NOTHING").run(date);
  db.prepare(`UPDATE health_daily SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE date = ? AND source = 'whoop'`)
    .run(...cols.map((c) => fields[c]), new Date().toISOString(), date);
}

const parseOffset = (o: string | undefined) => {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(o ?? "");
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000 : 0;
};
/** Local wall-clock ISO string for a UTC instant and WHOOP's "+01:00" style offset. */
const local = (t: string, offset: string | undefined) => new Date(new Date(t).getTime() + parseOffset(offset)).toISOString();

/** Pulls recovery, sleep and cycles: 60 days the first time (so personal baselines exist), then the last 10. */
export async function syncWhoop(db: Db, env: WhoopEnv, store: TokenStore) {
  const refresh = store.get();
  if (!refresh) return null;
  const access = await tokenRequest(env, store, { grant_type: "refresh_token", refresh_token: refresh, scope: "offline" });
  const have = (db.prepare("SELECT COUNT(*) AS n FROM health_daily WHERE source = 'whoop'").get()?.n ?? 0) as number;
  const start = new Date(Date.now() - (have < 30 ? 60 : 10) * 86_400_000);
  const [rec, sleep, cyc] = await Promise.all([getAll(access, "/v2/recovery", start), getAll(access, "/v2/activity/sleep", start), getAll(access, "/v2/cycle", start)]);
  const touched = new Set<string>();

  // Sleep belongs to the day it ends on; recovery is scored on waking, so it shares that day.
  const sleepDay = new Map<string, string>();
  for (const s of sleep) {
    if (s.nap || s.score_state !== "SCORED") continue;
    const day = local(s.end, s.timezone_offset).slice(0, 10);
    sleepDay.set(String(s.id), day);
    const st = s.score.stage_summary;
    const n = s.score.sleep_needed;
    upsert(db, day, {
      sleep_min: Math.round((st.total_in_bed_time_milli - st.total_awake_time_milli) / 60000),
      sleep_need_min: Math.round((n.baseline_milli + n.need_from_sleep_debt_milli + n.need_from_recent_strain_milli - n.need_from_recent_nap_milli) / 60000),
      bedtime: local(s.start, s.timezone_offset).slice(11, 16), wake_time: local(s.end, s.timezone_offset).slice(11, 16),
      sleep_performance: s.score.sleep_performance_percentage ?? null, sleep_consistency: s.score.sleep_consistency_percentage ?? null,
    });
    touched.add(day);
  }
  for (const r of rec) {
    if (r.score_state !== "SCORED") continue;
    const day = sleepDay.get(String(r.sleep_id)) ?? String(r.created_at).slice(0, 10);
    upsert(db, day, { recovery: Math.round(r.score.recovery_score), hrv_ms: r.score.hrv_rmssd_milli, rhr: r.score.resting_heart_rate });
    touched.add(day);
  }
  for (const c of cyc) {
    if (c.score_state !== "SCORED") continue;
    const day = local(c.start, c.timezone_offset).slice(0, 10);
    upsert(db, day, { strain: c.score.strain, active_kcal: Math.round(c.score.kilojoule / 4.184), steps: c.step_count ?? null });
    touched.add(day);
  }
  return { days: touched.size, from: [...touched].sort()[0] ?? null, records: { sleep: sleep.length, recovery: rec.length, cycles: cyc.length } };
}

/** WHOOP signs webhooks with base64(HMAC-SHA256(timestamp + raw body, client secret)). */
export async function verifyWebhook(secret: string, timestamp: string | null, signature: string | null, rawBody: string) {
  if (!timestamp || !signature) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(timestamp + rawBody));
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)));
  if (expected.length !== signature.length) return false;
  let diff = 0; // constant-time compare
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

/** The parts WHOOP adds up to "sleep needed" for recent nights (for explaining the number). */
export async function sleepNeedBreakdown(env: WhoopEnv, store: TokenStore, days = 7) {
  const refresh = store.get();
  if (!refresh) throw new Error("WHOOP is not connected");
  const access = await tokenRequest(env, store, { grant_type: "refresh_token", refresh_token: refresh, scope: "offline" });
  const sleep = (await getAll(access, "/v2/activity/sleep", new Date(Date.now() - days * 864e5))) as any[];
  const h = (ms: number) => Math.round((ms / 3600000) * 100) / 100;
  return sleep.filter((s) => !s.nap && s.score_state === "SCORED").map((s) => {
    const n = s.score.sleep_needed;
    return {
      end: s.end, baseline_h: h(n.baseline_milli), debt_h: h(n.need_from_sleep_debt_milli), strain_h: h(n.need_from_recent_strain_milli), nap_h: -h(n.need_from_recent_nap_milli),
      total_h: h(n.baseline_milli + n.need_from_sleep_debt_milli + n.need_from_recent_strain_milli - n.need_from_recent_nap_milli),
      slept_h: h(s.score.stage_summary.total_in_bed_time_milli - s.score.stage_summary.total_awake_time_milli),
    };
  });
}
