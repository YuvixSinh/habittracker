import { parseIsoTimestamp } from "./dates";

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
  activeSegments?: StudySessionSegment[];
};

export type StudySessionSegment = { startedAt: string; endedAt: string };

export type StudySubject = { id: string; name: string; color: string };

export const STUDY_STORAGE_KEY = "daymark.focus.v1";
export const STUDY_RECOVERY_STORAGE_KEY = "daymark.focus.recovery.v1";
export const STUDY_SESSIONS_EVENT = "daymark:study-sessions";

type LegacySession = Partial<StudySession> & { endedAt: string; durationMinutes?: number };
const MAX_DATE_MILLISECONDS = 8.64e15;

/** Validates active intervals while retaining their original timezone/ISO text. */
export function normalizeStudySegments(
  value: unknown,
  sessionStart?: number,
  sessionEnd?: number,
): StudySessionSegment[] | null {
  if (!Array.isArray(value)) return null;
  let previousEnd = Number.NEGATIVE_INFINITY;
  const segments: StudySessionSegment[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") return null;
    const segment = raw as Partial<StudySessionSegment>;
    if (typeof segment.startedAt !== "string" || typeof segment.endedAt !== "string") return null;
    const start = parseIsoTimestamp(segment.startedAt);
    const end = parseIsoTimestamp(segment.endedAt);
    if (
      start === null ||
      end === null ||
      start >= end ||
      start < previousEnd ||
      (sessionStart !== undefined && start < sessionStart) ||
      (sessionEnd !== undefined && end > sessionEnd)
    )
      return null;
    previousEnd = end;
    segments.push({ startedAt: segment.startedAt, endedAt: segment.endedAt });
  }
  return segments;
}

export function normalizeStudySubjects(value: unknown): StudySubject[] {
  if (!Array.isArray(value)) return [];
  const usedIds = new Set<string>();
  return value.flatMap((raw, index): StudySubject[] => {
    if (!raw || typeof raw !== "object") return [];
    const subject = raw as Partial<StudySubject>;
    if (typeof subject.name !== "string" || typeof subject.color !== "string") return [];
    if (!/^#[\da-f]{6}$/i.test(subject.color) || !subject.name.trim()) return [];
    const baseId =
      typeof subject.id === "string" && subject.id.trim()
        ? subject.id
        : `recovered-subject-${index + 1}`;
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    return [{ id, name: subject.name.trim().slice(0, 36), color: subject.color }];
  });
}

export function normalizeStudySessions(value: unknown): StudySession[] {
  if (!Array.isArray(value)) return [];
  const usedIds = new Set<string>();
  return value.flatMap((raw): StudySession[] => {
    if (!raw || typeof raw !== "object" || typeof (raw as LegacySession).endedAt !== "string")
      return [];
    const session = raw as LegacySession;
    const endedAt = session.endedAt;
    const parsedEnd = parseIsoTimestamp(endedAt);
    if (parsedEnd === null) return [];

    let rawDuration: unknown = session.durationSeconds;
    let durationMultiplier = 1;
    if (rawDuration == null) {
      rawDuration = session.durationMinutes ?? 0;
      durationMultiplier = 60;
    }
    if (typeof rawDuration !== "number" || !Number.isFinite(rawDuration) || rawDuration < 0)
      return [];
    const durationSeconds = Math.floor(rawDuration * durationMultiplier);
    if (!Number.isSafeInteger(durationSeconds)) return [];

    const startedAt = session.startedAt;
    const parsedStart = parseIsoTimestamp(startedAt);
    const hasOrderedStart = parsedStart !== null && parsedStart <= parsedEnd;
    const candidateStart = hasOrderedStart ? parsedStart : parsedEnd - durationSeconds * 1000;
    const hasActiveSegments = Object.hasOwn(session, "activeSegments");
    if (
      !Number.isFinite(candidateStart) ||
      Math.abs(candidateStart) > MAX_DATE_MILLISECONDS ||
      durationSeconds >
        Math.floor((parsedEnd - candidateStart) / 1000) + (hasActiveSegments ? 1 : 0)
    )
      return [];
    const normalizedStartedAt = hasOrderedStart
      ? (startedAt as string)
      : new Date(candidateStart).toISOString();
    const activeSegments = hasActiveSegments
      ? normalizeStudySegments(session.activeSegments, candidateStart, parsedEnd)
      : undefined;
    if (hasActiveSegments && (!activeSegments || (durationSeconds > 0 && !activeSegments.length)))
      return [];
    if (activeSegments) {
      const activeSeconds = Math.floor(
        activeSegments.reduce(
          (total, segment) =>
            total + parseIsoTimestamp(segment.endedAt)! - parseIsoTimestamp(segment.startedAt)!,
          0,
        ) / 1000,
      );
      // Historical timers rounded at most one second differently at completion.
      if (Math.abs(durationSeconds - activeSeconds) > 1) return [];
    }
    const idBase =
      typeof session.id === "string" && session.id.trim()
        ? session.id
        : `${endedAt}-${durationSeconds}`;
    let id = idBase;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${idBase}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);
    const normalizeOptionalText = (value: unknown, maxLength: number) =>
      typeof value === "string" && value.trim() ? value.slice(0, maxLength) : null;
    return [
      {
        id,
        startedAt: normalizedStartedAt,
        endedAt,
        durationSeconds,
        taskId: normalizeOptionalText(session.taskId, 160),
        taskTitle: normalizeOptionalText(session.taskTitle, 160),
        notes: typeof session.notes === "string" ? session.notes.slice(0, 1000) : "",
        subjectId: normalizeOptionalText(session.subjectId, 160),
        subjectName: normalizeOptionalText(session.subjectName, 36),
        subjectColor:
          typeof session.subjectColor === "string" && /^#[\da-f]{6}$/i.test(session.subjectColor)
            ? session.subjectColor
            : null,
        ...(activeSegments ? { activeSegments } : {}),
      },
    ];
  });
}

