// App shell: Today, Calendar, Body and Coach. Desktop: left rail; phone: bottom tabs. The coach is its own page.
import { createRoot } from "react-dom/client";
import { useAgent } from "agents/react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HomeState, Message } from "../server/home.ts";
import { Chat } from "./Chat.tsx";
import { Body } from "./Body.tsx";
import { Today } from "./Today.tsx";
import { Calendar, monthRange } from "./Calendar.tsx";
import type { Task } from "./tasks.tsx";
import "./theme.css";
import "./chat.css";
import "./me.css";
import "./layout.css";

type Route = "today" | "calendar" | "body" | "coach";
const ROUTES: { id: Route; label: string; icon: React.ReactNode }[] = [
  { id: "today", label: "Today", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M5.6 18.4a9 9 0 1 1 12.8 0" /><path d="M12 12l4-4" /></svg> },
  { id: "calendar", label: "Calendar", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg> },
  { id: "body", label: "Body", icon: <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="4.5" r="2.5" /><path d="M8 9.5c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2V15h-1.6l-.6 7h-3.6l-.6-7H8z" /></svg> },
  { id: "coach", label: "Coach", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M4 5h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" /><path d="M17 9h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v3l-4-3h-4" /></svg> },
];
const parseRoute = (): Route => {
  const h = location.hash.slice(1);
  return (["today", "calendar", "body", "coach"] as Route[]).includes(h as Route) ? (h as Route) : "today";
};

const mergeMessages = (a: Message[], b: Message[]) => {
  const byId = new Map(a.map((m) => [m.id, m]));
  for (const m of b) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) => x.seq - y.seq);
};

