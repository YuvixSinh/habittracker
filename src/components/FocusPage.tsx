import { useEffect, useMemo, useState } from "react";
import type { TodoItem } from "../types/models";
import { formatDuration, normalizeStudySessions, publishStudySessions, STUDY_STORAGE_KEY, type StudySession } from "../domain/studySessions";

type TimerStyle = "stopwatch" | "pomodoro";
type SavedState = { style: TimerStyle; mode: "focus" | "break"; remainingMs: number; endsAt: number | null; startedAt: string | null; taskId: string; sessions: StudySession[] };
type PendingSession = Omit<StudySession, "notes">;
const DEFAULT_STATE: SavedState = { style: "stopwatch", mode: "focus", remainingMs: 0, endsAt: null, startedAt: null, taskId: "", sessions: [] };

function loadState(): SavedState {
  try {
    const parsed = JSON.parse(localStorage.getItem(STUDY_STORAGE_KEY) ?? "{}");
    const legacyTimer = parsed.mode !== undefined || parsed.remainingMs !== undefined;
    return { ...DEFAULT_STATE, ...parsed, style: parsed.style ?? (legacyTimer ? "pomodoro" : "stopwatch"), startedAt: parsed.startedAt ?? null, sessions: normalizeStudySessions(parsed.sessions) };
  } catch { return DEFAULT_STATE; }
}

