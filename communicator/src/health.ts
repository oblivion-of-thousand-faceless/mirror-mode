// Health data in: Apple Health via the "Health Auto Export" app (REST automation), and WHOOP via its API v2.
// Everything lands in health_daily (one row per day and source); weights also go to the weights table.
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { paths, type Config } from "./config.ts";

type Metric = { name: string; units?: string; data: Record<string, any>[] };

function db() {
  return new DatabaseSync(paths.journalDb);
}

function upsert(d: DatabaseSync, date: string, source: string, fields: Record<string, number | string | null>) {
  const cols = Object.keys(fields).filter((k) => fields[k] != null);
  if (!cols.length) return;
  d.prepare(`INSERT INTO health_daily (date, source) VALUES (?, ?) ON CONFLICT(date, source) DO NOTHING`).run(date, source);
  d.prepare(`UPDATE health_daily SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = datetime('now') WHERE date = ? AND source = ?`)
    .run(...cols.map((c) => fields[c]), date, source);
}

/** "2026-11-28 07:40:00 +0100" or ISO → "2026-11-28" (local date as written by the phone). */
const dayOf = (s: string) => String(s).slice(0, 10);

/**
 * Health Auto Export JSON: { data: { metrics: [{ name, units, data: [{ date, qty | asleep | totalSleep ... }] }] } }.
 * Field names vary between versions, so this reads them tolerantly.
 */
export function ingestAppleHealth(body: any): { days: number; metrics: string[] } {
  const metrics: Metric[] = body?.data?.metrics ?? body?.metrics ?? [];
  const perDay = new Map<string, Record<string, number | null>>();
  const add = (date: string, key: string, value: number | null, mode: "sum" | "last" = "last") => {
    if (value == null || Number.isNaN(value)) return;
    const row = perDay.get(date) ?? {};
    row[key] = mode === "sum" ? (row[key] ?? 0) + value : value;
    perDay.set(date, row);
  };
  const d = db();
  try {
    for (const m of metrics) {
      const name = m.name?.toLowerCase() ?? "";
      for (const p of m.data ?? []) {
        const date = dayOf(p.date ?? p.sleepEnd ?? p.endDate ?? "");
        if (!date) continue;
        const qty = typeof p.qty === "number" ? p.qty : typeof p.Avg === "number" ? p.Avg : null;
        if (name === "step_count") add(date, "steps", qty, "sum");
        else if (name === "active_energy") add(date, "active_kcal", qty == null ? null : m.units === "kJ" ? qty / 4.184 : qty, "sum");
        else if (name === "heart_rate_variability") add(date, "hrv_ms", qty);
        else if (name === "resting_heart_rate") add(date, "rhr", qty);
        else if (name === "sleep_analysis") {
          const hours = p.asleep ?? p.totalSleep ?? (p.core != null ? (p.core ?? 0) + (p.deep ?? 0) + (p.rem ?? 0) : null);
          add(date, "sleep_min", hours == null ? null : Math.round(hours * 60));
        } else if (name === "weight_body_mass" && qty) {
          const kg = m.units === "lb" ? qty * 0.4536 : qty;
          d.prepare("INSERT INTO weights (date, time, kg, source) SELECT ?, ?, ?, 'apple_health' WHERE NOT EXISTS (SELECT 1 FROM weights WHERE date = ? AND source = 'apple_health')")
            .run(date, String(p.date).slice(11, 16), Math.round(kg * 10) / 10, date);
        }
      }
    }
    for (const [date, f] of perDay) {
      if (f.steps != null) f.steps = Math.round(f.steps);
      if (f.active_kcal != null) f.active_kcal = Math.round(f.active_kcal);
      upsert(d, date, "apple_health", f);
    }
    return { days: perDay.size, metrics: metrics.map((m) => m.name) };
  } finally {
    d.close();
  }
}

// ---------------------------------------------------------------- WHOOP

const WHOOP = {
  auth: "https://api.prod.whoop.com/oauth/oauth2/auth",
  token: "https://api.prod.whoop.com/oauth/oauth2/token",
  api: "https://api.prod.whoop.com/developer",
  scope: "offline read:recovery read:cycles read:sleep read:workout read:profile read:body_measurement",
};

let pendingState = "";

export function whoopLoginUrl(cfg: Config) {
  if (!cfg.whoop) throw new Error("Add whoop.clientId, clientSecret and redirectUri to ~/MirrorMode/config.json first");
  pendingState = randomBytes(6).toString("hex").slice(0, 8);
  const u = new URL(WHOOP.auth);
  u.searchParams.set("client_id", cfg.whoop.clientId);
  u.searchParams.set("redirect_uri", cfg.whoop.redirectUri);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", WHOOP.scope);
  u.searchParams.set("state", pendingState);
  return u.toString();
}

