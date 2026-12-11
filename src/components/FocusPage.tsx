import { useEffect, useMemo, useRef, useState } from "react";
import {
  loadFocusTimerPreferences,
  playTimerEndSound,
  saveFocusTimerPreferences,
  unlockTimerAudio,
} from "../domain/focusTimerPreferences";
import {
  formatDuration,
  normalizeStudySessions,
  normalizeStudySubjects,
  publishStudySessions,
  STUDY_STORAGE_KEY,
  type StudySession,
  type StudySubject,
} from "../domain/studySessions";
import type { TodoItem } from "../types/models";
import "../styles/focusTimerControls.css";

type TimerStyle = "stopwatch" | "pomodoro";
type PendingSession = Omit<StudySession, "notes">;
type SavedState = {
  style: TimerStyle;
  mode: "focus" | "break";
  remainingMs: number;
  endsAt: number | null;
  startedAt: string | null;
  taskId: string;
  subjectId: string;
  subjects: StudySubject[];
  sessions: StudySession[];
  pendingSession: PendingSession | null;
  sessionNotes: string;
};
const DEFAULT_STATE: SavedState = {
  style: "stopwatch",
  mode: "focus",
  remainingMs: 0,
  endsAt: null,
  startedAt: null,
  taskId: "",
  subjectId: "",
  subjects: [],
  sessions: [],
  pendingSession: null,
  sessionNotes: "",
};
const timerPreferencesValueFor = (
  mode: "focus" | "break",
  preferences: ReturnType<typeof loadFocusTimerPreferences>,
) => (mode === "focus" ? preferences.focusMinutes : preferences.breakMinutes);

function loadState(): SavedState {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STUDY_STORAGE_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return DEFAULT_STATE;
    const stored = parsed as Record<string, unknown>;
    const legacyTimer = stored.mode !== undefined || stored.remainingMs !== undefined;
    const subjects = normalizeStudySubjects(stored.subjects);
    const sessions = normalizeStudySessions(stored.sessions);
    const pendingSession = normalizePendingSession(stored.pendingSession);
    const hasSavedPendingSession =
      pendingSession !== null && sessions.some((session) => session.id === pendingSession.id);
    return {
      ...DEFAULT_STATE,
      ...stored,
      style:
        stored.style === "pomodoro" || stored.style === "stopwatch"
          ? stored.style
          : legacyTimer
            ? "pomodoro"
            : "stopwatch",
      startedAt: typeof stored.startedAt === "string" ? stored.startedAt : null,
      subjectId: subjects.some((subject) => subject.id === stored.subjectId)
        ? (stored.subjectId as string)
        : "",
      subjects,
      sessions,
      pendingSession: hasSavedPendingSession ? null : pendingSession,
      sessionNotes: hasSavedPendingSession
        ? ""
        : typeof stored.sessionNotes === "string"
          ? stored.sessionNotes.slice(0, 1000)
          : "",
    };
  } catch {
    return DEFAULT_STATE;
  }
}

function normalizePendingSession(value: unknown): PendingSession | null {
  const normalized = normalizeStudySessions(
    value && typeof value === "object" ? [{ ...(value as object), notes: "" }] : [],
  )[0];
  if (!normalized || normalized.durationSeconds < 1) return null;
  const { notes: _notes, ...pendingSession } = normalized;
  return pendingSession;
}

