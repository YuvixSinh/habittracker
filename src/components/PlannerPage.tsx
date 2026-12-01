import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { todosApi } from "../api/todos";
import { formatLocalDate } from "../domain/dates";
import { formatClockTime, formatDuration, loadStudySessions, STUDY_SESSIONS_EVENT, studyBlockHeightPercent, studySessionSliceForDate, type StudySession } from "../domain/studySessions";
import type { TodoItem } from "../types/models";
import { FocusPage } from "./FocusPage";

const monthLabel = (date: Date) => date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
type CalendarView = "day" | "week" | "month";

function hourMinute(date: Date) { return date.getHours() * 60 + date.getMinutes(); }

function DayTimeline({ date, sessions, onSelect, compact = false }: { date: string; sessions: StudySession[]; onSelect: (session: StudySession) => void; compact?: boolean }) {
  return <div className={`study-timeline ${compact ? "compact" : ""}`} aria-label={`Study timeline for ${date}`}>
    {Array.from({ length: 24 }, (_, hour) => <div className="study-hour" key={hour}><span>{String(hour).padStart(2, "0")}:00</span><i /></div>)}
    {sessions.map((session) => {
      const slice = studySessionSliceForDate(session, date);
      if (!slice) return null;
      const top = Math.min(99, hourMinute(new Date(slice.startedAt)) / 1440 * 100);
      // The calendar is a clock, so block length follows the wall-clock start/end
      // span. Focused seconds can be shorter when the user pauses mid-session.
      const blockSeconds = Math.max(0, (Date.parse(slice.endedAt) - Date.parse(slice.startedAt)) / 1000);
      const height = studyBlockHeightPercent(slice.startedAt, slice.endedAt, top);
      const shortBlock = blockSeconds < 30 * 60;
      const color = session.subjectColor ?? "#a69b82";
      return <button key={session.id} className={`study-block${shortBlock ? " is-short" : ""}`} style={{ top: `${top}%`, height: `${height}%`, borderColor: color, borderLeftColor: color, backgroundColor: `color-mix(in srgb, ${color} 18%, var(--surface-raised))` }} onClick={() => onSelect(session)} aria-label={`${session.subjectName ?? session.taskTitle ?? "General study"}, ${formatClockTime(slice.startedAt)} to ${formatClockTime(slice.endedAt)}, ${formatDuration(slice.durationSeconds)}`} title={`${session.subjectName ?? session.taskTitle ?? "General study"} · ${formatClockTime(slice.startedAt)}–${formatClockTime(slice.endedAt)} · ${formatDuration(slice.durationSeconds)}`}>
        {!shortBlock && <><strong>{formatClockTime(slice.startedAt)}–{formatClockTime(slice.endedAt)}</strong><span>{session.subjectName ?? session.taskTitle ?? "General study"}</span>{!compact && <small>{formatDuration(slice.durationSeconds)}</small>}</>}
      </button>;
    })}
  </div>;
}

