export type StudySession = {
  id: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  taskId: string | null;
  taskTitle: string | null;
  notes: string;
  subjectId?: string | null;
  subjectName?: string | null;
  subjectColor?: string | null;
};

export type StudySubject = { id: string; name: string; color: string };

export const STUDY_STORAGE_KEY = "daymark.focus.v1";
export const STUDY_SESSIONS_EVENT = "daymark:study-sessions";

type LegacySession = Partial<StudySession> & { endedAt: string; durationMinutes?: number };

export function normalizeStudySubjects(value: unknown): StudySubject[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): StudySubject[] => {
    if (!raw || typeof raw !== "object") return [];
    const subject = raw as Partial<StudySubject>;
    if (
      typeof subject.id !== "string" ||
      typeof subject.name !== "string" ||
      typeof subject.color !== "string"
    )
      return [];
    if (!/^#[\da-f]{6}$/i.test(subject.color) || !subject.name.trim()) return [];
    return [{ id: subject.id, name: subject.name.trim().slice(0, 36), color: subject.color }];
  });
}

export function normalizeStudySessions(value: unknown): StudySession[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): StudySession[] => {
    if (!raw || typeof raw !== "object" || typeof (raw as LegacySession).endedAt !== "string")
      return [];
    const session = raw as LegacySession;
    const endedAt = session.endedAt;
    const durationSeconds = Math.max(
      0,
      Math.floor(session.durationSeconds ?? (session.durationMinutes ?? 0) * 60),
    );
    const parsedEnd = Date.parse(endedAt);
    if (Number.isNaN(parsedEnd)) return [];
    const startedAt =
      typeof session.startedAt === "string" && !Number.isNaN(Date.parse(session.startedAt))
        ? session.startedAt
        : new Date(parsedEnd - durationSeconds * 1000).toISOString();
    const normalizedStartedAt =
      Date.parse(startedAt) <= parsedEnd
        ? startedAt
        : new Date(parsedEnd - durationSeconds * 1000).toISOString();
    return [
      {
        id: typeof session.id === "string" ? session.id : `${endedAt}-${durationSeconds}`,
        startedAt: normalizedStartedAt,
        endedAt,
        durationSeconds,
        taskId: typeof session.taskId === "string" ? session.taskId : null,
        taskTitle: typeof session.taskTitle === "string" ? session.taskTitle : null,
        notes: typeof session.notes === "string" ? session.notes : "",
        subjectId: typeof session.subjectId === "string" ? session.subjectId : null,
        subjectName: typeof session.subjectName === "string" ? session.subjectName : null,
        subjectColor:
          typeof session.subjectColor === "string" && /^#[\da-f]{6}$/i.test(session.subjectColor)
            ? session.subjectColor
            : null,
      },
    ];
  });
}

export function studySessionSliceForDate(session: StudySession, date: string) {
  const midnight = new Date(`${date}T12:00:00`);
  const dayStart = new Date(
    midnight.getFullYear(),
    midnight.getMonth(),
    midnight.getDate(),
  ).getTime();
  const dayEnd = new Date(
    midnight.getFullYear(),
    midnight.getMonth(),
    midnight.getDate() + 1,
  ).getTime();
  const sessionStart = Date.parse(session.startedAt);
  const sessionEnd = Date.parse(session.endedAt);
  const start = Math.max(dayStart, sessionStart);
  const end = Math.min(dayEnd, sessionEnd);
  if (!(end > start) || !(sessionEnd > sessionStart)) return null;
  return {
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(end).toISOString(),
    durationSeconds: Math.round(
      (session.durationSeconds * (end - start)) / (sessionEnd - sessionStart),
    ),
  };
}

/** A clock-positioned block must use the 24-hour timeline scale, with only a small hit target floor. */
export function studyBlockHeightPercent(
  startedAt: string,
  endedAt: string,
  topPercent: number,
  minPercent = 0.36,
) {
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  const rawPercent = (end - start) / 864_000;
  return Math.min(Math.max(0, 100 - topPercent), Math.max(minPercent, rawPercent));
}

export function loadStudySessions(): StudySession[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STUDY_STORAGE_KEY) ?? "{}");
    return normalizeStudySessions(saved.sessions);
  } catch {
    return [];
  }
}

export function publishStudySessions(sessions: StudySession[]) {
  if (typeof window === "undefined" || typeof CustomEvent === "undefined") return;
  window.dispatchEvent(new CustomEvent(STUDY_SESSIONS_EVENT, { detail: sessions }));
}

export function formatDuration(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const remainder = whole % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

export function formatClockTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}
