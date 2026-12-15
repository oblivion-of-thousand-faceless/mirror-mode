import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Message, Step } from "../server/home.ts";

type Pending = { kind: "photo" | "audio"; mime: string; data: string; preview?: string };
type Send = (m: { id: string; text: string; coach: string | null; attachments: Pending[] }) => Promise<unknown>;

export const COACHES = [
  { slug: "gym", title: "Gym coach", color: "var(--load)" },
  { slug: "food", title: "Nutrition coach", color: "var(--deficit)" },
] as const;
const coachColor = (slug: string | null) => COACHES.find((c) => c.slug === slug)?.color ?? "var(--ink)";
const coachTitle = (slug: string | null) => COACHES.find((c) => c.slug === slug)?.title ?? "Coach";

/** **bold** is the only markup coaches use. */
function Rich({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>))}</>;
}

/** What a finished step recorded, in past tense; null for steps that only read. */
const DONE: [RegExp, string][] = [
  [/^Logging meal/, "Meal logged"], [/^Logging workout/, "Workout logged"], [/^Logging sets/, "Sets logged"], [/^Logging weight/, "Weight logged"],
  [/^Saving a note/, "Note saved"], [/^Logging sleep/, "Sleep logged"], [/^Estimating body/, "Body estimate saved"], [/^Updating journal/, "Journal updated"],
  [/^Ticking off a task/, "Task ticked off"], [/^Marking a task missed/, "Task marked missed"], [/^Updating a task/, "Task updated"], [/^Setting today's tasks/, "Plan updated"],
  [/^Setting the goal/, "Goal set"], [/ notes updated$/, ""], [/updating memory$/, "Coach notes updated"],
];
/** "" keeps the server's own wording (e.g. "Gym coach notes updated"). */
const pastTense = (label: string) => { const hit = DONE.find(([re]) => re.test(label)); return hit ? hit[1] || label : null; };

function Steps({ steps, running, stale, onRetry, offline }: { steps: Step[]; running: boolean; startedAt: string; stale?: boolean; onRetry?: () => void; offline?: boolean }) {
  if (running && offline) return <div className="steps-done" role="status"><span className="bad">Offline. Updates resume when you reconnect.</span></div>;
  // A reply still running while the history cannot refresh: say so instead of spinning forever.
  if (running && stale) return <div className="steps-done" role="alert"><span className="bad">Couldn't refresh.</span> <button className="link" onClick={onRetry}>Retry</button></div>;
  if (running && !steps.length) return <div className="steps-live" role="status"><span className="spin" aria-hidden="true" />Working…</div>;
  if (!steps.length) return null;
  if (running) {
    const current = steps.findLast((s) => s.state === "running");
    // Only a step that is really running gets its name; between steps and for internal routing it is "Working…".
    const label = !current || /^(Reading your message|Handing off|Asking )/.test(current.label) ? "Working" : current.label;
    return <div className="steps-live" role="status"><span className="spin" aria-hidden="true" />{label}…</div>;
  }
  const failed = steps.filter((s) => s.state === "error");
  const done = [...new Set(steps.filter((s) => s.state === "done").map((s) => pastTense(s.label)).filter(Boolean))] as string[];
  if (!done.length && !failed.length) return null;
  return (
    <div className="steps-done">
      {done.map((d) => <span key={d} className="ok">✓ {d}</span>)}
      {failed.map((f) => <span key={f.id} className="bad">Couldn't finish: {f.label.toLowerCase()}</span>)}
    </div>
  );
}

function Bubble({ m, steps, old }: { m: Message; steps?: { steps: Step[]; running: boolean; startedAt: string; stale?: boolean; onRetry?: () => void; offline?: boolean; failed?: boolean }; old?: boolean }) {
  const photos = m.attachments.filter((a) => a.kind === "photo");
  const audio = m.attachments.find((a) => a.kind === "audio");
  if (m.role === "user") {
    return (
      <div className={`row user ${old ? "old" : ""}`} data-mid={m.id}>
        {photos.length > 0 && <div className={`photos ${photos.length === 1 ? "one" : "many"}`}>{photos.map((p) => <img key={p.key} src={`/${p.key}`} alt="Photo you sent" loading="lazy" />)}</div>}
        {audio && <audio controls preload="none" src={`/${audio.key}`} style={{ maxWidth: "85%" }} />}
        {(m.text || m.transcript) && <div className="bubble">{m.text || m.transcript}</div>}
        {steps && <Steps {...steps} />}
        {audio && steps?.failed && (
          <div className="steps-done" role="alert"><span className="bad">Couldn't process this voice note.</span>{" "}
            <button className="link" onClick={() => (document.querySelector(".composer .act") as HTMLElement | null)?.focus()}>Record again</button></div>
        )}
      </div>
    );
  }
  if (m.status === "processing" && !m.text) return null;
  return (
    <div className={`row coach ${old ? "old" : ""}`} data-mid={m.id}>
      <div className={`bubble ${m.status === "error" ? "error" : ""}`}>
        <span className="who label" style={{ color: coachColor(m.coach) }}>{coachTitle(m.coach)}</span>
        <Rich text={m.text} />
      </div>
    </div>
  );
}

/** Photos are shrunk to 1600 px JPEG on the phone before upload, like the native app did. */
async function shrink(file: File): Promise<Pending> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.82);
  return { kind: "photo", mime: "image/jpeg", data: url.split(",")[1], preview: url };
}

type Payload = Parameters<Send>[0];
type OutItem = { payload: Payload; previews: string[]; state: "sending" | "sent" | "failed" };
/** The outbox: messages on their way to the server. It lives outside the components, so leaving the Coach tab loses nothing. */
const OUTBOX = new Map<string, OutItem>();
const outboxListeners = new Set<() => void>();
const outboxChanged = () => outboxListeners.forEach((f) => f());
function useOutbox() {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); outboxListeners.add(f); return () => { outboxListeners.delete(f); }; }, []);
  return [...OUTBOX.values()];
}
/** Sends one outbox item; on failure it stays with a Retry next to the message. Each item tracks its own state. */
async function deliver(onSend: Send, id: string) {
  const item = OUTBOX.get(id);
  if (!item) return;
  item.state = "sending"; outboxChanged();
  // Accepted messages stay here until the history shows them, so a failed refresh never hides one.
  try { await onSend(item.payload); item.state = "sent"; } catch { item.state = "failed"; }
  outboxChanged();
}

