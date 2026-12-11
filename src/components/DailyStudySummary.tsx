import { useEffect, useMemo, useState } from "react";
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
