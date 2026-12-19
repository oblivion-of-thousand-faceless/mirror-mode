// The gate in front of a person's data. It outlives that data: a token from before a deletion can never open the next account,
// and deleting an account does not buy a fresh allowance of model runs.
import { DurableObject } from "cloudflare:workers";
import { appleCodes } from "./auth.ts";
import type { Env } from "./env.ts";

type State = { epoch: string; status: "active" | "deleting" | "deleted"; createdAt: string; userId: string; generation?: string; notBefore?: number; appleRefresh?: string };
type Spend = { day: string; messages: string[]; runs: number };
/** What a verified Apple sign-in brings: the server's own challenge, used once, and when Apple issued the token. */
export type SignInProof = { nonce: string; nonceExp: number; issuedAt: number; code: string | null };
export const DAILY = { messages: 60, runs: 150 }; // runs also count planning, specialists and repeats
const SWEEP_AFTER = 2 * 60_000;

/** Files live under the account's generation, so clearing up after an old account can never touch the next one. */
const prefixOf = (s: State) => `u/${s.userId}/${s.generation ? `${s.generation}/` : ""}`;

export class Account extends DurableObject<Env> {
  async #state() { return (await this.ctx.storage.get<State>("state")) ?? null; }

  /** Creates or revives the account. Only the sign-in routes call this. */
  async open(userId: string, proof: SignInProof | null): Promise<{ ok: true; epoch: string; isNew: boolean; prefix: string } | { ok: false; why: "deleting" | "replayed" }> {
    const s = await this.#state();
    if (s?.status === "deleting") {
      // Never rely on an alarm that a crash may have lost.
      if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 1000);
      return { ok: false, why: "deleting" };
    }
    if (proof) {
      // Apple's clock has whole seconds, so the whole second of issue counts.
      if (proof.issuedAt * 1000 + 999 < (s?.notBefore ?? 0) || (await this.ctx.storage.get(`nonce:${proof.nonce}`))) return { ok: false, why: "replayed" };
      await this.ctx.storage.put(`nonce:${proof.nonce}`, proof.nonceExp);
      await this.#dropExpired("nonce:");
    }
    let next = s;
    if (s?.status !== "active") {
      next = { epoch: crypto.randomUUID(), status: "active", createdAt: new Date().toISOString(), userId, generation: crypto.randomUUID().slice(0, 8), notBefore: s?.notBefore };
      await this.ctx.storage.put("state", next);
    }
    const codes = appleCodes(this.env);
    if (codes && proof?.code) {
      const appleRefresh = await codes.exchange(proof.code);
      const now = await this.#state();
      if (now?.epoch !== next!.epoch) return { ok: false, why: "replayed" }; // deleted or signed out while Apple answered
      await this.ctx.storage.put("state", { ...now, appleRefresh });
    }
    return { ok: true, epoch: next!.epoch, isNew: s?.status !== "active", prefix: prefixOf(next!) };
  }

  /** Where the caller's files live, or null when the session is not valid. */
  async check(epoch: string, jti: string): Promise<{ prefix: string } | null> {
    const s = await this.#state();
    return s?.status === "active" && s.epoch === epoch && !(await this.ctx.storage.get(`out:${jti}`)) ? { prefix: prefixOf(s) } : null;
  }

  async signOut(jti: string, exp: number, everywhere: boolean) {
    const s = await this.#state();
    if (!s || s.status !== "active") return;
    if (everywhere) {
      await this.ctx.storage.put("state", { ...s, epoch: crypto.randomUUID(), notBefore: Date.now() });
      return;
    }
    await this.ctx.storage.put(`out:${jti}`, exp);
    await this.#dropExpired("out:");
  }

  async #dropExpired(prefix: string, all = false) {
    const now = Date.now() / 1000;
    const old = [...(await this.ctx.storage.list<number>({ prefix }))].filter(([, exp]) => all || exp < now).map(([k]) => k);
    for (let i = 0; i < old.length; i += 128) await this.ctx.storage.delete(old.slice(i, i + 128));
  }

  // ---------------------------------------------------------------- spending

  /** Counted by UTC day, so changing the time zone cannot refill it. */
  async #spend(): Promise<Spend> {
    const day = new Date().toISOString().slice(0, 10), s = await this.ctx.storage.get<Spend>("spend");
    return s?.day === day ? s : { day, messages: [], runs: 0 };
  }
  async messagesLeft() { return Math.max(0, DAILY.messages - (await this.#spend()).messages.length); }
  /** The same message counts once, however often the phone repeats the request. */
  async takeMessage(id: string): Promise<boolean> {
    const s = await this.#spend(), key = id.toLowerCase();
    if (s.messages.includes(key)) return true;
    if (s.messages.length >= DAILY.messages) return false;
    await this.ctx.storage.put("spend", { ...s, messages: [...s.messages, key] });
    return true;
  }
  async takeRun(): Promise<boolean> {
    const s = await this.#spend();
    if (s.runs >= DAILY.runs) return false;
    await this.ctx.storage.put("spend", { ...s, runs: s.runs + 1 });
    return true;
  }

  // ---------------------------------------------------------------- deletion

  /** The epoch changes first, so nothing new can come in while the data is being removed. */
  async remove() {
    const s = await this.#state();
    if (!s || s.status === "deleted") return;
    // State and alarm are one write: without the alarm nobody would finish a deletion that was cut off.
    await this.ctx.storage.transaction(async (tx) => {
      await tx.put("state", { ...s, epoch: crypto.randomUUID(), status: "deleting", notBefore: Date.now() } satisfies State);
      await tx.setAlarm(Date.now() + 60_000);
    });
    await this.#finish();
  }

  async #finish() {
    const s = await this.#state();
    if (s?.status !== "deleting") return;
    if (s.appleRefresh) await appleCodes(this.env)?.revoke(s.appleRefresh).catch(() => console.warn("Apple revoke failed"));
    await this.env.PERSON.getByName(s.userId).wipe(prefixOf(s));
    await this.#dropExpired("out:", true);
    const { appleRefresh: _, ...rest } = s;
    await this.ctx.storage.transaction(async (tx) => {
      await tx.put("state", { ...rest, status: "deleted" });
      // An upload from an object that died meanwhile could still land, so the old generation is swept once more.
      if (s.generation) { await tx.put(`sweep:${s.generation}`, prefixOf(s)); await tx.setAlarm(Date.now() + SWEEP_AFTER); }
      else await tx.deleteAlarm();
    });
  }

  override async alarm() { // a throw makes the platform retry it
    await this.#finish();
    for (const [key, prefix] of await this.ctx.storage.list<string>({ prefix: "sweep:" })) {
      await clearFiles(this.env, prefix);
      await this.ctx.storage.delete(key);
    }
  }
}

export async function clearFiles(env: Env, prefix: string) {
  for (;;) {
    const page = await env.MEDIA.list({ prefix, limit: 1000 });
    if (page.objects.length) await env.MEDIA.delete(page.objects.map((o) => o.key));
    if (!page.truncated) return;
  }
}