function App() {
  const [route, setRoute] = useState<Route>(parseRoute);
  const [online, setOnline] = useState<"connected" | "connecting" | "offline">("connecting");
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasOlder, setHasOlder] = useState(true);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const [chatVersion, setChatVersion] = useState(0);
  const [profileVersion, setProfileVersion] = useState(0);
  const [profile, setProfile] = useState<any>(null);
  const [draft, setDraft] = useState<string | null>(null);
  // Today's tasks are kept with the date they belong to, so a new day never shows yesterday's list.
  const [todayTasks, setTodayTasks] = useState<{ date: string; state: "loading" | "ok" | "error" | "stale"; tasks: Task[] }>({ date: "", state: "loading", tasks: [] });
  const [todayRetry, setTodayRetry] = useState(0);
  const [firstPlan, setFirstPlan] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [monthTasks, setMonthTasks] = useState<{ month: string; state: "loading" | "ok" | "error"; tasks: Task[] }>({ month: "", state: "loading", tasks: [] });
  const [retry, setRetry] = useState(0);
  const agent = useAgent<HomeState>({
    agent: "home",
    // ?home=test opens the test copy of the data (used for checks that must not touch the real journal);
    // ?home=demo opens the fictional demo data from scripts/seed-demo.mjs.
    name: ((h) => (h === "test" || h === "demo" ? h : "me"))(new URLSearchParams(location.search).get("home")),
    // Reconnecting reloads the history, so nothing sent while offline stays stuck on "Working…".
    onOpen: () => { setOnline("connected"); void loadRef.current?.(); },
    onClose: () => setOnline("offline"),
    onStateUpdate: (s) => { setChatVersion(s.chatVersion); setProfileVersion(s.profileVersion); },
  });

  const loadRef = useRef<(() => unknown) | null>(null);
  const [msgLoad, setMsgLoad] = useState<"loading" | "ok" | "error">("loading");
  // Only the latest history request may update the feed; a slow earlier one is ignored.
  const loadSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    return agent.stub.getMessages(0, 120)
      // Merge by id, so older pages the user loaded stay in the feed.
      .then((m: Message[]) => {
        if (seq !== loadSeq.current) return;
        // The latest page holds up to 120; fewer means the whole history is already here.
        if (m.length < 120) setHasOlder((h) => h && messagesRef.current.length > m.length);
        setMessages((prev) => mergeMessages(prev, m)); setMsgLoad("ok");
      })
      .catch(() => { if (seq === loadSeq.current) setMsgLoad("error"); });
  }, [agent]);
  loadRef.current = load;
  useEffect(() => { void load(); }, [load, chatVersion]);
  const [profileError, setProfileError] = useState(false);
  const [profileRetry, setProfileRetry] = useState(0);
  useEffect(() => {
    agent.stub.getProfile().then((p: any) => { setProfile(p); setProfileError(false); }).catch(() => setProfileError(true));
  }, [agent, profileVersion, profileRetry]);
  const date: string | undefined = profile?.date;
  useEffect(() => {
    if (!date) return;
    let live = true;
    setTodayTasks((t) => (t.date === date ? t : { date, state: "loading", tasks: [] }));
    agent.stub.getTasks(date, date)
      .then((tasks: Task[]) => { if (live) setTodayTasks({ date, state: "ok", tasks }); })
      .catch(() => { if (live) setTodayTasks((t) => (t.date === date && t.tasks.length ? { ...t, state: "stale" } : { date, state: "error", tasks: [] })); });
    agent.stub.firstPlanDate().then(setFirstPlan).catch(() => {});
    return () => { live = false; };
  }, [agent, date, profileVersion, todayRetry]);
  const shown = month ?? date?.slice(0, 7);
  useEffect(() => {
    if (!shown) return;
    const r = monthRange(shown);
    let live = true; // a late answer for a month the user already left is dropped
    setMonthTasks((m) => (m.month === shown ? m : { month: shown, state: "loading", tasks: [] }));
    agent.stub.getTasks(r.from, r.to)
      .then((tasks: Task[]) => { if (live) setMonthTasks({ month: shown, state: "ok", tasks }); })
      .catch(() => { if (live) setMonthTasks((m) => ({ ...m, month: shown, state: "error" })); });
    return () => { live = false; };
  }, [agent, shown, profileVersion, retry]);
  useEffect(() => {
    const on = () => { setRoute(parseRoute()); document.querySelector(".main")?.scrollTo(0, 0); };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  const go = (r: Route) => { location.hash = r; setRoute(r); document.querySelector(".main")?.scrollTo(0, 0); };
  const send = (m: any) => agent.stub.sendMessage(m).then(load);
  // "Ask" on a card opens the coach with a starter question about that card.
  const ask = (about: string) => { setDraft(`About ${about}: `); go("coach"); };

  const dot = { connected: "var(--good)", connecting: "var(--neutral)", offline: "var(--bad)" }[online];
  const chat = <Chat messages={messages} onSend={send} draft={draft} onDraftUsed={() => setDraft(null)} load={msgLoad} onRetry={() => { setMsgLoad("loading"); void load(); }} offline={online === "offline"}
    hasOlder={hasOlder} onLoadOlder={async () => {
      const first = messages[0];
      if (!first) return;
      const older: Message[] = await agent.stub.getMessages(0, 60, first.seq);
      if (older.length < 60) setHasOlder(false);
      setMessages((prev) => mergeMessages(prev, older));
    }} />;
  const title = ROUTES.find((r) => r.id === route)!.label;

  return (
    <div className="shell">
      <nav className="rail" aria-label="Sections">
        <span className="rail-mark" aria-hidden="true">m_</span>
        {ROUTES.map((r) => (
          <button key={r.id} className="rail-item" aria-current={route === r.id ? "page" : undefined} onClick={() => go(r.id)}>
            {r.icon}<span>{r.label}</span>
          </button>
        ))}
        <span className="rail-status" title={online}><span className="dot" style={{ background: dot }} /></span>
      </nav>

      <main className={`main ${route === "coach" ? "is-coach" : ""}`}>
        <header className="topbar">
          <span className="wordmark">{route === "today" ? "mirror_mode" : title}</span>
          <span className="status"><span className="dot" style={{ background: dot }} /><span className="label">{online}</span></span>
        </header>
        {route === "coach" ? <div className="coach-page">{chat}</div> : (
          <div className="page">
            {route === "today" && <Today profile={profile} profileError={profileError} onProfileRetry={() => { setProfileError(false); setProfileRetry((n) => n + 1); }} tasks={todayTasks.date === date ? todayTasks.tasks : []} load={todayTasks.date === date ? todayTasks.state : "loading"} onRetry={() => setTodayRetry((n) => n + 1)} onAsk={ask} onTalk={() => go("coach")} />}
            {route === "calendar" && !date && <p className="empty">{profileError ? <>Couldn't load the calendar. <button className="link" onClick={() => { setProfileError(false); setProfileRetry((n) => n + 1); }}>Retry</button></> : "Loading…"}</p>}
            {route === "calendar" && date && <Calendar today={date} month={shown!} onMonth={setMonth} picked={picked} onPick={setPicked} tasks={monthTasks.month === shown ? monthTasks.tasks : []} load={monthTasks.month === shown ? monthTasks.state : "loading"} onRetry={() => setRetry((n) => n + 1)} firstPlan={firstPlan} />}
            {route === "body" && <Body profile={profile} />}
            {!profile && route === "body" && <p className="empty">Loading…</p>}
          </div>
        )}
      </main>


      <nav className="tabs" aria-label="Sections">
        {ROUTES.map((r) => (
          <button key={r.id} className="tab" aria-current={route === r.id ? "page" : undefined} onClick={() => go(r.id)}>{r.icon}<span>{r.label}</span></button>
        ))}
      </nav>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
