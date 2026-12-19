// Time limits that clean up after themselves. A timer left running keeps a Durable Object in memory until it fires.

/** The result, or `late` after `ms`. */
export async function within<T>(work: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((ok) => { timer = setTimeout(() => ok(late), ms); })]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs work with a signal that fires when `outer` does or after `ms`. */
export async function withDeadline<T>(outer: AbortSignal, ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const own = new AbortController(), timer = setTimeout(() => own.abort(new Error("timeout")), ms);
  try {
    return await work(AbortSignal.any([outer, own.signal]));
  } finally {
    clearTimeout(timer);
  }
}
