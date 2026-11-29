import { useEffect, useMemo, useState } from "react";
import { todosApi } from "../api/todos";
import { formatLocalDate } from "../domain/dates";
import type { TodoItem } from "../types/models";

type Session = { endedAt: string; durationMinutes: number; taskTitle: string | null };
type SavedState = { mode: "focus" | "break"; remainingMs: number; endsAt: number | null; taskId: string; sessions: Session[] };
const STORAGE_KEY = "daymark.focus.v1";
const DEFAULT_STATE: SavedState = { mode: "focus", remainingMs: 25 * 60_000, endsAt: null, taskId: "", sessions: [] };

function loadState(): SavedState {
  try { return { ...DEFAULT_STATE, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") }; } catch { return DEFAULT_STATE; }
}

export function FocusPage() {
  const [saved, setSaved] = useState<SavedState>(loadState);
  const [now, setNow] = useState(Date.now());
  const [tasks, setTasks] = useState<TodoItem[]>([]);
  const today = formatLocalDate(new Date());
  useEffect(() => { todosApi.list(today).then(setTasks).catch(() => setTasks([])); }, [today]);
  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); }, [saved]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const task = tasks.find((item) => item.id === saved.taskId) ?? null;
  const remaining = Math.max(0, saved.endsAt ? saved.endsAt - now : saved.remainingMs);
  const total = (saved.mode === "focus" ? 25 : 5) * 60_000;
  const progress = 1 - remaining / total;
  const timeLabel = useMemo(() => `${String(Math.floor(remaining / 60_000)).padStart(2, "0")}:${String(Math.floor((remaining % 60_000) / 1000)).padStart(2, "0")}`, [remaining]);

  useEffect(() => {
    if (!saved.endsAt || remaining > 0) return;
    setSaved((current) => ({
      ...current,
      endsAt: null,
      remainingMs: current.mode === "focus" ? 25 * 60_000 : 5 * 60_000,
      sessions: current.mode === "focus" ? [{ endedAt: new Date().toISOString(), durationMinutes: 25, taskTitle: tasks.find((item) => item.id === current.taskId)?.title ?? null }, ...current.sessions].slice(0, 50) : current.sessions,
    }));
  }, [remaining, saved.endsAt, saved.mode, tasks]);

  function start() { setSaved((state) => ({ ...state, endsAt: Date.now() + state.remainingMs })); }
  function pause() { setSaved((state) => ({ ...state, endsAt: null, remainingMs: Math.max(0, (state.endsAt ?? Date.now()) - Date.now()) })); }
  function reset() { setSaved((state) => ({ ...state, endsAt: null, remainingMs: (state.mode === "focus" ? 25 : 5) * 60_000 })); }
  function changeMode(mode: "focus" | "break") { setSaved((state) => ({ ...state, mode, endsAt: null, remainingMs: (mode === "focus" ? 25 : 5) * 60_000 })); }

  return <div className="focus-page">
    <section className="panel focus-panel" aria-label="Focus timer">
      <p className="eyebrow">MAKE SPACE TO FOCUS</p>
      <h2>{saved.mode === "focus" ? "Focus" : "Break"}</h2>
      <p className="focus-intro">One thing at a time. Take the next small step.</p>
      <div className="focus-modes" role="group" aria-label="Timer mode"><button className={saved.mode === "focus" ? "selected" : ""} onClick={() => changeMode("focus")}>Focus · 25 min</button><button className={saved.mode === "break" ? "selected" : ""} onClick={() => changeMode("break")}>Break · 5 min</button></div>
      <div className="focus-clock" aria-live="off"><svg viewBox="0 0 220 220" aria-hidden="true"><circle className="focus-clock-track" cx="110" cy="110" r="96"/><circle className="focus-clock-progress" cx="110" cy="110" r="96" pathLength="1" style={{ strokeDashoffset: 1 - progress }}/></svg><strong>{timeLabel}</strong></div>
      <label className="focus-task-label">Working on<select value={saved.taskId} onChange={(event) => setSaved((state) => ({ ...state, taskId: event.target.value }))}><option value="">No task selected</option>{tasks.filter((item) => !item.completed).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <div className="focus-actions">{saved.endsAt ? <button className="secondary-button" onClick={pause}>Pause</button> : <button className="primary-button" onClick={start}>Start focus</button>}<button className="secondary-button" onClick={reset}>Reset</button></div>
      {task && <p className="focus-selected-task">Session for <strong>{task.title}</strong></p>}
    </section>
    <section className="panel focus-history" aria-labelledby="focus-history-title"><div className="panel-title-row"><div><p className="eyebrow">A LITTLE PROGRESS</p><h2 id="focus-history-title">Recent sessions</h2></div><span>{saved.sessions.length} total</span></div>{saved.sessions.length === 0 ? <p className="summary-empty">Completed focus sessions will show up here.</p> : <ul>{saved.sessions.slice(0, 8).map((session, index) => <li key={`${session.endedAt}-${index}`}><span>{session.taskTitle ?? "Personal focus"}</span><small>{session.durationMinutes} min · {new Date(session.endedAt).toLocaleString()}</small></li>)}</ul>}</section>
  </div>;
}
