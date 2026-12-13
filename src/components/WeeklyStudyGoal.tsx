import { type FormEvent, useState } from "react";
import {
  calculateWeeklyStudySeconds,
  clearWeeklyStudyGoal,
  getWeeklyStudyRange,
  loadWeeklyStudyGoalMinutes,
  saveWeeklyStudyGoalMinutes,
} from "../domain/studyGoal";
import type { StudySession } from "../domain/studySessions";
import "../styles/weeklyStudyGoal.css";

type WeeklyStudyGoalProps = {
  studySessions: readonly StudySession[];
  today?: Date;
};

function formatStudyTime(seconds: number) {
  if (seconds > 0 && seconds < 60) return "under 1m";
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours > 0) return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
  return `${minutes}m`;
}

function formatGoal(minutes: number) {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes > 0 ? `${hours}h ${remainingMinutes}m` : `${hours}h`;
}

function formatRangeDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function WeeklyStudyGoal({ studySessions, today = new Date() }: WeeklyStudyGoalProps) {
  const [goalMinutes, setGoalMinutes] = useState(loadWeeklyStudyGoalMinutes);
  const [editing, setEditing] = useState(false);
  const [hoursDraft, setHoursDraft] = useState("");
  const [error, setError] = useState("");
  const weeklySeconds = calculateWeeklyStudySeconds(today, studySessions);
  const targetSeconds = (goalMinutes ?? 0) * 60;
  const progress = targetSeconds > 0 ? Math.min(100, (weeklySeconds / targetSeconds) * 100) : 0;
  const range = getWeeklyStudyRange(today);
  const rangeLabel = `${formatRangeDate(range.startDate)}–${formatRangeDate(range.endDate)}`;

  function beginEditing() {
    setHoursDraft(goalMinutes === null ? "" : String(goalMinutes / 60));
    setError("");
    setEditing(true);
  }

  function saveGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const hours = Number(hoursDraft);
    if (!Number.isFinite(hours) || hours < 0.5 || hours > 168) {
      setError("Enter a target from 0.5 to 168 hours per week.");
      return;
    }
    const minutes = Math.round(hours * 60);
    if (!saveWeeklyStudyGoalMinutes(minutes)) {
      setError("Could not save this target on this device.");
      return;
    }
    setGoalMinutes(minutes);
    setEditing(false);
    setError("");
  }

  function clearGoal() {
    if (!clearWeeklyStudyGoal()) {
      setError("Could not clear this target on this device.");
      return;
    }
    setGoalMinutes(null);
    setHoursDraft("");
    setEditing(false);
    setError("");
  }

  const remainingSeconds = Math.max(0, targetSeconds - weeklySeconds);
  const progressCopy =
    weeklySeconds >= targetSeconds
      ? `${formatStudyTime(weeklySeconds)} studied this week · target reached`
      : `${formatStudyTime(weeklySeconds)} of ${formatGoal(goalMinutes ?? 0)} · ${formatStudyTime(remainingSeconds)} remaining`;

  return (
    <section
      className="weekly-study-goal"
      data-scroll-reveal
      role="region"
      aria-labelledby="weekly-study-goal-title"
    >
      <header className="weekly-study-goal-header">
        <div>
          <h2 id="weekly-study-goal-title">Weekly study target</h2>
          <p className="weekly-study-goal-range">Monday to today · {rangeLabel}</p>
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
          <label htmlFor="weekly-study-goal-hours">Hours per week</label>
          <div className="weekly-study-goal-input-row">
            <input
              id="weekly-study-goal-hours"
              type="number"
              min="0.5"
              max="168"
              step="0.5"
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
          <p>Set a weekly target if you’d like a simple way to track study time.</p>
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
            <strong>{formatStudyTime(weeklySeconds)}</strong>
            <span>of {formatGoal(goalMinutes)}</span>
          </div>
          <div
            className="weekly-study-goal-progress"
            role="progressbar"
            aria-label="Weekly study time"
            aria-valuemin={0}
            aria-valuemax={targetSeconds}
            aria-valuenow={Math.min(weeklySeconds, targetSeconds)}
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