export function FocusPage({ tasks, onSessionsChange }: { tasks: TodoItem[]; onSessionsChange: (sessions: StudySession[]) => void }) {
  const [saved, setSaved] = useState<SavedState>(loadState);
  const [now, setNow] = useState(Date.now());
  const [pendingSession, setPendingSession] = useState<PendingSession | null>(null);
  const [sessionNotes, setSessionNotes] = useState("");
  useEffect(() => {
    localStorage.setItem(STUDY_STORAGE_KEY, JSON.stringify(saved));
    onSessionsChange(saved.sessions);
    publishStudySessions(saved.sessions);
  }, [saved, onSessionsChange]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);

  const task = tasks.find((item) => item.id === saved.taskId) ?? null;
  const running = saved.endsAt !== null;
  const elapsed = saved.style === "stopwatch"
    ? Math.max(0, running ? now - (saved.endsAt ?? now) : saved.remainingMs)
    : Math.max(0, running ? (saved.endsAt ?? now) - now : saved.remainingMs);
  const total = (saved.mode === "focus" ? 25 : 5) * 60_000;
  const progress = saved.style === "stopwatch" ? (elapsed % 3_600_000) / 3_600_000 : 1 - elapsed / total;
  const timeLabel = useMemo(() => formatDuration(Math.floor(elapsed / 1000)), [elapsed]);

  useEffect(() => {
    if (saved.style !== "pomodoro" || !running || elapsed > 0) return;
    const endedAt = new Date().toISOString();
    if (saved.mode === "focus") {
      setPendingSession({
        id: crypto.randomUUID(),
        startedAt: saved.startedAt ?? new Date(Date.now() - 25 * 60_000).toISOString(),
        endedAt,
        durationSeconds: 25 * 60,
        taskId: saved.taskId || null,
        taskTitle: tasks.find((item) => item.id === saved.taskId)?.title ?? null,
      });
      setSessionNotes("");
    }
    setSaved((current) => {
      return { ...current, endsAt: null, startedAt: null, remainingMs: (current.mode === "focus" ? 25 : 5) * 60_000 };
    });
  }, [elapsed, running, saved.style, saved.mode, tasks]);

  function start() {
    setSaved((state) => ({ ...state, endsAt: state.style === "stopwatch" ? Date.now() - state.remainingMs : Date.now() + state.remainingMs, startedAt: state.startedAt ?? new Date().toISOString() }));
  }
  function pause() {
    setSaved((state) => ({ ...state, endsAt: null, remainingMs: state.style === "stopwatch" ? Math.max(0, Date.now() - (state.endsAt ?? Date.now())) : Math.max(0, (state.endsAt ?? Date.now()) - Date.now()) }));
  }
  function reset() {
    setSaved((state) => ({ ...state, endsAt: null, startedAt: null, remainingMs: state.style === "stopwatch" ? 0 : (state.mode === "focus" ? 25 : 5) * 60_000 }));
  }
  function changeStyle(style: TimerStyle) {
    setSaved((state) => ({ ...state, style, mode: "focus", endsAt: null, startedAt: null, remainingMs: style === "stopwatch" ? 0 : 25 * 60_000 }));
  }
  function finish() {
    if (saved.style === "pomodoro" && saved.mode === "break") { reset(); return; }
    const durationSeconds = Math.floor((saved.style === "pomodoro" ? total - elapsed : elapsed) / 1000);
    if (durationSeconds < 1) { reset(); return; }
    const endedAt = new Date().toISOString();
    setPendingSession({
      id: crypto.randomUUID(),
      startedAt: saved.startedAt ?? new Date(Date.now() - durationSeconds * 1000).toISOString(),
      endedAt,
      durationSeconds,
      taskId: task?.id ?? null,
      taskTitle: task?.title ?? null,
    });
    setSessionNotes("");
    pause();
  }
  function saveFinishedSession(event: React.FormEvent) {
    event.preventDefault();
    if (!pendingSession) return;
    setSaved((state) => ({ ...state, endsAt: null, startedAt: null, remainingMs: state.style === "stopwatch" ? 0 : (state.mode === "focus" ? 25 : 5) * 60_000, sessions: [{ ...pendingSession, notes: sessionNotes.trim() }, ...state.sessions].slice(0, 250) }));
    setPendingSession(null);
    setSessionNotes("");
  }

  return <div className="focus-page">
    <section className="panel focus-panel" aria-label="Study timer">
      <p className="eyebrow">YOUR STUDY TIME</p>
      <h2>{saved.style === "stopwatch" ? "Study timer" : saved.mode === "focus" ? "Focus" : "Break"}</h2>
      <div className="focus-modes" role="group" aria-label="Timer style"><button className={saved.style === "stopwatch" ? "selected" : ""} disabled={running || elapsed > 0} onClick={() => changeStyle("stopwatch")}>Stopwatch</button><button className={saved.style === "pomodoro" ? "selected" : ""} disabled={running || elapsed > 0} onClick={() => changeStyle("pomodoro")}>Pomodoro</button></div>
      {saved.style === "pomodoro" && <div className="focus-modes focus-break-modes" role="group" aria-label="Pomodoro interval"><button className={saved.mode === "focus" ? "selected" : ""} disabled={running} onClick={() => setSaved((state) => ({ ...state, mode: "focus", startedAt: null, remainingMs: 25 * 60_000 }))}>Focus · 25 min</button><button className={saved.mode === "break" ? "selected" : ""} disabled={running} onClick={() => setSaved((state) => ({ ...state, mode: "break", startedAt: null, remainingMs: 5 * 60_000 }))}>Break · 5 min</button></div>}
      <div className={`focus-clock ${running ? "is-running" : ""}`} aria-label={`${timeLabel} ${saved.style === "stopwatch" ? "elapsed" : "remaining"}`}>
        <svg viewBox="0 0 220 220" aria-hidden="true"><circle className="focus-clock-track" cx="110" cy="110" r="96"/><circle className="focus-clock-progress" cx="110" cy="110" r="96" pathLength="1" style={{ strokeDashoffset: saved.style === "stopwatch" ? 1 - progress : progress }}/></svg>
        <div className="focus-clock-reading"><strong>{timeLabel}</strong><span>{saved.style === "stopwatch" ? "elapsed" : "time left"}</span></div>
      </div>
      <label className="focus-task-label">Track time for<select disabled={pendingSession !== null} value={saved.taskId} onChange={(event) => setSaved((state) => ({ ...state, taskId: event.target.value }))}><option value="">General study</option>{tasks.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <div className="focus-actions">{running ? <button className="secondary-button" onClick={pause}>Pause</button> : <button className="primary-button" onClick={start} disabled={pendingSession !== null}>{elapsed > 0 ? "Resume" : "Start studying"}</button>}<button className="secondary-button" onClick={reset} disabled={elapsed === 0 || pendingSession !== null}>Reset</button><button className="secondary-button" onClick={finish} disabled={elapsed === 0 || pendingSession !== null}>Finish session</button></div>
      {task && <p className="focus-selected-task">Tracking <strong>{task.title}</strong></p>}
      {pendingSession && <form className="study-notes-form" onSubmit={saveFinishedSession}><div><strong>What did you work on?</strong><span>{formatDuration(pendingSession.durationSeconds)} · {pendingSession.taskTitle ?? "General study"}</span></div><textarea autoFocus maxLength={1000} value={sessionNotes} onChange={(event) => setSessionNotes(event.target.value)} placeholder="Add a quick note about this session…" aria-label="Study session notes"/><div><button type="button" className="secondary-button" onClick={() => setPendingSession(null)}>Cancel</button><button className="primary-button">Save session</button></div></form>}
      <p className="focus-session-count">{formatDuration(saved.sessions.reduce((sum, session) => sum + session.durationSeconds, 0))} logged · {saved.sessions.length} sessions</p>
    </section>
  </div>;
}