/** The unsent draft survives switching tabs. */
const DRAFT: { text: string; files: Pending[]; coach: string | null; preparing: boolean; photoError: string | null } = { text: "", files: [], coach: null, preparing: false, photoError: null };

function Composer({ onSend, draft, onDraftUsed }: { onSend: Send; draft?: string | null; onDraftUsed?: () => void }) {
  const [text, setText] = useState(DRAFT.text);
  const [files, setFiles] = useState<Pending[]>(DRAFT.files);
  const [coach, setCoach] = useState<string | null>(DRAFT.coach);
  useEffect(() => { DRAFT.text = text; DRAFT.files = files; DRAFT.coach = coach; }, [text, files, coach]);
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const showCoaches = text.startsWith("/") && !coach;
  const hasContent = text.trim().length > 0 || files.length > 0;

  // A card's "Ask" puts a starter question into the field; the user finishes it.
  useEffect(() => {
    if (!draft) return;
    // "Ask" adds its context in front of whatever the user already typed.
    setText((t) => (t.trim() ? `${draft}${t}` : draft)); onDraftUsed?.();
    requestAnimationFrame(() => { const el = area.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }, [draft, onDraftUsed]);

  useLayoutEffect(() => {
    const el = area.current;
    if (el) { el.style.height = "auto"; el.style.height = `${Math.min(140, el.scrollHeight)}px`; }
  }, [text]);

  // Messages that failed to send are kept whole (voice notes too), survive switching tabs, and retry with the same id.
  const [preparing, setPreparing] = useState(DRAFT.preparing);
  // Came back while photos from an earlier visit were still being prepared: pick them up when ready.
  useEffect(() => {
    if (!DRAFT.preparing) return;
    const t = setInterval(() => { if (!DRAFT.preparing) { setFiles(DRAFT.files); setPreparing(false); setPhotoErrorState(DRAFT.photoError); clearInterval(t); } }, 250);
    return () => clearInterval(t);
  }, []);
  const [preparingVoice, setPreparingVoice] = useState(false);
  const send = async (extra: Pending[] = []) => {
    const all = [...files, ...extra];
    if ((!text.trim() && !all.length) || preparing) return;
    const payload = { id: crypto.randomUUID(), text: text.trim(), coach, attachments: all.map(({ preview, ...a }) => a) };
    // The message shows in the feed at once as "Sending…"; the field is free for the next one.
    OUTBOX.set(payload.id, { payload, previews: all.filter((a) => a.preview).map((a) => a.preview!), state: "sending" });
    setText(""); setFiles([]); setCoach(null);
    await deliver(onSend, payload.id);
  };

  const cancelled = useRef(false);
  const recRef = useRef<MediaRecorder | null>(null);
  const [recSecs, setRecSecs] = useState(0);
  useEffect(() => {
    recRef.current = rec;
    if (!rec) return;
    setRecSecs(0);
    const t = setInterval(() => setRecSecs((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [rec]);
  // Leaving the tab stops the microphone without sending.
  const sending = useRef(false);
  useEffect(() => () => { const r = recRef.current; if (r && r.state === "recording" && !sending.current) { cancelled.current = true; r.stop(); } }, []);
  const cancelRec = () => { if (rec && rec.state === "recording" && !sending.current) { cancelled.current = true; rec.stop(); } };
  const [micError, setMicError] = useState<string | null>(null);
  const [photoError, setPhotoErrorState] = useState<string | null>(DRAFT.photoError);
  const setPhotoError = (e: string | null) => { DRAFT.photoError = e; setPhotoErrorState(e); };
  const [asking, setAsking] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const toggleRec = async () => {
    if (rec) { if (rec.state === "recording") { sending.current = true; setPreparingVoice(true); rec.stop(); } return; }
    if (asking) return;
    sending.current = false;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) { setMicError("Voice notes aren't supported in this browser. Type instead."); return; }
    cancelled.current = false;
    setMicError(null); setAsking(true);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setAsking(false);
      setMicError("Microphone access is blocked. Allow it in the browser's site settings, or type instead.");
      return;
    }
    setAsking(false);
    // The user left the tab while the browser was asking: release the microphone at once.
    if (!alive.current) { stream.getTracks().forEach((t) => t.stop()); return; }
    let r: MediaRecorder;
    try {
      const mime = ["audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t)) ?? "";
      r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      setMicError("Couldn't start recording. Try again.");
      return;
    }
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      if (cancelled.current) { setRec(null); setPreparingVoice(false); return; }
      // Ended without the user pressing stop (the audio track dropped), or nothing captured.
      if (!sending.current || !chunks.some((c) => c.size > 0)) { setRec(null); setPreparingVoice(false); setMicError("Recording interrupted. Try again."); return; }
      setPreparingVoice(true); setRec(null);
      const blob = new Blob(chunks, { type: r.mimeType || "audio/mp4" });
      let data: string;
      try {
        data = await new Promise<string>((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1]); fr.onerror = bad; fr.readAsDataURL(blob); });
      } catch {
        setPreparingVoice(false); setMicError("Couldn't prepare the voice note. Try again."); return;
      }
      // The voice note goes alone; a draft typed meanwhile stays in the field.
      const payload = { id: crypto.randomUUID(), text: "", coach, attachments: [{ kind: "audio" as const, mime: blob.type.split(";")[0], data }] };
      OUTBOX.set(payload.id, { payload, previews: [], state: "sending" });
      setPreparingVoice(false);
      await deliver(onSend, payload.id);
    };
    try { r.start(); } catch { stream.getTracks().forEach((t) => t.stop()); setMicError("Couldn't start recording. Try again."); return; }
    setRec(r);
  };

  return (
    <>
    {photoError && <p className="send-failed" role="alert">{photoError}</p>}
    {preparing && <p className="send-note" role="status">Preparing photos…</p>}
    {micError && <p className="send-failed" role="alert">{micError}</p>}
    <div className="composer">
      {showCoaches && (
        <div className="coaches" role="listbox" aria-label="Coaches">
          {COACHES.map((c) => (
            <button key={c.slug} role="option" aria-selected="false" onClick={() => { setCoach(c.slug); setText(""); area.current?.focus(); }}>
              <span className="badge" style={{ background: c.color }}>{c.slug[0].toUpperCase()}</span>
              <span><span className="mono">/{c.slug}</span><br /><span className="label" style={{ textTransform: "none", letterSpacing: 0 }}>{c.title}</span></span>
            </button>
          ))}
        </div>
      )}
      <button className="plus" aria-label="Add a photo" disabled={preparing} onClick={() => fileRef.current?.click()}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
      </button>
      <input ref={fileRef} id="photo-input" type="file" accept="image/*" multiple hidden onChange={async (e) => {
        setPreparing(true); DRAFT.preparing = true;
        const results = await Promise.allSettled([...(e.target.files ?? [])].map(shrink));
        const ok = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
        // Written to the shared draft too, so photos are ready even if the user switched tabs meanwhile.
        DRAFT.files = [...DRAFT.files, ...ok]; DRAFT.preparing = false;
        const bad = results.length - ok.length;
        setPhotoError(bad ? `${ok.length ? `${ok.length} photo${ok.length > 1 ? "s" : ""} added. ` : ""}${bad} couldn't be added. Try a JPEG or PNG.` : null);
        setFiles(DRAFT.files); setPreparing(false);
        e.target.value = "";
      }} />
      <div className="field">
        {(coach || files.length > 0) && (
          <div className="chips">
            {coach && <button className="chip" onClick={() => setCoach(null)} aria-label={`Remove ${coach}`}><span style={{ color: coachColor(coach) }}>/{coach}</span> ×</button>}
            {files.length > 0 && <div className="thumbs">{files.map((f, i) => (
              <span key={i} className="thumb"><img src={f.preview} alt="" /><button aria-label={`Remove photo ${i + 1}`} onClick={() => setFiles((x) => x.filter((_, j) => j !== i))}>×</button></span>
            ))}</div>}
          </div>
        )}
        {preparingVoice ? (
          <div className="rec-row" role="status"><span className="spin" aria-hidden="true" />Preparing voice note…</div>
        ) : rec ? (
          <div className="rec-row"><span className="sr-only" role="status">Recording started</span><span className="rec-dot" aria-hidden="true" />Recording <span role="timer" aria-live="off">{Math.floor(recSecs / 60)}:{String(recSecs % 60).padStart(2, "0")}</span></div>
        ) : preparingVoice ? (
          <div className="rec-row" role="status"><span className="spin" aria-hidden="true" />Preparing voice note…</div>
        ) : asking ? (
          <div className="rec-row" role="status">Waiting for microphone access…</div>
        ) : <textarea id="composer-text" ref={area} rows={1} value={text} placeholder="Message your coaches" aria-label="Message"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !("ontouchstart" in window)) { e.preventDefault(); void send(); } }} />}
      </div>
      {rec && !preparingVoice && <button className="rec-cancel" onClick={cancelRec}>Cancel</button>}
      <button className={`act ${rec ? "rec" : ""}`} disabled={asking || preparingVoice || (preparing && !rec)} aria-label={rec ? "Stop and send voice note" : hasContent ? "Send" : "Record a voice note"} onClick={() => (rec ? void toggleRec() : hasContent ? void send() : void toggleRec())}>
        {rec ? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" /></svg>
        ) : hasContent ? (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
        ) : (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><path d="M12 17.5V21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        )}
      </button>
    </div>
    </>
  );
}

