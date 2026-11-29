import { useEffect, useMemo, useState } from "react";
import type { TodoItem } from "../types/models";

export type StudySession = { endedAt: string; durationMinutes: number; taskTitle: string | null };
type TimerStyle = "stopwatch" | "pomodoro";
type SavedState = { style: TimerStyle; mode: "focus" | "break"; remainingMs: number; endsAt: number | null; taskId: string; sessions: StudySession[] };
const STORAGE_KEY = "daymark.focus.v1";
const DEFAULT_STATE: SavedState = { style: "stopwatch", mode: "focus", remainingMs: 0, endsAt: null, taskId: "", sessions: [] };

function loadState(): SavedState {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const legacyTimer = parsed.mode !== undefined || parsed.remainingMs !== undefined;
    return { ...DEFAULT_STATE, ...parsed, style: parsed.style ?? (legacyTimer ? "pomodoro" : "stopwatch"), sessions: parsed.sessions ?? [] };
  } catch { return DEFAULT_STATE; }
}

function formatTime(milliseconds: number) {
  const seconds = Math.floor(Math.max(0, milliseconds) / 1000);
  return `${String(Math.floor(seconds / 3600)).padStart(2, "0")}:${String(Math.floor((seconds % 3600) / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function FocusPage({ tasks, onSessionsChange }: { tasks: TodoItem[]; onSessionsChange: (sessions: StudySession[]) => void }) {
  const [saved, setSaved] = useState<SavedState>(loadState);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); onSessionsChange(saved.sessions); }, [saved, onSessionsChange]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);

  const task = tasks.find((item) => item.id === saved.taskId) ?? null;
  const running = saved.endsAt !== null;
  const remaining = saved.style === "stopwatch"
    ? Math.max(0, running ? now - (saved.endsAt ?? now) : saved.remainingMs)
    : Math.max(0, running ? (saved.endsAt ?? now) - now : saved.remainingMs);
  const total = (saved.mode === "focus" ? 25 : 5) * 60_000;
  const progress = saved.style === "stopwatch" ? 1 - (remaining % 3_600_000) / 3_600_000 : 1 - remaining / total;
  const timeLabel = useMemo(() => formatTime(remaining), [remaining]);

  useEffect(() => {
    if (saved.style !== "pomodoro" || !running || remaining > 0) return;
    setSaved((current) => {
      const session = current.mode === "focus" ? [{ endedAt: new Date().toISOString(), durationMinutes: 25, taskTitle: tasks.find((item) => item.id === current.taskId)?.title ?? null }, ...current.sessions].slice(0, 250) : current.sessions;
      return { ...current, endsAt: null, remainingMs: (current.mode === "focus" ? 25 : 5) * 60_000, sessions: session };
    });
  }, [remaining, running, saved.style, saved.mode, tasks]);

  function start() {
    setSaved((state) => ({ ...state, endsAt: state.style === "stopwatch" ? Date.now() - state.remainingMs : Date.now() + state.remainingMs }));
  }
  function pause() {
    setSaved((state) => ({ ...state, endsAt: null, remainingMs: state.style === "stopwatch" ? Math.max(0, Date.now() - (state.endsAt ?? Date.now())) : Math.max(0, (state.endsAt ?? Date.now()) - Date.now()) }));
  }
  function reset() {
    setSaved((state) => ({ ...state, endsAt: null, remainingMs: state.style === "stopwatch" ? 0 : (state.mode === "focus" ? 25 : 5) * 60_000 }));
  }
  function changeStyle(style: TimerStyle) {
    setSaved((state) => ({ ...state, style, mode: "focus", endsAt: null, remainingMs: style === "stopwatch" ? 0 : 25 * 60_000 }));
  }
  function finish() {
    const minutes = Math.floor(remaining / 60_000);
    if (saved.style === "stopwatch" && minutes > 0) {
      setSaved((state) => ({ ...state, endsAt: null, remainingMs: 0, sessions: [{ endedAt: new Date().toISOString(), durationMinutes: minutes, taskTitle: task?.title ?? null }, ...state.sessions].slice(0, 250) }));
    } else if (saved.style === "pomodoro" && saved.mode === "focus" && running) {
      const elapsed = Math.floor((total - remaining) / 60_000);
      if (elapsed > 0) setSaved((state) => ({ ...state, endsAt: null, remainingMs: 25 * 60_000, sessions: [{ endedAt: new Date().toISOString(), durationMinutes: elapsed, taskTitle: task?.title ?? null }, ...state.sessions].slice(0, 250) }));
      else reset();
    } else reset();
  }

  return <div className="focus-page">
    <section className="panel focus-panel" aria-label="Study timer">
      <p className="eyebrow">YOUR STUDY TIME</p>
      <h2>{saved.style === "stopwatch" ? "Study timer" : saved.mode === "focus" ? "Focus" : "Break"}</h2>
      <div className="focus-modes" role="group" aria-label="Timer style"><button className={saved.style === "stopwatch" ? "selected" : ""} onClick={() => changeStyle("stopwatch")}>Stopwatch</button><button className={saved.style === "pomodoro" ? "selected" : ""} onClick={() => changeStyle("pomodoro")}>Pomodoro</button></div>
      {saved.style === "pomodoro" && <div className="focus-modes focus-break-modes" role="group" aria-label="Pomodoro interval"><button className={saved.mode === "focus" ? "selected" : ""} onClick={() => setSaved((state) => ({ ...state, mode: "focus", endsAt: null, remainingMs: 25 * 60_000 }))}>Focus · 25 min</button><button className={saved.mode === "break" ? "selected" : ""} onClick={() => setSaved((state) => ({ ...state, mode: "break", endsAt: null, remainingMs: 5 * 60_000 }))}>Break · 5 min</button></div>}
      <div className={`focus-clock ${running ? "is-running" : ""}`} aria-label={`${timeLabel} ${saved.style === "stopwatch" ? "elapsed" : "remaining"}`}><svg viewBox="0 0 220 220" aria-hidden="true"><circle className="focus-clock-track" cx="110" cy="110" r="96"/><circle className="focus-clock-progress" cx="110" cy="110" r="96" pathLength="1" style={{ strokeDashoffset: 1 - progress }}/></svg><strong>{timeLabel}</strong><span>{saved.style === "stopwatch" ? "elapsed" : "remaining"}</span></div>
      <label className="focus-task-label">Track time for<select value={saved.taskId} onChange={(event) => setSaved((state) => ({ ...state, taskId: event.target.value }))}><option value="">General study</option>{tasks.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <div className="focus-actions">{running ? <button className="secondary-button" onClick={pause}>Pause</button> : <button className="primary-button" onClick={start}>{remaining > 0 ? "Resume" : "Start studying"}</button>}<button className="secondary-button" onClick={finish} disabled={!running && remaining === 0}>Finish</button></div>
      {task && <p className="focus-selected-task">Tracking <strong>{task.title}</strong></p>}
      <p className="focus-session-count">{saved.sessions.reduce((sum, session) => sum + session.durationMinutes, 0)} minutes logged · {saved.sessions.length} sessions</p>
    </section>
    <section className="panel focus-history" aria-labelledby="focus-history-title"><div className="panel-title-row"><div><p className="eyebrow">RECENTLY TRACKED</p><h2 id="focus-history-title">Study sessions</h2></div></div>{saved.sessions.length === 0 ? <p className="summary-empty">Your completed study sessions will appear here.</p> : <ul>{saved.sessions.slice(0, 6).map((session, index) => <li key={`${session.endedAt}-${index}`}><span>{session.taskTitle ?? "General study"}</span><small>{session.durationMinutes} min · {new Date(session.endedAt).toLocaleString()}</small></li>)}</ul>}</section>
  </div>;
}
