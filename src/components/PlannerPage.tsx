import { ChevronLeft, ChevronRight, ChevronDown, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { todosApi } from "../api/todos";
import { formatLocalDate } from "../domain/dates";
import type { TodoItem } from "../types/models";
import { FocusPage, type StudySession } from "./FocusPage";

const monthLabel = (date: Date) => date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
const SESSION_KEY = "daymark.focus.v1";

function storedSessions(): StudySession[] {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? "{}").sessions ?? []; } catch { return []; }
}

export function PlannerPage() {
  const [month, setMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate(new Date()));
  const [tasksByDate, setTasksByDate] = useState<Record<string, TodoItem[]>>({});
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [detailsDraft, setDetailsDraft] = useState("");
  const [sessions, setSessions] = useState<StudySession[]>(storedSessions);
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const days = useMemo(() => Array.from({ length: new Date(year, monthIndex + 1, 0).getDate() }, (_, i) => formatLocalDate(new Date(year, monthIndex, i + 1))), [year, monthIndex]);
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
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
    const refresh = () => setSessions(storedSessions());
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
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
  const dayMinutes = (date: string) => sessions.filter((session) => formatLocalDate(new Date(session.endedAt)) === date).reduce((total, session) => total + session.durationMinutes, 0);
  const totalMinutes = dayMinutes(selectedDate);
  const totalLabel = totalMinutes >= 60 ? `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m` : `${totalMinutes}m`;

  return <div className="planner-study-layout">
    <section className="panel planner-panel" aria-label="Tasks and calendar">
      <div className="panel-title-row planner-title-row">
        <div><p className="eyebrow">PLAN A LITTLE, FOCUS A LITTLE</p><h2>Plan &amp; study</h2><p>Today’s tasks and time, together.</p></div>
        <div className="planner-day-summary"><strong>{totalLabel}</strong><span>studied</span></div>
      </div>
      <div className="planner-month-nav">
        <button className="icon-button" aria-label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={17} /></button>
        <strong>{monthLabel(month)}</strong>
        <button className="icon-button" aria-label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={17} /></button>
      </div>
      <div className="planner-weekdays" aria-hidden="true">{"SMTWTFS".split("").map((day, index) => <span key={`${day}-${index}`}>{day}</span>)}</div>
      <div className="planner-calendar" role="grid" aria-label={monthLabel(month)}>
        {Array.from({ length: firstWeekday }, (_, index) => <span className="planner-day-empty" key={`empty-${index}`} />)}
        {days.map((date) => {
          const day = new Date(`${date}T12:00:00`);
          const list = tasksByDate[date] ?? [];
          const open = list.filter((task) => !task.completed).length;
          const minutes = dayMinutes(date);
          return <button key={date} role="gridcell" className={`planner-day ${selectedDate === date ? "selected" : ""}`} onClick={() => setSelectedDate(date)} aria-pressed={selectedDate === date} aria-label={`${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${open} open tasks, ${minutes} study minutes`}>
            <span>{day.getDate()}</span>
            <small>{open > 0 ? `${open} task${open === 1 ? "" : "s"}` : ""}</small>
            <small className="planner-day-study-time">{minutes > 0 ? `${minutes}m` : ""}</small>
          </button>;
        })}
      </div>
      <div className="planner-task-heading"><div><h3>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h3><span>{openTasks.length} open · {completedTasks.length} done</span></div></div>
      <form className="todo-add-form planner-add-form" onSubmit={(event) => void addTask(event)}><input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={160} placeholder="Add a task…" aria-label="Add a task"/><button className="secondary-button" disabled={!draft.trim()}><Plus size={16}/> Add</button></form>
      {error && <p className="error-message" role="alert">{error}</p>}
      {tasks.length === 0 ? <div className="planner-empty"><p>No tasks for this day yet.</p><small>Add a task or start a study session when you’re ready.</small></div> : <ul className="todo-list planner-task-list">
        {openTasks.map((task) => <li key={task.id} className="todo-item planner-task-item">
          <div className="planner-task-row"><button className="planner-task-expand" aria-label={`${expandedTask === task.id ? "Hide" : "Add or edit"} details for ${task.title}`} aria-expanded={expandedTask === task.id} onClick={() => { setExpandedTask(expandedTask === task.id ? null : task.id); setDetailsDraft(task.details ?? ""); }}><ChevronDown size={15} /></button><span className="planner-task-title">{task.title}</span><button className="todo-delete" aria-label={`Delete ${task.title}`} onClick={() => void deleteTask(task)}><Trash2 size={14}/></button><label className="planner-check"><input type="checkbox" checked={task.completed} onChange={() => void completeTask(task)}/><span className="sr-only">Complete {task.title}</span></label></div>
          {task.details && expandedTask !== task.id && <p className="planner-task-details-preview">{task.details}</p>}
          {expandedTask === task.id && <div className="planner-task-details"><label htmlFor={`details-${task.id}`}>Details <span>optional</span></label><textarea id={`details-${task.id}`} maxLength={2000} value={detailsDraft} onChange={(event) => setDetailsDraft(event.target.value)} placeholder="Add a note or useful next step…"/><button className="secondary-button" onClick={() => void saveDetails(task)}>Save details</button></div>}
        </li>)}
        {completedTasks.length > 0 && <li className="planner-completed-group"><details><summary>Completed · {completedTasks.length}</summary>{completedTasks.map((task) => <div className="planner-task-row completed" key={task.id}><label className="planner-check"><input type="checkbox" checked onChange={() => void completeTask(task)}/><span className="sr-only">Reopen {task.title}</span></label><span className="planner-task-title">{task.title}</span><button className="todo-delete" aria-label={`Delete ${task.title}`} onClick={() => void deleteTask(task)}><Trash2 size={14}/></button></div>)}</details></li>}
      </ul>}
      <div className="planner-study-history"><strong>Study logged this month</strong><span>{sessions.reduce((sum, session) => sum + session.durationMinutes, 0)} minutes across {sessions.length} sessions</span></div>
    </section>
    <FocusPage tasks={Object.values(tasksByDate).flat().filter((task) => !task.completed)} onSessionsChange={setSessions} />
  </div>;
}
