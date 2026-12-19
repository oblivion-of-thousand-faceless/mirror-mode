// Request bodies of the API, checked before anything touches them.
import { z } from "zod";
import { isDate, isTime, isTimeZone } from "./core/time.ts";
import { About } from "./agents/about.ts";
import { ApiError } from "./http.ts";

const day = z.string().refine(isDate, "expected YYYY-MM-DD");
const clock = z.string().refine(isTime, "expected HH:MM");
const num = (min: number, max: number) => z.number().min(min).max(max).nullish();

export const LIMITS = { body: 10 * 1024 * 1024, photos: 4, photo: 2 * 1024 * 1024, audio: 5 * 1024 * 1024, text: 4000 };
export const PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const AUDIO_TYPES: Record<string, string> = { "audio/m4a": "m4a", "audio/x-m4a": "m4a", "audio/mp4": "m4a", "audio/aac": "aac", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/webm": "webm" };

export const MessageIn = z.object({
  id: z.uuid(), text: z.string().max(LIMITS.text).nullish(), about: About.nullish(),
  attachments: z.array(z.object({ kind: z.enum(["photo", "audio"]), mime: z.string().max(60), data: z.string(), durationSec: num(0, 3600) })).max(6).nullish(),
});
export const MePatch = z.object({
  timezone: z.string().max(60).refine(isTimeZone, "unknown time zone").nullish(), language: z.string().regex(/^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8}){0,3}$/).nullish(), theme: z.string().regex(/^[a-z]{2,20}$/).nullish(),
});
export const ConsentIn = z.object({ version: z.number().int().min(1).max(10_000), accepted: z.boolean(), healthToAi: z.boolean() });
export const HealthIn = z.object({
  days: z.array(z.object({
    date: day, sleepMinutes: num(0, 1440), bedtime: clock.nullish(), wake: clock.nullish(), hrvSdnnMs: num(1, 400), restingHr: num(20, 200), steps: num(0, 200_000), activeKcal: num(0, 20_000), weightKg: num(20, 400),
  })).max(400).default([]),
  workouts: z.array(z.object({ id: z.string().min(1).max(100), date: day, start: z.iso.datetime({ offset: true }), type: z.string().min(1).max(60), minutes: z.number().min(0).max(2880), kcal: num(0, 20_000) })).max(1000).default([]),
  deletedIds: z.array(z.string().max(100)).max(2000).default([]),
});

export function parse<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const i = r.error.issues[0]!;
  throw new ApiError("invalid", `${i.path.join(".") || "body"}: ${i.message}`);
}

/** Decodes an attachment and checks that its size and first bytes fit what it claims to be. */
export function decodeAttachment(a: { kind: "photo" | "audio"; mime: string; data: string }): { bytes: Uint8Array; ext: string; mime: string } {
  const mime = a.mime.toLowerCase().split(";")[0]!.trim(), ext = (a.kind === "photo" ? PHOTO_TYPES : AUDIO_TYPES)[mime];
  if (!ext) throw new ApiError("invalid", `This ${a.kind} type is not supported.`);
  const max = a.kind === "photo" ? LIMITS.photo : LIMITS.audio;
  if (a.data.length * 0.75 > max + 3) throw new ApiError("too_large", a.kind === "photo" ? "A photo can be at most 2 MB." : "A voice note can be at most 5 MB.");
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(a.data), (c) => c.charCodeAt(0));
  } catch {
    throw new ApiError("invalid", "An attachment is not valid base64.");
  }
  if (!bytes.length) throw new ApiError("invalid", "An attachment is empty.");
  const head = String.fromCharCode(...bytes.subarray(0, 12));
  const looksRight = { jpg: head.startsWith("\xff\xd8\xff"), png: head.startsWith("\x89PNG"), webp: head.startsWith("RIFF") && head.slice(8) === "WEBP" }[ext] ?? true;
  if (!looksRight) throw new ApiError("invalid", "A photo does not match its type.");
  return { bytes, ext, mime };
}