export function FocusPage({
  tasks,
  onSessionsChange,
}: {
  tasks: TodoItem[];
  onSessionsChange: (sessions: StudySession[]) => void;
}) {
  const [timerPreferences, setTimerPreferences] = useState(loadFocusTimerPreferences);
  const [saved, setSaved] = useState<SavedState>(() => {
    const state = loadState();
    const defaultMs = (state.mode === "focus" ? 25 : 5) * 60_000;
    return state.style === "pomodoro" &&
      state.endsAt === null &&
      state.startedAt === null &&
      state.remainingMs === defaultMs
      ? {
          ...state,
          remainingMs: timerPreferencesValueFor(state.mode, loadFocusTimerPreferences()) * 60_000,
        }
      : state;
  });
  const [now, setNow] = useState(Date.now());
  const pendingSession = saved.pendingSession;
  const sessionNotes = saved.sessionNotes;
  const [subjectFormOpen, setSubjectFormOpen] = useState(false);
  const [subjectNameDraft, setSubjectNameDraft] = useState("");
  const [subjectColorDraft, setSubjectColorDraft] = useState("#a69b82");
  const subjectNameInputRef = useRef<HTMLInputElement>(null);
  const sessionNotesRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    try {
      globalThis.localStorage?.setItem(STUDY_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      /* Storage can be unavailable in private or test contexts. */
    }
  }, [saved]);
  useEffect(() => {
    onSessionsChange(saved.sessions);
    publishStudySessions(saved.sessions);
  }, [saved.sessions, onSessionsChange]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (subjectFormOpen) subjectNameInputRef.current?.focus();
  }, [subjectFormOpen]);
  useEffect(() => {
    if (pendingSession) sessionNotesRef.current?.focus();
  }, [pendingSession]);

  const task = tasks.find((item) => item.id === saved.taskId) ?? null;
  const subject = saved.subjects.find((item) => item.id === saved.subjectId) ?? null;
  const running = saved.endsAt !== null;
  const canConfigureIntervals = !running && saved.startedAt === null && pendingSession === null;
  const elapsed =
    saved.style === "stopwatch"
      ? Math.max(0, running ? now - (saved.endsAt ?? now) : saved.remainingMs)
      : Math.max(0, running ? (saved.endsAt ?? now) - now : saved.remainingMs);
  const total = timerPreferencesValueFor(saved.mode, timerPreferences) * 60_000;
  const progress =
    saved.style === "stopwatch" ? (elapsed % 3_600_000) / 3_600_000 : 1 - elapsed / total;
  const timeLabel = useMemo(() => formatDuration(Math.floor(elapsed / 1000)), [elapsed]);

  useEffect(() => {
    if (saved.style !== "pomodoro" || !running || elapsed > 0) return;
    const configuredEndAt = saved.endsAt;
    if (configuredEndAt === null) return;
    const endedAt = new Date(configuredEndAt).toISOString();
    playTimerEndSound(timerPreferences.endSound);
    const completedFocusSession =
      saved.mode === "focus"
        ? {
            id: crypto.randomUUID(),
            startedAt: saved.startedAt ?? new Date(configuredEndAt - total).toISOString(),
            endedAt,
            durationSeconds: Math.round(total / 1000),
            taskId: saved.taskId || null,
            taskTitle: tasks.find((item) => item.id === saved.taskId)?.title ?? null,
            subjectId: subject?.id ?? null,
            subjectName: subject?.name ?? null,
            subjectColor: subject?.color ?? null,
          }
        : null;
    setSaved((current) => {
      return {
        ...current,
        endsAt: null,
        startedAt: null,
        remainingMs: timerPreferencesValueFor(current.mode, timerPreferences) * 60_000,
        pendingSession: completedFocusSession ?? current.pendingSession,
        sessionNotes: completedFocusSession ? "" : current.sessionNotes,
      };
    });
  }, [
    elapsed,
    running,
    saved.style,
    saved.mode,
    saved.startedAt,
    saved.taskId,
    subject?.id,
    subject?.name,
    subject?.color,
    tasks,
    timerPreferences,
    total,
    saved.endsAt,
  ]);

  function start() {
    if (saved.style === "pomodoro") unlockTimerAudio();
    setSaved((state) => ({
      ...state,
      endsAt:
        state.style === "stopwatch"
          ? Date.now() - state.remainingMs
          : Date.now() + state.remainingMs,
      startedAt: state.startedAt ?? new Date().toISOString(),
    }));
  }
  function addSubject(event: React.FormEvent) {
    event.preventDefault();
    const name = subjectNameDraft.trim();
    if (
      !name ||
      saved.subjects.some((item) => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())
    )
      return;
    const created = { id: crypto.randomUUID(), name: name.slice(0, 36), color: subjectColorDraft };
    setSaved((state) => ({
      ...state,
      subjects: [...state.subjects, created],
      subjectId: running || elapsed > 0 ? state.subjectId : created.id,
    }));
    setSubjectNameDraft("");
    setSubjectFormOpen(false);
  }
  function pause() {
    setSaved((state) => ({
      ...state,
      endsAt: null,
      remainingMs:
        state.style === "stopwatch"
          ? Math.max(0, Date.now() - (state.endsAt ?? Date.now()))
          : Math.max(0, (state.endsAt ?? Date.now()) - Date.now()),
    }));
  }
  function reset() {
    setSaved((state) => ({
      ...state,
      endsAt: null,
      startedAt: null,
      remainingMs:
        state.style === "stopwatch"
          ? 0
          : timerPreferencesValueFor(state.mode, timerPreferences) * 60_000,
    }));
  }
  function changeStyle(style: TimerStyle) {
    setSaved((state) => ({
      ...state,
      style,
      mode: "focus",
      endsAt: null,
      startedAt: null,
      remainingMs: style === "stopwatch" ? 0 : timerPreferences.focusMinutes * 60_000,
    }));
  }
  function adjustPomodoroMinutes(mode: "focus" | "break", change: number) {
    const lowerBound = mode === "focus" ? 5 : 1;
    const upperBound = mode === "focus" ? 180 : 60;
    const value = timerPreferencesValueFor(mode, timerPreferences);
    const nextValue = Math.min(upperBound, Math.max(lowerBound, value + change));
    if (nextValue === value) return;
    const next = saveFocusTimerPreferences({
      ...timerPreferences,
      [mode === "focus" ? "focusMinutes" : "breakMinutes"]: nextValue,
    });
    setTimerPreferences(next);
    if (saved.style === "pomodoro" && saved.mode === mode && canConfigureIntervals) {
      setSaved((state) => ({ ...state, remainingMs: nextValue * 60_000 }));
    }
  }
  function finish() {
    if (saved.style === "pomodoro" && saved.mode === "break") {
      reset();
      return;
    }
    const durationSeconds = Math.floor(
      (saved.style === "pomodoro" ? total - elapsed : elapsed) / 1000,
    );
    if (durationSeconds < 1) {
      reset();
      return;
    }
    const endedAt = new Date().toISOString();
    const completedSession: PendingSession = {
      id: crypto.randomUUID(),
      startedAt: saved.startedAt ?? new Date(Date.now() - durationSeconds * 1000).toISOString(),
      endedAt,
      durationSeconds,
      taskId: task?.id ?? null,
      taskTitle: task?.title ?? null,
      subjectId: subject?.id ?? null,
      subjectName: subject?.name ?? null,
      subjectColor: subject?.color ?? null,
    };
    const finishAt = Date.now();
    setSaved((state) => ({
      ...state,
      endsAt: null,
      remainingMs:
        state.style === "stopwatch"
          ? Math.max(0, finishAt - (state.endsAt ?? finishAt))
          : Math.max(0, (state.endsAt ?? finishAt) - finishAt),
      pendingSession: completedSession,
      sessionNotes: "",
    }));
  }
  function saveFinishedSession(event: React.FormEvent) {
    event.preventDefault();
    if (!pendingSession) return;
    setSaved((state) => ({
      ...state,
      endsAt: null,
      startedAt: null,
      remainingMs:
        state.style === "stopwatch"
          ? 0
          : timerPreferencesValueFor(state.mode, timerPreferences) * 60_000,
      sessions: state.sessions.some((session) => session.id === pendingSession.id)
        ? state.sessions
        : [{ ...pendingSession, notes: sessionNotes.trim() }, ...state.sessions].slice(0, 250),
      pendingSession: state.pendingSession?.id === pendingSession.id ? null : state.pendingSession,
      sessionNotes: state.pendingSession?.id === pendingSession.id ? "" : state.sessionNotes,
    }));
  }

  return (
    <div className="focus-page">
      <section className="panel focus-panel" aria-label="Study timer">
        <p className="eyebrow">YOUR STUDY TIME</p>
        <h2>
          {saved.style === "stopwatch" ? "Study timer" : saved.mode === "focus" ? "Focus" : "Break"}
        </h2>
        <div className="focus-modes" role="group" aria-label="Timer style">
          <button
            className={saved.style === "stopwatch" ? "selected" : ""}
            disabled={running || elapsed > 0}
            onClick={() => changeStyle("stopwatch")}
          >
            Stopwatch
          </button>
          <button
            className={saved.style === "pomodoro" ? "selected" : ""}
            disabled={running || elapsed > 0}
            onClick={() => changeStyle("pomodoro")}
          >
            Pomodoro
          </button>
        </div>
        {saved.style === "pomodoro" && (
          <div
            className="focus-modes focus-break-modes"
            role="group"
            aria-label="Pomodoro interval"
          >
            <button
              className={saved.mode === "focus" ? "selected" : ""}
              disabled={!canConfigureIntervals}
              onClick={() =>
                setSaved((state) => ({
                  ...state,
                  mode: "focus",
                  startedAt: null,
                  remainingMs: timerPreferences.focusMinutes * 60_000,
                }))
              }
            >
              Focus · {timerPreferences.focusMinutes} min
            </button>
            <button
              className={saved.mode === "break" ? "selected" : ""}
              disabled={!canConfigureIntervals}
              onClick={() =>
                setSaved((state) => ({
                  ...state,
                  mode: "break",
                  startedAt: null,
                  remainingMs: timerPreferences.breakMinutes * 60_000,
                }))
              }
            >
              Break · {timerPreferences.breakMinutes} min
            </button>
          </div>
        )}
        {saved.style === "pomodoro" && (
          <div className="pomodoro-duration-controls" aria-label="Adjust Pomodoro durations">
            {(["focus", "break"] as const).map((mode) => {
              const value = timerPreferencesValueFor(mode, timerPreferences);
              const minimum = mode === "focus" ? 5 : 1;
              const maximum = mode === "focus" ? 180 : 60;
              return (
                <div className="pomodoro-duration-control" key={mode}>
                  <span>{mode === "focus" ? "Focus length" : "Break length"}</span>
                  <div>
                    <button
                      type="button"
                      aria-label={`Decrease ${mode} time`}
                      disabled={!canConfigureIntervals || value <= minimum}
                      onClick={() => adjustPomodoroMinutes(mode, -1)}
                    >
                      −
                    </button>
                    <strong>{value} min</strong>
                    <button
                      type="button"
                      aria-label={`Increase ${mode} time`}
                      disabled={!canConfigureIntervals || value >= maximum}
                      onClick={() => adjustPomodoroMinutes(mode, 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <button
          type="button"
          className={`focus-clock ${running ? "is-running" : ""}`}
          onClick={start}
          disabled={running || pendingSession !== null}
          aria-label={`${running ? "Timer running" : elapsed > 0 ? "Resume" : "Start"} ${saved.style === "pomodoro" ? saved.mode : "stopwatch"}; ${timeLabel} ${saved.style === "stopwatch" ? "elapsed" : "remaining"}`}
        >
          <svg viewBox="0 0 220 220" aria-hidden="true">
            <circle className="focus-clock-track" cx="110" cy="110" r="96" />
            <circle
              className="focus-clock-progress"
              cx="110"
              cy="110"
              r="96"
              pathLength="1"
              style={{ strokeDashoffset: saved.style === "stopwatch" ? 1 - progress : progress }}
            />
          </svg>
          <div className="focus-clock-reading">
            <strong>{timeLabel}</strong>
            <span>{saved.style === "stopwatch" ? "elapsed" : "time left"}</span>
          </div>
        </button>
        <div className="study-subject-picker">
          <label className="focus-task-label">
            Study subject
            <select
              disabled={pendingSession !== null || running || elapsed > 0}
              value={saved.subjectId}
              onChange={(event) =>
                setSaved((state) => ({ ...state, subjectId: event.target.value }))
              }
            >
              <option value="">General study</option>
              {saved.subjects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="study-add-subject"
            onClick={() => setSubjectFormOpen((open) => !open)}
          >
            {subjectFormOpen ? "Close" : "+ Add subject"}
          </button>
        </div>
        {subjectFormOpen && (
          <form className="study-subject-form" onSubmit={addSubject}>
            <label>
              Subject name
              <input
                ref={subjectNameInputRef}
                maxLength={36}
                value={subjectNameDraft}
                onChange={(event) => setSubjectNameDraft(event.target.value)}
                placeholder="e.g. Biology"
              />
            </label>
            <label>
              Colour
              <input
                aria-label="Choose subject colour"
                type="color"
                value={subjectColorDraft}
                onChange={(event) => setSubjectColorDraft(event.target.value)}
              />
            </label>
            <button className="secondary-button" disabled={!subjectNameDraft.trim()}>
              Add subject
            </button>
          </form>
        )}
        <label className="focus-task-label">
          Task <span className="optional-label">optional</span>
          <select
            disabled={pendingSession !== null || running || elapsed > 0}
            value={saved.taskId}
            onChange={(event) => setSaved((state) => ({ ...state, taskId: event.target.value }))}
          >
            <option value="">No task linked</option>
            {tasks.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        <div className="focus-actions">
          {running ? (
            <button className="secondary-button" onClick={pause}>
              Pause
            </button>
          ) : (
            <button className="primary-button" onClick={start} disabled={pendingSession !== null}>
              {elapsed > 0 ? "Resume" : "Start studying"}
            </button>
          )}
          <button
            className="secondary-button"
            onClick={reset}
            disabled={elapsed === 0 || pendingSession !== null}
          >
            Reset
          </button>
          <button
            className="secondary-button"
            onClick={finish}
            disabled={elapsed === 0 || pendingSession !== null}
          >
            Finish session
          </button>
        </div>
        {(task || subject) && (
          <p className="focus-selected-task">
            Tracking <strong>{subject?.name ?? "General study"}</strong>
            {task && <> · {task.title}</>}
          </p>
        )}
        {pendingSession && (
          <form className="study-notes-form" onSubmit={saveFinishedSession}>
            <div>
              <strong>What did you work on?</strong>
              <span>
                {formatDuration(pendingSession.durationSeconds)} ·{" "}
                {pendingSession.subjectName ?? pendingSession.taskTitle ?? "General study"}
              </span>
            </div>
            <textarea
              ref={sessionNotesRef}
              maxLength={1000}
              value={sessionNotes}
              onChange={(event) =>
                setSaved((state) => ({ ...state, sessionNotes: event.target.value }))
              }
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="Add a quick note about this session…"
              aria-label="Study session notes"
            />
            <div className="study-notes-actions">
              <small>Ctrl + Enter to save</small>
              <span>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() =>
                    setSaved((state) => ({
                      ...state,
                      pendingSession: null,
                      sessionNotes: "",
                    }))
                  }
                >
                  Cancel
                </button>
                <button className="primary-button">Save session</button>
              </span>
            </div>
          </form>
        )}
        <p className="focus-session-count">
          {formatDuration(
            saved.sessions.reduce((sum, session) => sum + session.durationSeconds, 0),
          )}{" "}
          logged · {saved.sessions.length} sessions
        </p>
      </section>
    </div>
  );
}
