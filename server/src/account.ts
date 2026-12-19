// The gate in front of a person's data. It outlives that data, so a token from before a deletion can never open the next account.
import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.ts";

type State = { epoch: string; status: "active" | "deleting" | "deleted"; createdAt: string; userId: string };

export class Account extends DurableObject<Env> {
  async #state() { return (await this.ctx.storage.get<State>("state")) ?? null; }

  /** Creates or revives the account. Only the sign-in routes call this. Returns null while a deletion is still running. */
  async open(userId: string): Promise<{ epoch: string; isNew: boolean } | null> {
    const s = await this.#state();
    if (s?.status === "active") return { epoch: s.epoch, isNew: false };
    if (s?.status === "deleting") return null;
    const next: State = { epoch: crypto.randomUUID(), status: "active", createdAt: new Date().toISOString(), userId };
    await this.ctx.storage.put("state", next);
    return { epoch: next.epoch, isNew: true };
  }

  async check(epoch: string, jti: string): Promise<boolean> {
    const s = await this.#state();
    return s?.status === "active" && s.epoch === epoch && !(await this.ctx.storage.get(`out:${jti}`));
  }

  async signOut(jti: string, exp: number, everywhere: boolean) {
    const s = await this.#state();
    if (!s || s.status !== "active") return;
    if (everywhere) {
      await this.ctx.storage.put("state", { ...s, epoch: crypto.randomUUID() });
      return;
    }
    await this.ctx.storage.put(`out:${jti}`, exp);
    const now = Date.now() / 1000;
    const stale = [...(await this.ctx.storage.list<number>({ prefix: "out:" }))].filter(([, e]) => e < now).map(([k]) => k);
    if (stale.length) await this.ctx.storage.delete(stale.slice(0, 128));
  }

  /** The epoch changes first, so nothing new can come in while the data is being removed. */
  async remove() {
    const s = await this.#state();
    if (!s || s.status === "deleted") return;
    await this.ctx.storage.put("state", { ...s, epoch: crypto.randomUUID(), status: "deleting" });
    // If this call dies half way, the alarm finishes the job.
    await this.ctx.storage.setAlarm(Date.now() + 60_000);
    await this.#finish(s.userId);
  }

  async #finish(userId: string) {
    await this.env.PERSON.getByName(userId).wipe(userId);
    const s = await this.#state();
    if (s) await this.ctx.storage.put("state", { ...s, status: "deleted" });
    const out = [...(await this.ctx.storage.list({ prefix: "out:" })).keys()];
    for (let i = 0; i < out.length; i += 128) await this.ctx.storage.delete(out.slice(i, i + 128));
    await this.ctx.storage.deleteAlarm();
  }

  override async alarm() {
    const s = await this.#state();
    if (s?.status === "deleting") await this.#finish(s.userId); // a throw makes the platform retry the alarm
  }
}