export function studySessionSliceForDate(session: StudySession, date: string) {
  const { dayStart, dayEnd } = localDayBounds(date);
  const sessionStart = Date.parse(session.startedAt);
  const sessionEnd = Date.parse(session.endedAt);
  if (Array.isArray(session.activeSegments)) {
    const segments = normalizeStudySegments(session.activeSegments, sessionStart, sessionEnd);
    if (!segments || segments.length === 0) return null;
    const overlaps = segments.flatMap((segment) => {
      const start = Math.max(dayStart, Date.parse(segment.startedAt));
      const end = Math.min(dayEnd, Date.parse(segment.endedAt));
      return end > start ? [{ start, end }] : [];
    });
    if (!overlaps.length) return null;
    return {
      startedAt: new Date(overlaps[0].start).toISOString(),
      endedAt: new Date(overlaps[overlaps.length - 1].end).toISOString(),
      durationSeconds: Math.round(
        overlaps.reduce((total, overlap) => total + overlap.end - overlap.start, 0) / 1000,
      ),
    };
  }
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

/** Returns each active clock block for a date; legacy sessions keep their single proportional slice. */
export function studySessionBlocksForDate(session: StudySession, date: string) {
  if (!Array.isArray(session.activeSegments)) {
    const slice = studySessionSliceForDate(session, date);
    return slice ? [slice] : [];
  }
  const sessionStart = parseIsoTimestamp(session.startedAt);
  const sessionEnd = parseIsoTimestamp(session.endedAt);
  if (sessionStart === null || sessionEnd === null) return [];
  const segments = normalizeStudySegments(session.activeSegments, sessionStart, sessionEnd);
  if (!segments?.length) return [];
  const { dayStart, dayEnd } = localDayBounds(date);
  return segments.flatMap((segment) => {
    const start = Math.max(dayStart, parseIsoTimestamp(segment.startedAt)!);
    const end = Math.min(dayEnd, parseIsoTimestamp(segment.endedAt)!);
    if (end <= start) return [];
    return [
      {
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(end).toISOString(),
        durationSeconds: Math.round((end - start) / 1000),
      },
    ];
  });
}

function localDayBounds(date: string) {
  const midday = new Date(`${date}T12:00:00`);
  const dayStart = new Date(midday.getFullYear(), midday.getMonth(), midday.getDate()).getTime();
  const dayEnd = new Date(midday.getFullYear(), midday.getMonth(), midday.getDate() + 1).getTime();
  return { dayStart, dayEnd };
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
