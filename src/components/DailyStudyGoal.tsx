import { type FormEvent, useState } from "react";
import { formatLocalDate } from "../domain/dates";
import {
  clearDailyStudyGoal,
  loadDailyStudyGoalMinutes,
  saveDailyStudyGoalMinutes,
} from "../domain/studyGoal";
import { type StudySession, studySessionSliceForDate } from "../domain/studySessions";
import "../styles/weeklyStudyGoal.css";

function formatStudyTime(seconds: number) {
  if (seconds > 0 && seconds < 60) return "under 1m";
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours > 0 ? (remainder > 0 ? `${hours}h ${remainder}m` : `${hours}h`) : `${minutes}m`;
}

function formatGoal(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return hours > 0 ? (remainder > 0 ? `${hours}h ${remainder}m` : `${hours}h`) : `${minutes}m`;
}

export function DailyStudyGoal({
  studySessions,
  today = new Date(),
}: {
  studySessions: readonly StudySession[];
  today?: Date;
}) {
  const [goalMinutes, setGoalMinutes] = useState(loadDailyStudyGoalMinutes);
  const [editing, setEditing] = useState(false);
  const [hoursDraft, setHoursDraft] = useState("");
  const [error, setError] = useState("");
  const date = formatLocalDate(today);
  const totalSeconds = studySessions.reduce(
    (total, session) => total + (studySessionSliceForDate(session, date)?.durationSeconds ?? 0),
    0,
  );
  const targetSeconds = (goalMinutes ?? 0) * 60;
  const remainingSeconds = Math.max(0, targetSeconds - totalSeconds);
  const progress = targetSeconds > 0 ? Math.min(100, (totalSeconds / targetSeconds) * 100) : 0;
  const dateLabel = today.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });

  function beginEditing() {
    setHoursDraft(goalMinutes === null ? "" : String(goalMinutes / 60));
    setError("");
    setEditing(true);
  }

  function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hours = Number(hoursDraft);
    if (!Number.isFinite(hours) || hours < 0.25 || hours > 24) {
      setError("Enter a daily target from 15 minutes to 24 hours.");
      return;
    }
    const minutes = Math.round(hours * 60);
    if (!saveDailyStudyGoalMinutes(minutes)) {
      setError("Could not save this target on this device.");
      return;
    }
    setGoalMinutes(minutes);
    setEditing(false);
    setError("");
  }

  function clearGoal() {
    if (!clearDailyStudyGoal()) {
      setError("Could not clear this target on this device.");
      return;
    }
    setGoalMinutes(null);
    setHoursDraft("");
    setEditing(false);
    setError("");
  }

  const progressCopy =
    goalMinutes !== null && totalSeconds >= targetSeconds
      ? `${formatStudyTime(totalSeconds)} studied today · target reached`
      : `${formatStudyTime(totalSeconds)} of ${formatGoal(goalMinutes ?? 0)} · ${formatStudyTime(remainingSeconds)} remaining`;

  return (
    <section
      className="weekly-study-goal daily-study-goal-card"
      data-scroll-reveal
      aria-labelledby="daily-study-goal-title"
    >
      <header className="weekly-study-goal-header">
        <div>
          <h2 id="daily-study-goal-title">Daily study target</h2>
          <p className="weekly-study-goal-range">Today · {dateLabel}</p>
        </div>
        {goalMinutes !== null && !editing && (
          <div className="weekly-study-goal-actions">
            <button type="button" onClick={beginEditing}>
              Edit
            </button>
            <button type="button" onClick={clearGoal}>
              Clear
            </button>
          </div>
        )}
      </header>

      {editing ? (
        <form className="weekly-study-goal-form" onSubmit={saveGoal}>
          <label htmlFor="daily-study-goal-hours">Hours per day</label>
          <div className="weekly-study-goal-input-row">
            <input
              id="daily-study-goal-hours"
              type="number"
              min="0.25"
              max="24"
              step="0.25"
              inputMode="decimal"
              value={hoursDraft}
              onChange={(event) => setHoursDraft(event.target.value)}
              required
            />
            <button type="submit">Save target</button>
            <button type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
          {error && (
            <p className="weekly-study-goal-error" role="alert">
              {error}
            </p>
          )}
        </form>
      ) : goalMinutes === null ? (
        <div className="weekly-study-goal-empty">
          <p>Set a daily target to see how today is going.</p>
          <button type="button" onClick={beginEditing}>
            Set target
          </button>
          {error && (
            <p className="weekly-study-goal-error" role="alert">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="weekly-study-goal-progress-wrap">
          <div className="weekly-study-goal-summary">
            <strong>{formatStudyTime(totalSeconds)}</strong>
            <span>of {formatGoal(goalMinutes)}</span>
          </div>
          <div
            className="weekly-study-goal-progress"
            role="progressbar"
            aria-label="Daily study time"
            aria-valuemin={0}
            aria-valuemax={targetSeconds}
            aria-valuenow={Math.min(totalSeconds, targetSeconds)}
            aria-valuetext={progressCopy}
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <p className="weekly-study-goal-copy" role="status">
            {progressCopy}
          </p>
          {error && (
            <p className="weekly-study-goal-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
