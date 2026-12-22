import { CheckSquare2, ChevronDown, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { calendarEventsApi } from "../api/calendarEvents";
import { type GoogleTask, type GoogleTaskList, googleTasksApi } from "../api/googleTasks";
import type { CalendarEvent, TodoItem } from "../types/models";
import { TaskDatePicker } from "./TaskDatePicker";

type GoogleTasksPanelProps = {
  connected: boolean;
  selectedDate: string;
  calendarTaskEditRequest?: { listId: string; taskId: string } | null;
  onCalendarTaskEditRequestHandled?: () => void;
  onTasksChange: (tasks: TodoItem[]) => void;
  onCalendarChange?: () => void;
  onLoadingChange?: (loading: boolean) => void;
  onFailureChange?: (failed: boolean) => void;
};

const noop = () => {};

function errorText(cause: unknown) {
  return typeof cause === "string"
    ? cause
    : cause instanceof Error
      ? cause.message
      : "Google Tasks could not be loaded. Try again.";
}

function dueDate(value: string | null | undefined) {
  if (!value) return "";
  return value.slice(0, 10);
}

function dueLabel(value: string | null | undefined) {
  const date = dueDate(value);
  if (!date) return null;
  const parsed = new Date(`${date}T12:00:00`);
  if (!Number.isFinite(parsed.getTime())) return null;
  return `Due ${parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}

function taskAsTodo(list: GoogleTaskList, task: GoogleTask): TodoItem {
  const updatedAt = task.updated ?? new Date(0).toISOString();
  return {
    id: `google:${list.id}:${task.id}`,
    date: dueDate(task.due) || "undated",
    title: task.title,
    details: task.notes ?? null,
    startTime: null,
    endTime: null,
    completed: task.completed,
    createdAt: updatedAt,
    updatedAt,
  };
}

function taskReference(listId: string, taskId: string) {
  return `google:${listId}:${taskId}`;
}

// Google may reorder tasks when their completion changes. Keep existing rows in
// place during background refreshes so the completion animation stays visible.
function keepVisibleTaskOrder(previous: GoogleTaskList[], incoming: GoogleTaskList[]) {
  const previousLists = new Map(previous.map((list) => [list.id, list]));
  return incoming.map((list) => {
    const oldList = previousLists.get(list.id);
    if (!oldList) return list;
    const remaining = new Map(list.tasks.map((task) => [task.id, task]));
    const tasks: GoogleTask[] = [];
    for (const oldTask of oldList.tasks) {
      const task = remaining.get(oldTask.id);
      if (task) {
        tasks.push(task);
        remaining.delete(oldTask.id);
      }
    }
    return { ...list, tasks: [...tasks, ...remaining.values()] };
  });
}

function scheduledTimeLabel(event: CalendarEvent) {
  const formatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
  return `${formatter.format(new Date(event.startAt))}–${formatter.format(new Date(event.endAt))}`;
}

function taskEventInput(
  task: GoogleTask,
  date: string,
  startTime: string,
  endTime: string,
  todoId?: string,
) {
  return {
    title: task.title,
    details: task.notes ?? null,
    location: null,
    startAt: new Date(`${date}T${startTime}:00`).toISOString(),
    endAt: new Date(`${date}T${endTime}:00`).toISOString(),
    ...(todoId ? { todoId } : {}),
  };
}

function taskScheduleError(date: string, startTime: string, endTime: string) {
  if (!startTime && !endTime) return "";
  if (!startTime || !endTime || !date)
    return "Choose a date, start time, and end time to schedule this task.";
  const start = new Date(`${date}T${startTime}:00`);
  const end = new Date(`${date}T${endTime}:00`);
  return !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start
    ? "The task end time must be after its start time."
    : "";
}

export function GoogleTasksPanel({
  connected,
  selectedDate,
  calendarTaskEditRequest = null,
  onCalendarTaskEditRequestHandled = noop,
  onTasksChange,
  onCalendarChange = noop,
  onLoadingChange = noop,
  onFailureChange = noop,
}: GoogleTasksPanelProps) {
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [enteringTaskKey, setEnteringTaskKey] = useState<string | null>(null);
  useEffect(() => {
    if (!enteringTaskKey) return;
    const timeout = window.setTimeout(() => setEnteringTaskKey(null), 650);
    return () => window.clearTimeout(timeout);
  }, [enteringTaskKey]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyTaskKey, setBusyTaskKey] = useState<string | null>(null);
  const [selectedListId, setSelectedListId] = useState("");
  const [groupPickerOpen, setGroupPickerOpen] = useState(false);
  const [groupFormOpen, setGroupFormOpen] = useState(false);
  const [taskFormOpen, setTaskFormOpen] = useState(false);
  const [taskFormError, setTaskFormError] = useState("");
  const [groupDraft, setGroupDraft] = useState("");
  const [taskDraft, setTaskDraft] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [dueDraft, setDueDraft] = useState(selectedDate);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editDue, setEditDue] = useState("");
  const [scheduleStart, setScheduleStart] = useState("");
  const [scheduleEnd, setScheduleEnd] = useState("");
  const [editScheduleDate, setEditScheduleDate] = useState("");
  const [editScheduleStart, setEditScheduleStart] = useState("");
  const [editScheduleEnd, setEditScheduleEnd] = useState("");
  const [scheduledEvents, setScheduledEvents] = useState<Record<string, CalendarEvent>>({});
  const taskDialogWasOpenRef = useRef(false);
  const groupPickerRef = useRef<HTMLDivElement>(null);
  const groupPickerButtonRef = useRef<HTMLButtonElement>(null);
  const groupOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const handledCalendarTaskRequestRef = useRef("");
  const addTaskButtonRef = useRef<HTMLButtonElement>(null);
  const taskTitleRef = useRef<HTMLInputElement>(null);

  const selectedList = useMemo(
    () => taskLists.find((list) => list.id === selectedListId) ?? taskLists[0] ?? null,
    [selectedListId, taskLists],
  );

  useEffect(() => {
    if (!calendarTaskEditRequest) {
      handledCalendarTaskRequestRef.current = "";
      return;
    }
    if (loading) return;
    const requestKey = `${calendarTaskEditRequest.listId}:${calendarTaskEditRequest.taskId}`;
    if (handledCalendarTaskRequestRef.current === requestKey) return;
    const list = taskLists.find((item) => item.id === calendarTaskEditRequest.listId);
    const task = list?.tasks.find((item) => item.id === calendarTaskEditRequest.taskId);
    if (!list || !task) return;
    handledCalendarTaskRequestRef.current = requestKey;
    setSelectedListId(list.id);
    setEditingTaskId(task.id);
    setEditTitle(task.title);
    setEditNotes(task.notes ?? "");
    setEditDue(dueDate(task.due));
    const scheduled = scheduledEvents[taskReference(list.id, task.id)];
    if (scheduled) {
      const start = new Date(scheduled.startAt);
      const end = new Date(scheduled.endAt);
      const localDate = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
      setEditScheduleDate(localDate);
      setEditScheduleStart(
        `${String(start.getHours()).padStart(2, "0")}:${String(start.getMinutes()).padStart(2, "0")}`,
      );
      setEditScheduleEnd(
        `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`,
      );
    } else {
      setEditScheduleDate(dueDate(task.due) || selectedDate);
      setEditScheduleStart("");
      setEditScheduleEnd("");
    }
    onCalendarTaskEditRequestHandled();
    requestAnimationFrame(() =>
      document.getElementById(`google-task-${task.id}`)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      }),
    );
  }, [
    calendarTaskEditRequest,
    loading,
    onCalendarTaskEditRequestHandled,
    scheduledEvents,
    selectedDate,
    taskLists,
  ]);

  useEffect(() => {
    if (!groupPickerOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !groupPickerRef.current?.contains(event.target))
        setGroupPickerOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setGroupPickerOpen(false);
      groupPickerButtonRef.current?.focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [groupPickerOpen]);

  function focusGroupOption(index: number) {
    if (taskLists.length === 0) return;
    const nextIndex = (index + taskLists.length) % taskLists.length;
    setGroupPickerOpen(true);
    requestAnimationFrame(() => groupOptionRefs.current[nextIndex]?.focus());
  }

  async function saveTaskSchedule(
    list: GoogleTaskList,
    task: GoogleTask,
    date: string,
    startTime: string,
    endTime: string,
  ) {
    const reference = taskReference(list.id, task.id);
    const existing = scheduledEvents[reference];
    if (!startTime && !endTime) {
      if (existing) {
        const removed = await calendarEventsApi.remove(existing.id);
        if (removed.syncError)
          setError(
            `Task time was removed in Daymark; Google Calendar removal is pending. ${removed.syncError}`,
          );
        setScheduledEvents((current) => {
          const next = { ...current };
          delete next[reference];
          return next;
        });
        onCalendarChange();
      }
      return;
    }
    const scheduleError = taskScheduleError(date, startTime, endTime);
    if (scheduleError) throw new Error(scheduleError);
    const input = taskEventInput(task, date, startTime, endTime, reference);
    const result = existing
      ? await calendarEventsApi.update(existing.id, input)
      : await calendarEventsApi.create(input);
    setScheduledEvents((current) => ({ ...current, [reference]: result.event }));
    if (result.syncError)
      setError(`Task time is saved in Daymark; Google sync is pending. ${result.syncError}`);
    onCalendarChange();
  }

  const loadTasks = useCallback(
    async (showLoading = true, enteringKey?: string) => {
      if (showLoading) {
        setLoading(true);
        setError("");
      }
      try {
        const snapshot = await googleTasksApi.snapshot();
        const nextLists = snapshot.taskLists ?? [];
        const allTasks = nextLists.flatMap((list) => list.tasks.map((task) => ({ list, task })));
        const taskIds = allTasks.map(({ list, task }) => taskReference(list.id, task.id));
        const events = await calendarEventsApi.listForLinkedTasks(taskIds);
        const tasksByReference = new Map(
          allTasks.map(({ list, task }) => [taskReference(list.id, task.id), { list, task }]),
        );
        const nextScheduledEvents: Record<string, CalendarEvent> = {};
        for (const event of events) {
          if (!event.todoId) continue;
          const linkedTask = tasksByReference.get(event.todoId);
          if (!linkedTask) {
            await calendarEventsApi.remove(event.id);
            onCalendarChange();
            continue;
          }
          const { list, task } = linkedTask;
          let currentEvent = event;
          const scheduledDate = task.due?.slice(0, 10) || event.startDate;
          const [eventStartTime, eventEndTime] = [event.startAt, event.endAt].map((value) => {
            const date = new Date(value);
            return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
          });
          if (
            event.title !== task.title ||
            event.details !== (task.notes ?? null) ||
            event.startDate !== scheduledDate
          ) {
            const updated = await calendarEventsApi.update(
              event.id,
              taskEventInput(task, scheduledDate, eventStartTime, eventEndTime),
            );
            currentEvent = updated.event;
            if (updated.syncError)
              setError(
                `Task time is saved in Daymark; Google sync is pending. ${updated.syncError}`,
              );
            onCalendarChange();
          }
          nextScheduledEvents[taskReference(list.id, task.id)] = currentEvent;
        }
        setScheduledEvents(nextScheduledEvents);
        if (enteringKey) setEnteringTaskKey(enteringKey);
        setTaskLists((previous) =>
          showLoading ? nextLists : keepVisibleTaskOrder(previous, nextLists),
        );
        setSelectedListId((current) =>
          nextLists.some((list) => list.id === current) ? current : (nextLists[0]?.id ?? ""),
        );
        onTasksChange(allTasks.map(({ list, task }) => taskAsTodo(list, task)));
        onFailureChange(false);
      } catch (cause) {
        setError(errorText(cause));
        onFailureChange(true);
      } finally {
        if (showLoading) {
          setLoading(false);
          onLoadingChange(false);
        }
      }
    },
    [onCalendarChange, onFailureChange, onLoadingChange, onTasksChange],
  );

  useEffect(() => {
    if (!connected) {
      setTaskLists([]);
      setLoading(false);
      onTasksChange([]);
      onLoadingChange(false);
      onFailureChange(false);
      return;
    }
    onLoadingChange(true);
    void loadTasks();
    const refreshOnFocus = () => void loadTasks(false);
    window.addEventListener("focus", refreshOnFocus);
    return () => window.removeEventListener("focus", refreshOnFocus);
  }, [connected, loadTasks, onFailureChange, onLoadingChange, onTasksChange]);

  useEffect(() => {
    if (!taskDraft.trim()) setDueDraft(selectedDate);
  }, [selectedDate, taskDraft]);

  useEffect(() => {
    if (!taskFormOpen) {
      if (taskDialogWasOpenRef.current && busyTaskKey !== "create") {
        taskDialogWasOpenRef.current = false;
        addTaskButtonRef.current?.focus();
      }
      return;
    }
    taskDialogWasOpenRef.current = true;
    taskTitleRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && busyTaskKey !== "create") {
        setTaskFormOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [taskFormOpen, busyTaskKey]);

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = groupDraft.trim();
    if (!title) return;
    setBusyTaskKey("group");
    setError("");
    try {
      const created = await googleTasksApi.createList(title);
      setGroupDraft("");
      setGroupFormOpen(false);
      await loadTasks(false);
      setSelectedListId(created.id);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusyTaskKey(null);
    }
  }

  async function createTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedList || !taskDraft.trim()) return;
    const invalidSchedule = taskScheduleError(dueDraft || selectedDate, scheduleStart, scheduleEnd);
    if (invalidSchedule) {
      setTaskFormError(invalidSchedule);
      return;
    }
    setBusyTaskKey("create");
    setTaskFormError("");
    try {
      const created = await googleTasksApi.create(selectedList.id, {
        title: taskDraft.trim(),
        notes: notesDraft.trim(),
        due: dueDraft || null,
      });
      setTaskDraft("");
      setNotesDraft("");
      setDueDraft(selectedDate);
      setScheduleStart("");
      setScheduleEnd("");
      setTaskFormOpen(false);
      try {
        await saveTaskSchedule(
          selectedList,
          created,
          dueDraft || selectedDate,
          scheduleStart,
          scheduleEnd,
        );
      } catch (cause) {
        await loadTasks(false, taskReference(selectedList.id, created.id));
        setError(
          `Task saved to Google Tasks, but its calendar time was not saved. ${errorText(cause)}`,
        );
        return;
      }
      await loadTasks(false, taskReference(selectedList.id, created.id));
    } catch (cause) {
      setTaskFormError(errorText(cause));
    } finally {
      setBusyTaskKey(null);
    }
  }

  async function toggleTask(list: GoogleTaskList, task: GoogleTask) {
    const key = `${list.id}:${task.id}`;
    setBusyTaskKey(key);
    setError("");
    function setCompletion(completed: boolean) {
      setTaskLists((lists) =>
        lists.map((entry) =>
          entry.id === list.id
            ? {
                ...entry,
                tasks: entry.tasks.map((item) =>
                  item.id === task.id ? { ...item, completed } : item,
                ),
              }
            : entry,
        ),
      );
    }
    setCompletion(!task.completed);
    try {
      await googleTasksApi.setCompleted(list.id, task.id, !task.completed);
      await loadTasks(false);
    } catch (cause) {
      setCompletion(task.completed);
      setError(errorText(cause));
    } finally {
      setBusyTaskKey(null);
    }
  }

  async function saveTask(task: GoogleTask) {
    if (!selectedList || !editTitle.trim()) return;
    const invalidSchedule = taskScheduleError(
      editScheduleDate || editDue || selectedDate,
      editScheduleStart,
      editScheduleEnd,
    );
    if (invalidSchedule) {
      setError(invalidSchedule);
      return;
    }
    const key = `${selectedList.id}:${task.id}`;
    setBusyTaskKey(key);
    setError("");
    try {
      const updated = await googleTasksApi.update(selectedList.id, task.id, {
        title: editTitle.trim(),
        notes: editNotes.trim(),
        due: editDue || null,
      });
      try {
        await saveTaskSchedule(
          selectedList,
          updated,
          editScheduleDate || editDue || selectedDate,
          editScheduleStart,
          editScheduleEnd,
        );
      } catch (cause) {
        await loadTasks(false);
        throw new Error(
          `Task saved to Google Tasks, but its calendar time was not saved. ${errorText(cause)}`,
        );
      }
      setEditingTaskId(null);
      await loadTasks(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusyTaskKey(null);
    }
  }

  async function deleteTask(list: GoogleTaskList, task: GoogleTask) {
    const key = `${list.id}:${task.id}`;
    setBusyTaskKey(key);
    setError("");
    try {
      await googleTasksApi.delete(list.id, task.id);
      const reference = taskReference(list.id, task.id);
      const event = scheduledEvents[reference];
      if (event) {
        const removed = await calendarEventsApi.remove(event.id);
        if (removed.syncError)
          setError(`Task removed; its Calendar block is pending removal. ${removed.syncError}`);
        setScheduledEvents((current) => {
          const next = { ...current };
          delete next[reference];
          return next;
        });
        onCalendarChange();
      }
      await loadTasks(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusyTaskKey(null);
    }
  }

  if (!connected) return null;

  const openCount = (selectedList?.tasks ?? []).filter((task) => !task.completed).length;
  const doneCount = (selectedList?.tasks ?? []).filter((task) => task.completed).length;

  return (
    <section className="google-tasks-panel" aria-labelledby="google-tasks-title" data-scroll-reveal>
      <div className="google-tasks-heading">
        <div>
          <span className="google-tasks-icon" aria-hidden="true">
            <CheckSquare2 size={16} />
          </span>
          <div>
            <h3 id="google-tasks-title">Tasks</h3>
            <p>Task groups and tasks sync with your Google account</p>
          </div>
        </div>
        <button
          type="button"
          className="google-tasks-refresh"
          onClick={() => void loadTasks()}
          disabled={loading || busyTaskKey !== null}
          aria-label="Refresh Google Tasks"
          title="Refresh Google Tasks"
        >
          <RefreshCw size={14} className={loading ? "is-spinning" : ""} />
          <span>Refresh</span>
        </button>
      </div>

      {loading ? (
        <p className="google-tasks-status" role="status">
          Loading tasks…
        </p>
      ) : error && taskLists.length === 0 ? (
        <div className="google-tasks-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => void loadTasks()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {error && (
            <div className="google-tasks-error" role="alert">
              <p>{error}</p>
              <button type="button" onClick={() => void loadTasks()}>
                Try again
              </button>
            </div>
          )}
          <div className="google-task-group-toolbar">
            <div className="google-task-group-picker" ref={groupPickerRef}>
              <span className="google-task-group-label" id="google-task-group-label">
                Task group
              </span>
              <button
                ref={groupPickerButtonRef}
                type="button"
                className="google-task-group-select"
                role="combobox"
                aria-label="Task group"
                aria-labelledby="google-task-group-label"
                aria-haspopup="listbox"
                aria-expanded={groupPickerOpen}
                aria-controls="google-task-group-options"
                disabled={taskLists.length === 0}
                onClick={() => setGroupPickerOpen((open) => !open)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    const current = Math.max(
                      0,
                      taskLists.findIndex((list) => list.id === selectedList?.id),
                    );
                    focusGroupOption(current + (event.key === "ArrowDown" ? 1 : -1));
                  } else if (event.key === "Home" || event.key === "End") {
                    event.preventDefault();
                    focusGroupOption(event.key === "Home" ? 0 : taskLists.length - 1);
                  }
                }}
              >
                <span>{selectedList?.title ?? "No task groups"}</span>
                <ChevronDown size={15} aria-hidden="true" />
              </button>
              {groupPickerOpen && (
                <div
                  className="google-task-group-options"
                  id="google-task-group-options"
                  role="listbox"
                  aria-labelledby="google-task-group-label"
                >
                  {taskLists.map((list, index) => (
                    <button
                      ref={(node) => {
                        groupOptionRefs.current[index] = node;
                      }}
                      type="button"
                      role="option"
                      aria-selected={list.id === selectedList?.id}
                      className={list.id === selectedList?.id ? "selected" : ""}
                      key={list.id}
                      onClick={() => {
                        setSelectedListId(list.id);
                        setGroupPickerOpen(false);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                          event.preventDefault();
                          focusGroupOption(index + (event.key === "ArrowDown" ? 1 : -1));
                        } else if (event.key === "Home" || event.key === "End") {
                          event.preventDefault();
                          focusGroupOption(event.key === "Home" ? 0 : taskLists.length - 1);
                        }
                      }}
                    >
                      <span>{list.title}</span>
                      {list.id === selectedList?.id && <span aria-hidden="true">✓</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <span>
              {openCount} open · {doneCount} done
            </span>
            <button
              type="button"
              className="secondary-button"
              onClick={() => setGroupFormOpen((open) => !open)}
              aria-expanded={groupFormOpen}
            >
              <Plus size={14} /> {groupFormOpen ? "Close" : "New group"}
            </button>
            <button
              ref={addTaskButtonRef}
              className="secondary-button google-task-add-trigger"
              type="button"
              disabled={!selectedList || busyTaskKey !== null}
              onClick={() => {
                setTaskFormError("");
                setTaskFormOpen(true);
              }}
            >
              <Plus size={15} /> Add task
            </button>
          </div>

          {groupFormOpen && (
            <form
              className="google-task-add-form"
              autoComplete="off"
              onSubmit={(event) => void createGroup(event)}
            >
              <label htmlFor="google-task-group-name">New task group</label>
              <div>
                <input
                  id="google-task-group-name"
                  value={groupDraft}
                  onChange={(event) => setGroupDraft(event.target.value)}
                  maxLength={100}
                  placeholder="e.g. University"
                  required
                />
                <button
                  className="secondary-button"
                  type="submit"
                  disabled={!groupDraft.trim() || busyTaskKey !== null}
                >
                  Create group
                </button>
              </div>
            </form>
          )}

          {taskFormOpen && (
            <div className="google-task-modal-backdrop">
              <button
                className="google-task-modal-dismiss"
                type="button"
                aria-label="Dismiss task dialog"
                tabIndex={-1}
                disabled={busyTaskKey === "create"}
                onClick={() => {
                  setTaskFormOpen(false);
                }}
              />
              <section
                className="google-task-modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="google-task-modal-title"
                onKeyDown={(event) => {
                  if (event.key !== "Tab") return;
                  const focusable = event.currentTarget.querySelectorAll<HTMLElement>(
                    "button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)",
                  );
                  const first = focusable[0];
                  const last = focusable[focusable.length - 1];
                  if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last?.focus();
                  } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first?.focus();
                  }
                }}
              >
                <header className="google-task-modal-heading">
                  <div>
                    <span>New task</span>
                    <h4 id="google-task-modal-title">Add to {selectedList?.title ?? "tasks"}</h4>
                  </div>
                  <button
                    className="google-task-modal-close"
                    type="button"
                    aria-label="Close task form"
                    disabled={busyTaskKey === "create"}
                    onClick={() => {
                      setTaskFormOpen(false);
                    }}
                  >
                    <X size={17} />
                  </button>
                </header>
                <form
                  className="google-task-add-form"
                  autoComplete="off"
                  onSubmit={(event) => void createTask(event)}
                >
                  <label htmlFor="google-task-title">Task name</label>
                  <div className="google-task-add-row">
                    <input
                      ref={taskTitleRef}
                      id="google-task-title"
                      autoComplete="off"
                      value={taskDraft}
                      onChange={(event) => setTaskDraft(event.target.value)}
                      maxLength={160}
                      placeholder="What needs to get done?"
                      disabled={!selectedList}
                      required
                    />
                    <TaskDatePicker
                      label="Task due date"
                      value={dueDraft}
                      onChange={setDueDraft}
                      allowClear
                    />
                  </div>
                  <textarea
                    autoComplete="off"
                    aria-label="Task details"
                    value={notesDraft}
                    onChange={(event) => setNotesDraft(event.target.value)}
                    maxLength={2000}
                    placeholder="Details (optional)"
                  />
                  <div className="google-task-schedule-fields">
                    <label>
                      Start time
                      <input
                        type="time"
                        aria-label="Task start time"
                        value={scheduleStart}
                        onChange={(event) => setScheduleStart(event.target.value)}
                      />
                    </label>
                    <label>
                      End time
                      <input
                        type="time"
                        aria-label="Task end time"
                        value={scheduleEnd}
                        onChange={(event) => setScheduleEnd(event.target.value)}
                      />
                    </label>
                    <small>Add times to put this task on your Daymark Google Calendar.</small>
                  </div>
                  {taskFormError && (
                    <p className="google-task-modal-error" role="alert">
                      {taskFormError}
                    </p>
                  )}
                  <footer className="google-task-modal-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      disabled={busyTaskKey === "create"}
                      onClick={() => {
                        setTaskFormOpen(false);
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={!selectedList || !taskDraft.trim() || busyTaskKey !== null}
                    >
                      <Plus size={15} /> Create task
                    </button>
                  </footer>
                </form>
              </section>
            </div>
          )}

          {!selectedList ? (
            <div className="planner-empty">
              <p>No task groups yet.</p>
              <small>Create a group above to start organizing your tasks.</small>
            </div>
          ) : selectedList.tasks.length === 0 ? (
            <div className="planner-empty">
              <p>No tasks in {selectedList.title} yet.</p>
              <small>New tasks will also appear on their due dates in the Planner calendar.</small>
            </div>
          ) : (
            <ul className="google-task-lists">
              {selectedList.tasks.map((task) => {
                const key = `${selectedList.id}:${task.id}`;
                const due = dueLabel(task.due);
                const editing = editingTaskId === task.id;
                const scheduledEvent = scheduledEvents[taskReference(selectedList.id, task.id)];
                return (
                  <li
                    id={`google-task-${task.id}`}
                    className={`google-task-row${task.completed ? " completed" : ""}${enteringTaskKey === taskReference(selectedList.id, task.id) ? " task-entering" : ""}`}
                    key={task.id}
                  >
                    <label className="google-task-check">
                      <input
                        type="checkbox"
                        checked={task.completed}
                        disabled={busyTaskKey !== null}
                        onChange={() => void toggleTask(selectedList, task)}
                        aria-label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`}
                      />
                      <span className="google-task-check-visual" aria-hidden="true">
                        <svg viewBox="0 0 20 20" fill="none" focusable="false" aria-hidden="true">
                          <path d="M4.5 10.2 8.3 14 15.8 6.2" pathLength="1" />
                        </svg>
                      </span>
                    </label>
                    <div className="google-task-copy">
                      {editing ? (
                        <div className="google-task-edit-form">
                          <input
                            autoComplete="off"
                            aria-label="Task title"
                            value={editTitle}
                            onChange={(event) => setEditTitle(event.target.value)}
                            maxLength={160}
                          />
                          <textarea
                            autoComplete="off"
                            aria-label="Task details"
                            value={editNotes}
                            onChange={(event) => setEditNotes(event.target.value)}
                            maxLength={2000}
                          />
                          <TaskDatePicker
                            label="Task due date"
                            value={editDue}
                            onChange={setEditDue}
                            allowClear
                          />
                          <div className="google-task-schedule-fields">
                            <div>
                              <span>Calendar date</span>
                              <TaskDatePicker
                                label="Task calendar date"
                                value={editScheduleDate}
                                onChange={setEditScheduleDate}
                                allowClear
                              />
                            </div>
                            <label>
                              Start time
                              <input
                                type="time"
                                aria-label="Task start time"
                                value={editScheduleStart}
                                onChange={(event) => setEditScheduleStart(event.target.value)}
                              />
                            </label>
                            <label>
                              End time
                              <input
                                type="time"
                                aria-label="Task end time"
                                value={editScheduleEnd}
                                onChange={(event) => setEditScheduleEnd(event.target.value)}
                              />
                            </label>
                          </div>
                          <div>
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={!editTitle.trim() || busyTaskKey !== null}
                              onClick={() => void saveTask(task)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="google-tasks-refresh"
                              onClick={() => setEditingTaskId(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <strong>{task.title}</strong>
                          {(task.notes || due) && (
                            <small>
                              {task.notes}
                              {task.notes && due ? " · " : ""}
                              {due}
                            </small>
                          )}
                          {scheduledEvent && (
                            <small>Calendar · {scheduledTimeLabel(scheduledEvent)}</small>
                          )}
                        </>
                      )}
                    </div>
                    {!editing && (
                      <div className="google-task-actions">
                        <button
                          type="button"
                          className="google-tasks-refresh"
                          onClick={() => {
                            setEditingTaskId(task.id);
                            setEditTitle(task.title);
                            setEditNotes(task.notes ?? "");
                            setEditDue(dueDate(task.due));
                            setEditScheduleDate(scheduledEvent?.startDate ?? dueDate(task.due));
                            setEditScheduleStart(
                              scheduledEvent
                                ? `${String(new Date(scheduledEvent.startAt).getHours()).padStart(2, "0")}:${String(new Date(scheduledEvent.startAt).getMinutes()).padStart(2, "0")}`
                                : "",
                            );
                            setEditScheduleEnd(
                              scheduledEvent
                                ? `${String(new Date(scheduledEvent.endAt).getHours()).padStart(2, "0")}:${String(new Date(scheduledEvent.endAt).getMinutes()).padStart(2, "0")}`
                                : "",
                            );
                          }}
                          disabled={busyTaskKey !== null}
                          aria-label={`Edit ${task.title}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="todo-delete"
                          onClick={() => void deleteTask(selectedList, task)}
                          disabled={busyTaskKey !== null}
                          aria-label={`Delete ${task.title}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                    {busyTaskKey === key && (
                      <span className="google-task-pending" role="status">
                        Saving…
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