/** "Today", "Yesterday" or "Mon 30 Nov", in the browser's time zone. */
function dayLabel(iso: string) {
  const d = new Date(iso), key = (x: Date) => x.toDateString();
  const now = new Date(), y = new Date(now.getTime() - 864e5);
  if (key(d) === key(now)) return "Today";
  if (key(d) === key(y)) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

export function Chat({ messages, onSend, draft, onDraftUsed, load = "ok", onRetry, offline = false, hasOlder = false, onLoadOlder }: {
  messages: Message[]; onSend: Send; draft?: string | null; onDraftUsed?: () => void; load?: "loading" | "ok" | "error"; onRetry?: () => void; offline?: boolean;
  hasOlder?: boolean; onLoadOlder?: () => Promise<void>;
}) {
  const [olderState, setOlderState] = useState<"idle" | "loading" | "error">("idle");
  const seqOf = new Map(messages.map((m) => [m.id, m.seq]));
  // Loading older history keeps the reading position: the same message stays under the user's eyes.
  const loadOlder = async () => {
    const el = box.current;
    if (!el || !onLoadOlder) return;
    setOlderState("loading"); stick.current = false;
    try { await onLoadOlder(); setOlderState("idle"); } catch { setOlderState("error"); return; }
    // Anchor on the first message visible now (taken after the wait, so scrolling meanwhile is respected).
    const top = el.getBoundingClientRect().top;
    const anchor = [...el.querySelectorAll<HTMLElement>("[data-mid]")].find((n) => n.getBoundingClientRect().bottom > top);
    const offset = anchor ? anchor.getBoundingClientRect().top - top : 0;
    const id = anchor?.dataset.mid;
    requestAnimationFrame(() => {
      const again = id ? el.querySelector<HTMLElement>(`[data-mid="${id}"]`) : null;
      if (again) el.scrollTop += again.getBoundingClientRect().top - top - offset;
    });
  };
  const box = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [unseen, setUnseen] = useState(false);
  // A reply that becomes readable while the user reads older messages gets a button instead of a jump.
  const unseenId = useRef<string | null>(null);
  const toBottom = () => {
    const el = box.current, node = unseenId.current ? el?.querySelector(`[data-mid="${unseenId.current}"]`) : null;
    if (node) (node as HTMLElement).scrollIntoView({ behavior: "smooth", block: "start" });
    else if (el) { stick.current = true; el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }); }
    setUnseen(false);
  };
  const sendAndFollow: Send = async (m) => { stick.current = true; setUnseen(false); return onSend(m); };
  // Messages already there when the chat opens appear at once; only new ones slide in.
  const seen = useRef<Set<string> | null>(null);
  if (seen.current == null && messages.length) seen.current = new Set(messages.map((m) => m.id)); // follow new messages unless the user scrolled up to read

  // Photos and the step cards change the feed's height after render; keep the bottom in view while sticking.
  useEffect(() => {
    const el = box.current, f = feed.current;
    if (!el || !f) return;
    const toBottom = () => { if (stick.current) el.scrollTop = el.scrollHeight; };
    // The feed growing and the visible area shrinking (phone keyboard, a taller draft) both keep the bottom in view.
    const ro = new ResizeObserver(toBottom);
    ro.observe(f);
    ro.observe(el);
    toBottom();
    return () => ro.disconnect();
  }, []);

  const outbox = useOutbox();
  // A reply is "new" when we saw it unfinished and it is now finished, or when it first appears finished and newer than
  // everything seen so far. Older pages (lower seq) join silently. Each new reply is announced and may raise "New reply ↓".
  const [announce, setAnnounce] = useState<{ id: number; text: string }>({ id: 0, text: "" });
  const seenStatus = useRef<Map<string, string> | null>(null);
  const statusKey = messages.filter((m) => m.role === "coach").map((m) => `${m.id}:${m.status}:${m.text ? 1 : 0}`).join(",");
  useEffect(() => {
    if (load !== "ok") return;
    const coachMsgs = messages.filter((m) => m.role === "coach");
    if (seenStatus.current == null) { seenStatus.current = new Map(coachMsgs.map((m) => [m.id, m.status])); return; }
    const prev = seenStatus.current;
    const newest = Math.max(0, ...coachMsgs.filter((m) => prev.has(m.id)).map((m) => m.seq));
    const fresh = coachMsgs.filter((m) => m.status !== "processing" && m.text && (prev.get(m.id) === "processing" || (!prev.has(m.id) && m.seq > newest)));
    for (const m of coachMsgs) prev.set(m.id, m.status);
    if (!fresh.length) return;
    const lines = fresh.map((m) => {
      // A message of its own (morning plan, plan change) is read out as its text.
      if (!m.replyTo) return m.text.replace(/\*\*/g, "").split("\n").join(". ");
      const ok = [...new Set(m.steps.filter((st) => st.state === "done").map((st) => pastTense(st.label)).filter(Boolean))];
      const bad = m.steps.filter((st) => st.state === "error").map((st) => `couldn't finish ${st.label.toLowerCase()}`);
      return [...ok, ...bad].join(", ") || (m.status === "error" ? "The coach couldn't reply" : "Coach replied");
    });
    if (lines.length) setAnnounce((a) => ({ id: a.id + 1, text: `${lines.join(". ")}.` }));
    if (stick.current) return;
    const target = fresh.at(-1)!.id;
    requestAnimationFrame(() => {
      const el = box.current, node = el?.querySelector(`[data-mid="${target}"]`) as HTMLElement | null;
      if (el && node && node.getBoundingClientRect().top > el.getBoundingClientRect().bottom - 8) { unseenId.current = target; setUnseen(true); }
    });
  }, [statusKey, load]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = new Set(messages.map((m) => m.id));
  // Once the history has a sent message, the outbox copy is done.
  useEffect(() => { let changed = false; for (const [id, o] of OUTBOX) if (o.state === "sent" && ids.has(id)) { OUTBOX.delete(id); changed = true; } if (changed) outboxChanged(); });
  // Each reply's steps show under the user's message it answers.
  const replies = new Map(messages.filter((m) => m.replyTo).map((m) => [m.replyTo!, m]));
  return (
    <>
      <div className="content" ref={box} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; if (stick.current) setUnseen(false); }}>
        <div className="feed" ref={feed}>
          {hasOlder && messages.length > 0 && (
            <button className="older" onClick={() => void loadOlder()} disabled={olderState === "loading"}>
              {olderState === "loading" ? "Loading…" : olderState === "error" ? "Couldn't load. Try again" : "Load older messages"}
            </button>
          )}
          {load === "loading" && messages.length === 0 && <p className="empty">Loading messages…</p>}
          {load === "error" && messages.length === 0 && <p className="empty">Couldn't load messages. <button className="link" onClick={onRetry}>Retry</button></p>}
          {load === "ok" && messages.length === 0 && <p className="empty">Tell your coaches what you ate, did or felt, in your own words. For example: “I slept 7 hours and woke up tired.” Photos and voice notes work too.</p>}
          {messages.map((m, i) => {
            const r = m.role === "user" ? replies.get(m.id) : undefined;
            const day = dayLabel(m.createdAt), prev = i > 0 ? dayLabel(messages[i - 1].createdAt) : null;
            const sep = day !== prev ? <div className="day-sep" key={`d-${m.id}`}><span>{day}</span></div> : null;
            return [sep, <Bubble key={m.id} old={seen.current?.has(m.id) ?? true} m={m} steps={r ? { steps: r.steps, running: r.status === "processing", startedAt: r.createdAt, stale: load === "error", onRetry, offline, failed: r.status === "error" } : undefined} />];
          })}
          {outbox.filter((o) => !ids.has(o.payload.id)).map((o) => (
            <div key={o.payload.id} className="row user">
              {o.previews.length > 0 && <div className={`photos ${o.previews.length === 1 ? "one" : "many"}`}>{o.previews.map((src, i) => <img key={i} src={src} alt="Photo you are sending" />)}</div>}
              {o.payload.attachments.some((a) => a.kind === "audio") && <div className="bubble">Voice note</div>}
              {o.payload.text && <div className="bubble pending">{o.payload.text}</div>}
              {o.state !== "failed"
                ? o.state === "sent" && offline
                  ? <div className="steps-done" role="status"><span className="bad">Offline. Updates resume when you reconnect.</span></div>
                  : o.state === "sent" && load === "error"
                  ? <div className="steps-done" role="alert"><span className="bad">Couldn't refresh.</span> <button className="link" onClick={onRetry}>Retry</button></div>
                  : <div className="steps-live" role="status"><span className="spin" aria-hidden="true" />{o.state === "sending" ? "Sending…" : "Working…"}</div>
                : <div className="steps-done" role="alert"><span className="bad">Not sent.</span> <button className="link" onClick={() => void deliver(onSend, o.payload.id)}>Retry</button></div>}
            </div>
          ))}
        </div>
      </div>
      <div className="sr-only" role="status" aria-live="polite"><span key={announce.id}>{announce.text}</span></div>
      {unseen && <button className="new-reply" onClick={toBottom}>New reply ↓</button>}
      <Composer onSend={sendAndFollow} draft={draft} onDraftUsed={onDraftUsed} />
    </>
  );
}
