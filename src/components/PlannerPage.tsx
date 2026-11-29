import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { todosApi } from "../api/todos";
import { formatLocalDate } from "../domain/dates";
import type { TodoItem } from "../types/models";

type Props = { onTasksChange?: (tasks: TodoItem[]) => void };

const monthLabel = (date: Date) => date.toLocaleDateString(undefined, { month: "long", year: "numeric" });

export function PlannerPage({ onTasksChange }: Props) {
  const [month, setMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate(new Date()));
  const [tasksByDate, setTasksByDate] = useState<Record<string, TodoItem[]>>({});
  const [view, setView] = useState<"list" | "calendar">("list");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const days = useMemo(() => Array.from({ length: new Date(year, monthIndex + 1, 0).getDate() }, (_, i) => formatLocalDate(new Date(year, monthIndex, i + 1))), [year, monthIndex]);

  async function loadMonth() {
    try {
      const entries = await Promise.all(days.map(async (date) => [date, await todosApi.list(date)] as const));
      const next = Object.fromEntries(entries);
      setTasksByDate(next);
      onTasksChange?.(Object.values(next).flat());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load tasks.");
    }
  }

  useEffect(() => { void loadMonth(); }, [year, monthIndex]);

  async function addTask(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    try {
      await todosApi.create(selectedDate, draft);
      setDraft("");
      await loadMonth();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add task.");
    }
  }

  async function completeTask(task: TodoItem) {
    await todosApi.update(task.id, { completed: !task.completed });
    await loadMonth();
  }

  async function deleteTask(task: TodoItem) {
    await todosApi.remove(task.id);
    await loadMonth();
  }

  const tasks = tasksByDate[selectedDate] ?? [];
  return (
    <section className="panel planner-panel" aria-label="Planner">
      <div className="panel-title-row planner-title-row">
        <div><p className="eyebrow">MAKE ROOM FOR WHAT MATTERS</p><h2>Planner</h2><p>Your tasks, arranged around your days.</p></div>
        <div className="planner-view-switch" role="group" aria-label="Planner view">
          <button className={view === "list" ? "selected" : ""} onClick={() => setView("list")}>List</button>
          <button className={view === "calendar" ? "selected" : ""} onClick={() => setView("calendar")}>Calendar</button>
        </div>
      </div>
      <div className="planner-month-nav">
        <button className="icon-button" aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><ChevronLeft size={17} /></button>
        <strong>{monthLabel(month)}</strong>
        <button className="icon-button" aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><ChevronRight size={17} /></button>
      </div>
      {view === "calendar" && <div className="planner-calendar" role="grid" aria-label={monthLabel(month)}>
        {days.map((date) => {
          const day = new Date(`${date}T12:00:00`);
          const list = tasksByDate[date] ?? [];
          return <button key={date} className={`planner-day ${selectedDate === date ? "selected" : ""}`} onClick={() => setSelectedDate(date)} aria-pressed={selectedDate === date}>
            <span>{day.toLocaleDateString(undefined, { weekday: "short" })}</span><strong>{day.getDate()}</strong>{list.length > 0 && <small>{list.filter((task) => !task.completed).length} open</small>}
          </button>;
        })}
      </div>}
      {view === "list" && <div className="planner-day-strip" aria-label="Choose a day">
        {days.map((date) => { const day = new Date(`${date}T12:00:00`); return <button key={date} className={selectedDate === date ? "selected" : ""} onClick={() => setSelectedDate(date)}><span>{day.toLocaleDateString(undefined, { weekday: "short" })}</span><strong>{day.getDate()}</strong></button>; })}
      </div>}
      <div className="planner-task-heading"><div><h3>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</h3><span>{tasks.filter((task) => !task.completed).length} open</span></div></div>
      <form className="todo-add-form planner-add-form" onSubmit={(event) => void addTask(event)}><input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={160} placeholder="Add a task for this day…" aria-label="Add a task for this day"/><button className="secondary-button" disabled={!draft.trim()}><Plus size={16}/> Add</button></form>
      {error && <p className="error-message" role="alert">{error}</p>}
      {tasks.length === 0 ? <div className="planner-empty"><p>No tasks planned for this day.</p><small>Keep it light. You can add something when you’re ready.</small></div> : <ul className="todo-list planner-task-list">{tasks.map((task) => <li key={task.id} className={`todo-item ${task.completed ? "completed" : ""}`}><label><input type="checkbox" checked={task.completed} onChange={() => void completeTask(task)}/><span>{task.title}</span></label><button className="todo-delete" aria-label={`Delete ${task.title}`} onClick={() => void deleteTask(task)}><Trash2 size={14}/></button></li>)}</ul>}
    </section>
  );
}
