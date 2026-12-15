// What happens to one chat message: save files, transcribe, route to a coach, stream steps, reply, hand off.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import { paths, type Config } from "./config.ts";
import { describeTool, runCoach } from "./claude.ts";
import { getMessage, insertMessage, updateMessage, type Attachment, type Message, type Step } from "./db.ts";
import { listCoaches } from "./home.ts";
import { journalDate, localParts } from "./time.ts";
import { transcribe } from "./transcribe.ts";

export const bus = new EventEmitter();
bus.setMaxListeners(50);
const emit = (m: Message) => bus.emit("message", m);

export type IncomingAttachment = { kind: "photo" | "audio"; mime: string; data: string };
export type Incoming = { id?: string; thread?: string; text?: string; coach?: string | null; attachments?: IncomingAttachment[] };

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "audio/m4a": "m4a", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/wav": "wav", "audio/mpeg": "mp3" };

class Steps {
  private list: Step[] = [];
  private replyId: string;
  constructor(replyId: string) {
    this.replyId = replyId;
  }
  start(label: string, detail?: string, parallel = false) {
    const last = this.list.at(-1);
    if (last && last.label === label && last.state === "running") return last.id;
    if (!parallel) this.finishRunning();
    const id = randomUUID();
    this.list.push({ id, label, state: "running", detail });
    this.flush();
    return id;
  }
  done(id?: string, detail?: string) {
    const s = id ? this.list.find((x) => x.id === id) : this.list.findLast((x) => x.state === "running");
    if (s) {
      s.state = "done";
      if (detail) s.detail = detail;
    }
    this.flush();
  }
  fail(detail: string) {
    const s = this.list.findLast((x) => x.state === "running");
    if (s) {
      s.state = "error";
      s.detail = detail;
    } else this.list.push({ id: randomUUID(), label: "Failed", state: "error", detail });
    this.flush();
  }
  finishRunning() {
    for (const s of this.list) if (s.state === "running") s.state = "done";
  }
  all() {
    return this.list;
  }
  flush() {
    emit(updateMessage(this.replyId, { steps: [...this.list] }));
  }
}

export function accept(cfg: Config, inc: Incoming): Message {
  const id = inc.id ?? randomUUID();
  const existing = getMessage(id);
  if (existing) return existing; // idempotent: the phone may retry the same message
  const date = journalDate(cfg.timezone);
  const dir = join(paths.inbox, date);
  mkdirSync(dir, { recursive: true });
  const attachments: Attachment[] = (inc.attachments ?? []).map((a, i) => {
    const file = join(dir, `${id}-${i + 1}.${EXT[a.mime] ?? (a.kind === "photo" ? "jpg" : "m4a")}`);
    writeFileSync(file, Buffer.from(a.data, "base64"));
    return { kind: a.kind, file, mime: a.mime };
  });
  const user = insertMessage({ id, thread: inc.thread ?? "main", role: "user", coach: inc.coach ?? null, text: (inc.text ?? "").trim(), transcript: null, attachments, status: "processing", steps: [], replyTo: null });
  emit(user);
  void handle(cfg, user, date).catch((e) => console.error("pipeline", e));
  return user;
}

function parseSlash(text: string, explicit: string | null) {
  const m = /^\/\s*([a-z0-9-]+)\s*([\s\S]*)$/i.exec(text);
  if (!m) return { command: explicit ? "coach" : "orchestrator", coach: explicit ?? "orchestrator", rest: text };
  const name = m[1].toLowerCase();
  if (name === "coaches") return { command: "coaches", coach: "orchestrator", rest: "" };
  return { command: "coach", coach: name, rest: m[2] };
}

type CrossNote = { from: string; to: string; why: string; ask: string };

/** Notes one coach leaves for another, e.g. food → gym after an over-plan day. */
function readCrossNotes(messageId: string): CrossNote[] {
  const prefix = `${messageId}.`;
  return readdirSync(paths.outbox)
    .filter((f) => f.startsWith(prefix) && f.includes("-to-") && f.endsWith(".json"))
    .flatMap((f) => {
      try {
        const [from, to] = f.slice(prefix.length, -5).split("-to-");
        const j = JSON.parse(readFileSync(join(paths.outbox, f), "utf8"));
        return [{ from, to, why: String(j.why ?? ""), ask: String(j.ask ?? "") }];
      } catch {
        return [];
      }
    })
    .filter((n) => isCoach(n.to) && n.to !== n.from);
}

