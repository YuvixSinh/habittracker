export type StudySession = {
  id: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  taskId: string | null;
  taskTitle: string | null;
  notes: string;
};

export const STUDY_STORAGE_KEY = "daymark.focus.v1";
export const STUDY_SESSIONS_EVENT = "daymark:study-sessions";

type LegacySession = Partial<StudySession> & { endedAt: string; durationMinutes?: number };

export function normalizeStudySessions(value: unknown): StudySession[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): StudySession[] => {
    if (!raw || typeof raw !== "object" || typeof (raw as LegacySession).endedAt !== "string") return [];
    const session = raw as LegacySession;
    const endedAt = session.endedAt;
    const durationSeconds = Math.max(0, Math.floor(session.durationSeconds ?? ((session.durationMinutes ?? 0) * 60)));
    const parsedEnd = Date.parse(endedAt);
    if (Number.isNaN(parsedEnd)) return [];
    const startedAt = typeof session.startedAt === "string" && !Number.isNaN(Date.parse(session.startedAt))
      ? session.startedAt
      : new Date(parsedEnd - durationSeconds * 1000).toISOString();
    return [{
      id: typeof session.id === "string" ? session.id : `${endedAt}-${durationSeconds}`,
      startedAt,
      endedAt,
      durationSeconds,
      taskId: typeof session.taskId === "string" ? session.taskId : null,
      taskTitle: typeof session.taskTitle === "string" ? session.taskTitle : null,
      notes: typeof session.notes === "string" ? session.notes : "",
    }];
  });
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
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
