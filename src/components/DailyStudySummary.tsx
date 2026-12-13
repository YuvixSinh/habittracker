import { type FormEvent, useEffect, useMemo, useState } from "react";
import {
  clearDailyStudyGoal,
  loadDailyStudyGoalMinutes,
  saveDailyStudyGoalMinutes,
} from "../domain/studyGoal";
import {
  formatClockTime,
  formatDuration,
  loadStudySessions,
  STUDY_SESSIONS_EVENT,
  type StudySession,
  studySessionSliceForDate,
} from "../domain/studySessions";

export function DailyStudySummary({ date }: { date: string }) {
  const [allSessions, setAllSessions] = useState<StudySession[]>(loadStudySessions);
  const [goalMinutes, setGoalMinutes] = useState(loadDailyStudyGoalMinutes);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalHoursDraft, setGoalHoursDraft] = useState("");
  const [goalError, setGoalError] = useState("");
  useEffect(() => {
    const refresh = (event?: Event) =>
      setAllSessions(
        event instanceof CustomEvent ? (event.detail as StudySession[]) : loadStudySessions(),
      );
    window.addEventListener(STUDY_SESSIONS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(STUDY_SESSIONS_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const sessions = useMemo(
    () =>
      allSessions
        .flatMap((session) => {
          const slice = studySessionSliceForDate(session, date);
          return slice ? [{ session, slice }] : [];
        })
        .sort((a, b) => a.slice.startedAt.localeCompare(b.slice.startedAt)),
    [allSessions, date],
  );
  const total = sessions.reduce((seconds, item) => seconds + item.slice.durationSeconds, 0);
  const targetSeconds = (goalMinutes ?? 0) * 60;
  const progress = targetSeconds > 0 ? Math.min(100, (total / targetSeconds) * 100) : 0;
  const remainingSeconds = Math.max(0, targetSeconds - total);

  function beginGoalEdit() {
    setGoalHoursDraft(goalMinutes === null ? "" : String(goalMinutes / 60));
    setGoalError("");
    setEditingGoal(true);
  }

  function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hours = Number(goalHoursDraft);
    if (!Number.isFinite(hours) || hours < 0.25 || hours > 24) {
      setGoalError("Choose a daily target from 15 minutes to 24 hours.");
      return;
    }
    const minutes = Math.round(hours * 60);
    if (!saveDailyStudyGoalMinutes(minutes)) {
      setGoalError("Could not save this target on this device.");
      return;
    }
    setGoalMinutes(minutes);
    setEditingGoal(false);
    setGoalError("");
  }

  function clearGoal() {
    if (!clearDailyStudyGoal()) {
      setGoalError("Could not clear this target on this device.");
      return;
    }
    setGoalMinutes(null);
    setEditingGoal(false);
    setGoalError("");
  }

  return (
    <section className="panel daily-study-panel" aria-labelledby="daily-study-title">
      <div className="section-heading">
        <div>
          <span className="section-icon">◷</span>
          <div>
            <h2 id="daily-study-title">Study time</h2>
            <p className="journal-meta">
              {formatDuration(total)} · {sessions.length} session{sessions.length === 1 ? "" : "s"}
            </p>
          </div>
        </div>
      </div>
      <div className="daily-study-goal">
        <div className="daily-study-goal-heading">
          <div>
            <strong>Daily target</strong>
            <span>
              {goalMinutes === null
                ? "Set a goal to see your progress"
                : `${formatDuration(total)} of ${formatDuration(targetSeconds)}`}
            </span>
          </div>
          {goalMinutes !== null && !editingGoal && (
            <div className="daily-study-goal-actions">
              <button type="button" onClick={beginGoalEdit}>
                Edit
              </button>
              <button type="button" onClick={clearGoal}>
                Clear
              </button>
            </div>
          )}
        </div>
        {editingGoal ? (
          <form className="daily-study-goal-form" onSubmit={saveGoal}>
            <label htmlFor="daily-study-goal-hours">Hours per day</label>
            <div>
              <input
                id="daily-study-goal-hours"
                type="number"
                min="0.25"
                max="24"
                step="0.25"
                inputMode="decimal"
                value={goalHoursDraft}
                onChange={(event) => setGoalHoursDraft(event.target.value)}
                required
              />
              <button type="submit" disabled={!goalHoursDraft}>
                Save target
              </button>
              <button type="button" onClick={() => setEditingGoal(false)}>
                Cancel
              </button>
            </div>
            {goalError && (
              <p className="daily-study-goal-error" role="alert">
                {goalError}
              </p>
            )}
          </form>
        ) : goalMinutes === null ? (
          <div className="daily-study-goal-empty">
            <button type="button" onClick={beginGoalEdit}>
              Set daily target
            </button>
            {goalError && (
              <p className="daily-study-goal-error" role="alert">
                {goalError}
              </p>
            )}
          </div>
        ) : (
          <>
            <div
              className="daily-study-goal-progress"
              role="progressbar"
              aria-label="Daily study time"
              aria-valuemin={0}
              aria-valuemax={targetSeconds}
              aria-valuenow={Math.min(total, targetSeconds)}
              aria-valuetext={
                total >= targetSeconds
                  ? `${formatDuration(total)} studied, daily target reached`
                  : `${formatDuration(total)} studied, ${formatDuration(remainingSeconds)} remaining`
              }
            >
              <span style={{ width: `${progress}%` }} />
            </div>
            <p className="daily-study-goal-copy" role="status">
              {total >= targetSeconds
                ? `${formatDuration(total)} studied · daily target reached`
                : `${formatDuration(remainingSeconds)} left to reach today’s target`}
            </p>
            {goalError && (
              <p className="daily-study-goal-error" role="alert">
                {goalError}
              </p>
            )}
          </>
        )}
      </div>
      {sessions.length === 0 ? (
        <p className="daily-study-empty">No study sessions logged for this day yet.</p>
      ) : (
        <ul className="daily-study-list">
          {sessions.map(({ session, slice }) => (
            <li key={session.id}>
              <span
                className="study-session-dot"
                style={{ backgroundColor: session.subjectColor ?? undefined }}
              />
              <div>
                <strong>{session.subjectName ?? session.taskTitle ?? "General study"}</strong>
                <small>
                  {formatClockTime(slice.startedAt)} – {formatClockTime(slice.endedAt)} ·{" "}
                  {formatDuration(slice.durationSeconds)}
                </small>
                {session.taskTitle && session.subjectName && (
                  <small>Task · {session.taskTitle}</small>
                )}
                {session.notes && <p>{session.notes}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