async function handle(cfg: Config, user: Message, date: string) {
  const route = parseSlash(user.text, user.coach);
  const reply = insertMessage({ id: randomUUID(), thread: user.thread, role: "coach", coach: route.coach, text: "", transcript: null, attachments: [], status: "processing", steps: [], replyTo: user.id });
  emit(reply);
  const steps = new Steps(reply.id);
  const finish = (text: string, status: Message["status"] = "done") => {
    steps.finishRunning();
    emit(updateMessage(reply.id, { text, status, steps: steps.all() }));
    emit(updateMessage(user.id, { status }));
  };

  try {
    // 1. Voice → text
    let transcript = "";
    if (user.attachments.some((a) => a.kind === "audio")) {
      const sid = steps.start("Transcribing voice note");
      const parts: string[] = [];
      const updated: Attachment[] = [];
      for (const a of user.attachments) {
        if (a.kind !== "audio") {
          updated.push(a);
          continue;
        }
        const t = await transcribe(cfg, a.file);
        parts.push(t.text);
        updated.push({ ...a, durationSec: t.durationSec });
      }
      transcript = parts.join(" ");
      steps.done(sid);
      emit(updateMessage(user.id, { transcript, attachments: updated }));
    }
    const body = [user.text.replace(/^\/\s*[a-z0-9-]+\s*/i, ""), transcript].filter(Boolean).join("\n");

    // 2. Commands the communicator answers itself
    if (route.command === "coaches") {
      return finish(listCoaches().filter((c) => c.slug !== "orchestrator").map((c) => `/${c.slug} · ${c.title}`).join("\n"));
    }

    // 3. Talk to a coach (orchestrator by default)
    if (!isCoach(route.coach)) return finish(`No coach /${route.coach}. Try /gym or /food.`, "error");
    const now = localParts(cfg.timezone);
    const photos = user.attachments.filter((a) => a.kind === "photo");
    const prompt = [
      `[Mirror_Mode message ${user.id}]`,
      `Now: ${now.weekday} ${now.date} ${now.time} (${cfg.timezone}). Journal date: ${date}. Home: ${paths.home}`,
      body ? `${cfg.userName}:\n${body}` : `${cfg.userName} sent attachments only.`,
      photos.length ? `Photos (read each one):\n${photos.map((p) => `- ${p.file}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const think = steps.start(route.coach === "orchestrator" ? "Reading your message" : `Asking ${coachTitle(route.coach)}`);
    const res = await runCoach(cfg, {
      coach: route.coach,
      date,
      prompt,
      model: route.coach === "orchestrator" ? cfg.models.orchestrator : cfg.models.coach,
      onTool: (e) => toolStep(steps, e),
    });
    steps.done(think);
    if (res.isError) return finish(res.text || "Claude returned an error.", "error");

    // 4. Hand-offs written by the orchestrator: coaches update their memory in parallel.
    const outbox = join(paths.outbox, `${user.id}.json`);
    let handoff: string[] = [];
    let goalSet = false;
    if (route.coach === "orchestrator" && existsSync(outbox)) {
      try {
        const j = JSON.parse(readFileSync(outbox, "utf8"));
        handoff = (j.coaches ?? []).filter((c: string) => isCoach(c) && c !== "orchestrator");
        goalSet = Boolean(j.goal);
      } catch {}
    }
    if (!handoff.length) return finish(res.text);

    steps.finishRunning();
    emit(updateMessage(reply.id, { text: res.text }));
    const task = goalSet
      ? `A new goal was set: read ${join(paths.home, "goal", "goal.json")} and look at the goal photo. Rebuild your plan for it (gym: memory/program.md with weekly split, sets, reps, loads, steps; food: memory/targets.md with kcal, protein, pace to the target weight). Then update memory/day/${date}.md and memory/next.md.`
      : `Read today's rows in ${paths.journalDb}, update your memory/day/${date}.md and memory/next.md.`;
    await Promise.all(
      handoff.map(async (c) => {
        const sid = steps.start(`${coachTitle(c)} updating memory`, undefined, true);
        try {
          const r = await runCoach(cfg, {
            coach: c,
            date,
            model: cfg.models.coach,
            prompt: `Hand-off from the orchestrator for message ${user.id} (journal date ${date}). ${cfg.userName} said:\n${body || "(photos only)"}\n\n${task}\nIf another coach should react, write ${paths.outbox}/${user.id}.${c}-to-<coach>.json as described in your CLAUDE.md. Reply with one dry line.`,
          });
          steps.done(sid, r.text.split("\n")[0].slice(0, 120));
        } catch (e) {
          steps.done(sid, `failed: ${(e as Error).message.slice(0, 80)}`);
        }
      }),
    );

    // 5. Coach-to-coach notes, e.g. food tells gym about an over-plan day. The adjusted plan lands in the chat.
    const notes = readCrossNotes(user.id);
    for (const n of notes) {
      const sid = steps.start(`${coachTitle(n.from)} → ${coachTitle(n.to)}`, n.why.slice(0, 120), true);
      try {
        const r = await runCoach(cfg, {
          coach: n.to,
          date,
          model: cfg.models.coach,
          prompt: `Note from the ${coachTitle(n.from)} (journal date ${date}).\nWhy: ${n.why}\nAsk: ${n.ask}\n\nAdjust your plan in memory/next.md so it stays comfortable: small, specific changes (extra steps, a short easy cardio block, one extra set), never punishment, never more than about 15% extra load, respect recovery and sleep. Then write the message ${cfg.userName} will read in the chat: at most 3 dry lines, numbers first, starting with what changed.`,
        });
        steps.done(sid);
        const extra = insertMessage({ id: randomUUID(), thread: user.thread, role: "coach", coach: n.to, text: r.text, transcript: null, attachments: [], status: "done", steps: [], replyTo: null });
        emit(extra);
      } catch (e) {
        steps.done(sid, `failed: ${(e as Error).message.slice(0, 80)}`);
      }
    }
    finish(res.text);
  } catch (e) {
    steps.fail((e as Error).message.slice(0, 200));
    finish(`Failed: ${(e as Error).message.slice(0, 200)}`, "error");
  }
}

function toolStep(steps: Steps, e: Parameters<typeof describeTool>[0]) {
  const label = describeTool(e);
  if (label) steps.start(label);
}

function isCoach(slug: string) {
  return listCoaches().some((c) => c.slug === slug);
}

function coachTitle(slug: string) {
  return listCoaches().find((c) => c.slug === slug)?.title ?? slug;
}