/** Saves the rotated refresh token back to config.json; WHOOP invalidates the old one on every refresh. */
function saveRefreshToken(token: string) {
  const raw = JSON.parse(readFileSync(paths.config, "utf8"));
  raw.whoop = { ...raw.whoop, refreshToken: token };
  writeFileSync(paths.config, JSON.stringify(raw, null, 2));
}

async function tokenRequest(cfg: Config, params: Record<string, string>) {
  const body = new URLSearchParams({ client_id: cfg.whoop!.clientId, client_secret: cfg.whoop!.clientSecret, ...params });
  const res = await fetch(WHOOP.token, { method: "POST", body, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`WHOOP token ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { access_token: string; refresh_token?: string };
  if (j.refresh_token) {
    saveRefreshToken(j.refresh_token);
    cfg.whoop!.refreshToken = j.refresh_token;
  }
  return j.access_token;
}

export async function whoopCallback(cfg: Config, code: string, state: string) {
  if (!cfg.whoop) throw new Error("WHOOP is not configured");
  if (!pendingState || state !== pendingState) throw new Error("WHOOP login state did not match; start again");
  pendingState = "";
  await tokenRequest(cfg, { grant_type: "authorization_code", code, redirect_uri: cfg.whoop.redirectUri });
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
  return { records };
}

/** Pulls recovery, sleep and cycles: 60 days the first time (so personal baselines exist), then the last 10. Safe every 30 minutes. */
export async function syncWhoop(cfg: Config): Promise<{ days: number; from: string | null; records: Record<string, number> } | null> {
  if (!cfg.whoop?.refreshToken) return null;
  const access = await tokenRequest(cfg, { grant_type: "refresh_token", refresh_token: cfg.whoop.refreshToken, scope: "offline" });
  const probe = db();
  let have = 0;
  try {
    have = (probe.prepare("SELECT COUNT(*) AS n FROM health_daily WHERE source = 'whoop'").get() as { n: number }).n;
  } finally {
    probe.close();
  }
  const start = new Date(Date.now() - (have < 30 ? 60 : 10) * 86_400_000);
  const [rec, sleep, cyc] = await Promise.all([getAll(access, "/v2/recovery", start), getAll(access, "/v2/activity/sleep", start), getAll(access, "/v2/cycle", start)]);
  const d = db();
  const touched = new Set<string>();
  try {
    // Sleep belongs to the day it ends on; recovery is scored on waking, so it shares that day.
    const sleepDay = new Map<string, string>();
    for (const s of sleep.records ?? []) {
      if (s.nap || s.score_state !== "SCORED") continue;
      const day = dayOf(new Date(new Date(s.end).getTime() + parseOffset(s.timezone_offset)).toISOString());
      sleepDay.set(String(s.id), day);
      const st = s.score.stage_summary;
      const asleep = (st.total_in_bed_time_milli - st.total_awake_time_milli) / 60000;
      const n = s.score.sleep_needed;
      const need = (n.baseline_milli + n.need_from_sleep_debt_milli + n.need_from_recent_strain_milli - n.need_from_recent_nap_milli) / 60000;
      const off = parseOffset(s.timezone_offset);
      const hm = (t: string) => new Date(new Date(t).getTime() + off).toISOString().slice(11, 16);
      upsert(d, day, "whoop", {
        sleep_min: Math.round(asleep), sleep_need_min: Math.round(need), bedtime: hm(s.start), wake_time: hm(s.end),
        sleep_performance: s.score.sleep_performance_percentage ?? null, sleep_consistency: s.score.sleep_consistency_percentage ?? null,
      });
      touched.add(day);
    }
    for (const r of rec.records ?? []) {
      if (r.score_state !== "SCORED") continue;
      const day = sleepDay.get(String(r.sleep_id)) ?? dayOf(r.created_at);
      upsert(d, day, "whoop", { recovery: Math.round(r.score.recovery_score), hrv_ms: r.score.hrv_rmssd_milli, rhr: r.score.resting_heart_rate });
      touched.add(day);
    }
    for (const c of cyc.records ?? []) {
      if (c.score_state !== "SCORED") continue;
      const day = dayOf(new Date(new Date(c.start).getTime() + parseOffset(c.timezone_offset)).toISOString());
      upsert(d, day, "whoop", { strain: c.score.strain, active_kcal: Math.round(c.score.kilojoule / 4.184), steps: c.step_count ?? null });
      touched.add(day);
    }
  } finally {
    d.close();
  }
  const first = [...touched].sort()[0] ?? null;
  return { days: touched.size, from: first, records: { sleep: sleep.records.length, recovery: rec.records.length, cycles: cyc.records.length } };
}

function parseOffset(o: string | undefined) {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(o ?? "");
  return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000 : 0;
}
