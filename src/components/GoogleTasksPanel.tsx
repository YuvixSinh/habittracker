import { isTauri } from "@tauri-apps/api/core";
import { CheckSquare2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { type GoogleTask, type GoogleTaskList, googleTasksApi } from "../api/googleTasks";

function errorText(cause: unknown) {
  return typeof cause === "string"
    ? cause
    : cause instanceof Error
      ? cause.message
      : "Google Tasks could not be loaded. Try again.";
}

function dueLabel(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return `Due ${date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  })}`;
}

export function GoogleTasksPanel() {
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyTaskKey, setBusyTaskKey] = useState<string | null>(null);

  const loadTasks = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    setError("");
    try {
      const snapshot = await googleTasksApi.snapshot();
      setTaskLists(snapshot.taskLists ?? []);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isTauri()) void loadTasks();
    else setLoading(false);
  }, [loadTasks]);

  async function toggleTask(list: GoogleTaskList, task: GoogleTask) {
    const key = `${list.id}:${task.id}`;
    setBusyTaskKey(key);
    setError("");
    try {
      await googleTasksApi.setCompleted(list.id, task.id, !task.completed);
      await loadTasks(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusyTaskKey(null);
    }
  }

  const taskCount = taskLists.reduce((total, list) => total + list.tasks.length, 0);

  return (
    <section className="google-tasks-panel" aria-labelledby="google-tasks-title">
      <div className="google-tasks-heading">
        <div>
          <span className="google-tasks-icon" aria-hidden="true">
            <CheckSquare2 size={16} />
          </span>
          <div>
            <h3 id="google-tasks-title">Google Tasks</h3>
            <p>Tasks from your Google account</p>
          </div>
        </div>
        <button
          type="button"
          className="google-tasks-refresh"
          onClick={() => void loadTasks()}
          disabled={loading || busyTaskKey !== null || !isTauri()}
          aria-label="Refresh Google Tasks"
          title="Refresh Google Tasks"
        >
          <RefreshCw size={14} className={loading ? "is-spinning" : ""} />
          <span>Refresh</span>
        </button>
      </div>

      {!isTauri() ? (
        <p className="google-tasks-status">Google Tasks are available in the desktop app.</p>
      ) : loading ? (
        <p className="google-tasks-status" role="status">
          Loading Google Tasks…
        </p>
      ) : error ? (
        <div className="google-tasks-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => void loadTasks()}>
            Try again
          </button>
        </div>
      ) : taskCount === 0 ? (
        <p className="google-tasks-status">No Google Tasks yet.</p>
      ) : (
        <div className="google-task-lists">
          {taskLists.map((list) => (
            <section className="google-task-list" key={list.id} aria-label={list.title}>
              <div className="google-task-list-heading">
                <strong>{list.title}</strong>
                <span className="google-task-source">Google</span>
              </div>
              {list.tasks.map((task) => {
                const key = `${list.id}:${task.id}`;
                const due = dueLabel(task.due);
                return (
                  <label
                    className={`google-task-row${task.completed ? " completed" : ""}`}
                    key={task.id}
                  >
                    <input
                      type="checkbox"
                      checked={task.completed}
                      disabled={busyTaskKey !== null}
                      onChange={() => void toggleTask(list, task)}
                      aria-label={`${task.completed ? "Reopen" : "Complete"} ${task.title}`}
                    />
                    <span className="google-task-copy">
                      <strong>{task.title}</strong>
                      {(task.notes || due) && (
                        <small>
                          {task.notes}
                          {task.notes && due ? " · " : ""}
                          {due}
                        </small>
                      )}
                    </span>
                    {busyTaskKey === key && (
                      <span className="google-task-pending" role="status">
                        Saving…
                      </span>
                    )}
                  </label>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}