function SessionDetails({ session, onClose }: { session: StudySession; onClose: () => void }) {
  return <div className="study-session-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="panel study-session-details" role="dialog" aria-modal="true" aria-labelledby="study-session-title">
      <button type="button" className="study-session-close" onClick={onClose} aria-label="Close session details">×</button>
      <p className="eyebrow">STUDY SESSION</p>
      <h2 id="study-session-title">{session.subjectName ?? session.taskTitle ?? "General study"}</h2>
      <p className="study-session-range">{new Date(session.startedAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</p>
      {session.subjectName && <p className="study-session-subject"><span className="study-subject-dot" style={{ backgroundColor: session.subjectColor ?? "#a69b82" }}/>{session.subjectName}</p>}
      <div className="study-session-facts"><div><small>Started</small><strong>{formatClockTime(session.startedAt)}</strong></div><div><small>Finished</small><strong>{formatClockTime(session.endedAt)}</strong></div><div><small>Focused</small><strong>{formatDuration(session.durationSeconds)}</strong></div></div>
      {session.taskTitle && <p className="study-session-task">Task · {session.taskTitle}</p>}
      <div className="study-session-notes"><small>Session notes</small><p>{session.notes || "No notes were added for this session."}</p></div>
      <button type="button" className="primary-button" onClick={onClose}>Done</button>
    </section>
  </div>;
}

export function PlannerPage() {
  const [month, setMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate(new Date()));
  const [tasksByDate, setTasksByDate] = useState<Record<string, TodoItem[]>>({});
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [detailsDraft, setDetailsDraft] = useState("");
  const [sessions, setSessions] = useState<StudySession[]>(loadStudySessions);
  const [view, setView] = useState<CalendarView>("week");
  const [selectedSession, setSelectedSession] = useState<StudySession | null>(null);
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const days = useMemo(() => Array.from({ length: new Date(year, monthIndex + 1, 0).getDate() }, (_, i) => formatLocalDate(new Date(year, monthIndex, i + 1))), [year, monthIndex]);
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  function selectDate(date: string) {
    setSelectedDate(date);
    const next = new Date(`${date}T12:00:00`);
    if (next.getFullYear() !== year || next.getMonth() !== monthIndex) setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
  }
  const weekDates = useMemo(() => {
    const selected = new Date(`${selectedDate}T12:00:00`);
    const start = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate() - selected.getDay());
    return Array.from({ length: 7 }, (_, index) => formatLocalDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)));
  }, [selectedDate]);

  function shiftMonth(amount: number) {
    const next = new Date(year, monthIndex + amount, 1);
    const day = Math.min(Number(selectedDate.slice(-2)), new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate());
    setMonth(next);
    setSelectedDate(formatLocalDate(new Date(next.getFullYear(), next.getMonth(), day)));
  }

  async function loadMonth() {
    try {
      const entries = await Promise.all(days.map(async (date) => [date, await todosApi.list(date)] as const));
      setTasksByDate(Object.fromEntries(entries));
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load tasks."); }
  }
  useEffect(() => { void loadMonth(); }, [year, monthIndex]);
  useEffect(() => {
    const refresh = (event?: Event) => setSessions(event instanceof CustomEvent ? event.detail as StudySession[] : loadStudySessions());
    window.addEventListener(STUDY_SESSIONS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => { window.removeEventListener(STUDY_SESSIONS_EVENT, refresh); window.removeEventListener("storage", refresh); };
  }, []);

  async function addTask(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    try { await todosApi.create(selectedDate, draft); setDraft(""); await loadMonth(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not add task."); }
  }
  async function completeTask(task: TodoItem) {
    try { await todosApi.update(task.id, { completed: !task.completed }); await loadMonth(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update task."); }
  }
  async function deleteTask(task: TodoItem) {
    try { await todosApi.remove(task.id); await loadMonth(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete task."); }
  }
  async function saveDetails(task: TodoItem) {
    try { await todosApi.update(task.id, { details: detailsDraft }); await loadMonth(); setExpandedTask(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save task details."); }
  }

  const tasks = tasksByDate[selectedDate] ?? [];
  const openTasks = tasks.filter((task) => !task.completed);
  const completedTasks = tasks.filter((task) => task.completed);
  const sessionsOn = (date: string) => sessions.filter((session) => studySessionSliceForDate(session, date)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const daySessions = sessionsOn(selectedDate);
  const daySeconds = (date: string) => sessionsOn(date).reduce((total, session) => total + (studySessionSliceForDate(session, date)?.durationSeconds ?? 0), 0);
  const totalSeconds = daySeconds(selectedDate);

  return <div className="planner-study-layout">
    <section className="panel planner-panel" aria-label="Tasks and study calendar">
      <div className="panel-title-row planner-title-row">
        <div><p className="eyebrow">PLAN A LITTLE, FOCUS A LITTLE</p><h2>Plan &amp; study</h2><p>Your tasks and study time, together.</p></div>
        <div className="planner-day-summary"><strong>{formatDuration(totalSeconds)}</strong><span>studied that day</span></div>
      </div>
      <div className="planner-calendar-toolbar">
        <div className="planner-month-nav"><button className="icon-button" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={17} /></button><strong>{monthLabel(month)}</strong><button className="icon-button" aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={17} /></button></div>
        <div className="planner-view-switch" role="group" aria-label="Calendar view">{(["day", "week", "month"] as const).map((option) => <button key={option} className={view === option ? "selected" : ""} aria-pressed={view === option} onClick={() => setView(option)}>{option[0].toUpperCase() + option.slice(1)}</button>)}</div>
      </div>
      {view === "month" && <><div className="planner-weekdays" aria-hidden="true">{"SMTWTFS".split("").map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div><div className="planner-calendar month-view" role="grid" aria-label={monthLabel(month)}>
        {Array.from({ length: firstWeekday }, (_, index) => <span className="planner-day-empty" key={`empty-${index}`} />)}
        {days.map((date) => { const open = (tasksByDate[date] ?? []).filter((task) => !task.completed).length; const seconds = daySeconds(date); const day = new Date(`${date}T12:00:00`); const colors = [...new Set(sessionsOn(date).map((session) => session.subjectColor).filter((color): color is string => Boolean(color)))].slice(0, 4); return <button key={date} role="gridcell" className={`planner-day ${selectedDate === date ? "selected" : ""} ${sessionsOn(date).length ? "has-sessions" : ""}`} onClick={() => setSelectedDate(date)} aria-pressed={selectedDate === date} aria-label={`${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${open} open tasks, ${formatDuration(seconds)} study time`}><span>{day.getDate()}</span><small>{open > 0 ? `${open} task${open === 1 ? "" : "s"}` : ""}</small><small className="planner-day-study-time">{seconds > 0 ? formatDuration(seconds) : ""}</small><span className="planner-subject-dots" aria-hidden="true">{colors.map((color) => <i key={color} style={{ backgroundColor: color }}/>)}</span></button>; })}
      </div></>}
      {view === "week" && <div className="planner-week-grid">{weekDates.map((date) => { const seconds = daySeconds(date); const dateSessions = sessionsOn(date); return <button key={date} className={`planner-week-day ${selectedDate === date ? "selected" : ""}`} onClick={() => selectDate(date)}><span>{new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" })}</span><strong>{Number(date.slice(-2))}</strong>{seconds > 0 && <small>{formatDuration(seconds)}</small>}{dateSessions.slice(0, 2).map((session) => { const slice = studySessionSliceForDate(session, date); return <em key={session.id} style={{ color: session.subjectColor ?? undefined }}>{slice && `${formatClockTime(slice.startedAt)}–${formatClockTime(slice.endedAt)}`} · {session.subjectName ?? session.taskTitle ?? "Study"}</em>; })}{dateSessions.length > 2 && <i>+{dateSessions.length - 2} more</i>}{dateSessions.length === 0 && <i>No study</i>}</button>; })}</div>}
      {view === "day" && <DayTimeline date={selectedDate} sessions={daySessions} onSelect={setSelectedSession} />}
      {view === "month" && daySessions.length > 0 && <div className="study-session-list" aria-label="Sessions on selected date">{daySessions.map((session) => { const slice = studySessionSliceForDate(session, selectedDate); return <button key={session.id} className="study-session-list-item" onClick={() => setSelectedSession(session)}><span className="study-session-dot" style={{ backgroundColor: session.subjectColor ?? undefined }} /><span><strong>{session.subjectName ?? session.taskTitle ?? "General study"}</strong><small>{slice && `${formatClockTime(slice.startedAt)}–${formatClockTime(slice.endedAt)}`}</small></span><b>{formatDuration(slice?.durationSeconds ?? 0)}</b></button>; })}</div>}
      {view === "week" && sessionsOn(selectedDate).length > 0 && <DayTimeline date={selectedDate} sessions={sessionsOn(selectedDate)} onSelect={setSelectedSession} compact />}
      <div className="planner-task-heading"><div><h3>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h3><span>{openTasks.length} open · {completedTasks.length} done</span></div></div>
      <form className="todo-add-form planner-add-form" onSubmit={(event) => void addTask(event)}><input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={160} placeholder="Add a task…" aria-label="Add a task"/><button className="secondary-button" disabled={!draft.trim()}><Plus size={16}/> Add</button></form>
      {error && <p className="error-message" role="alert">{error}</p>}
      {tasks.length === 0 ? <div className="planner-empty"><p>No tasks for this day yet.</p><small>Add a task or start a study session when you’re ready.</small></div> : <ul className="todo-list planner-task-list">
        {openTasks.map((task) => <li key={task.id} className="todo-item planner-task-item"><div className="planner-task-row"><label className="planner-check"><input type="checkbox" checked={task.completed} onChange={() => void completeTask(task)}/><span className="sr-only">Complete {task.title}</span></label><button className="planner-task-main" aria-expanded={expandedTask === task.id} aria-label={`${expandedTask === task.id ? "Hide" : "View or edit"} details for ${task.title}`} onClick={() => { setExpandedTask(expandedTask === task.id ? null : task.id); setDetailsDraft(task.details ?? ""); }}><strong className="planner-task-title">{task.title}</strong><small>{task.details || "Add a note"}</small></button><button className="todo-delete" aria-label={`Delete ${task.title}`} onClick={() => void deleteTask(task)}><Trash2 size={14}/></button></div>{expandedTask === task.id && <div className="planner-task-details"><label htmlFor={`details-${task.id}`}>A note for this task <span>optional</span></label><textarea id={`details-${task.id}`} maxLength={2000} value={detailsDraft} onChange={(event) => setDetailsDraft(event.target.value)} placeholder="What would help you get this done?"/><button className="secondary-button" onClick={() => void saveDetails(task)}>Save note</button></div>}</li>)}
        {completedTasks.length > 0 && <li className="planner-completed-group"><details><summary>Completed <span>{completedTasks.length}</span></summary>{completedTasks.map((task) => <div className="planner-task-row completed" key={task.id}><label className="planner-check"><input type="checkbox" checked onChange={() => void completeTask(task)}/><span className="sr-only">Reopen {task.title}</span></label><span className="planner-task-title">{task.title}</span><button className="todo-delete" aria-label={`Delete ${task.title}`} onClick={() => void deleteTask(task)}><Trash2 size={14}/></button></div>)}</details></li>}
      </ul>}
      <div className="planner-study-history"><strong>{formatDuration(totalSeconds)} studied</strong><span>{daySessions.length} sessions logged on this day</span></div>
    </section>
    <FocusPage tasks={Object.values(tasksByDate).flat().filter((task) => !task.completed)} onSessionsChange={setSessions} />
    {selectedSession && <SessionDetails session={selectedSession} onClose={() => setSelectedSession(null)} />}
  </div>;
}
