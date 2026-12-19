// Errors and JSON bodies shared by the Worker and the Durable Objects.

const STATUS = {
  unauthorized: 401, forbidden: 403, not_found: 404, invalid: 400, too_large: 413, limit: 429, consent_required: 403, conflict: 409, unavailable: 503,
} as const;
export type ErrorCode = keyof typeof STATUS;

export class ApiError extends Error {
  constructor(readonly code: ErrorCode, message: string, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
  get status() { return STATUS[this.code]; }
  get body() { return { error: { code: this.code, message: this.message, ...this.extra } }; }
}

/** Plain data, because error classes do not survive a Durable Object call. */
export type Reply = { status: number; body: unknown };

export async function toReply(work: () => unknown | Promise<unknown>): Promise<Reply> {
  try {
    const body = await work();
    return body === undefined ? { status: 204, body: null } : body instanceof Accepted ? { status: 202, body: body.body } : { status: 200, body };
  } catch (e) {
    if (e instanceof ApiError) return { status: e.status, body: e.body };
    // The message may quote user content, so only its kind is logged.
    console.error("unexpected", (e as Error).name, (e as Error).stack?.split("\n")[1]?.trim());
    return { status: 503, body: { error: { code: "unavailable", message: "Something went wrong on the server. Try again." } } };
  }
}
export class Accepted { constructor(readonly body: unknown) {} }

const NO_STORE = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
export const respond = (r: Reply) => (r.status === 204 ? new Response(null, { status: 204, headers: NO_STORE }) : Response.json(r.body, { status: r.status, headers: NO_STORE }));

/** Reads at most `max` bytes and stops early, so a missing or false Content-Length cannot fill the memory. */
export async function readLimited(req: Request, max: number): Promise<Uint8Array> {
  if (Number(req.headers.get("content-length") ?? 0) > max) throw new ApiError("too_large", "The request is too large.");
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new ApiError("too_large", "The request is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

export async function readJson(req: Request, max: number): Promise<unknown> {
  const bytes = await readLimited(req, max);
  if (!bytes.byteLength) return {};
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ApiError("invalid", "The body is not valid JSON.");
  }
}
