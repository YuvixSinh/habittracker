import { invoke } from "@tauri-apps/api/core";
import {
  normalizeStudySessions,
  normalizeStudySubjects,
  type StudySession,
  type StudySubject,
} from "../domain/studySessions";

export type StudyBackupData = { sessions: StudySession[]; subjects: StudySubject[] };

const SUBJECT_COLOR_PATTERN = /^#[\da-f]{6}$/i;
const MAX_BACKUP_RECORDS_PER_COLLECTION = 250_000;
const MAX_BACKUP_RECORDS_TOTAL = 500_000;
const MAX_STUDY_SESSIONS = 100_000;
const MAX_STUDY_SUBJECTS = 10_000;
const MAX_STUDY_SEGMENTS = 250_000;
const MAX_STUDY_ID_LENGTH = 160;

function hasInvalidStudySessionMetadata(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return true;
  const session = value as Record<string, unknown>;
  const textLimits: Record<string, number> = {
    taskId: MAX_STUDY_ID_LENGTH,
    taskTitle: 160,
    subjectId: MAX_STUDY_ID_LENGTH,
    subjectName: 36,
  };

  return (
    (Object.hasOwn(session, "id") &&
      (typeof session.id !== "string" ||
        session.id.trim().length === 0 ||
        session.id.length > MAX_STUDY_ID_LENGTH)) ||
    (Object.hasOwn(session, "notes") &&
      session.notes !== null &&
      (typeof session.notes !== "string" || session.notes.length > 1000)) ||
    Object.entries(textLimits).some(
      ([field, maximum]) =>
        Object.hasOwn(session, field) &&
        session[field] !== null &&
        (typeof session[field] !== "string" || session[field].length > maximum),
    ) ||
    (Object.hasOwn(session, "subjectColor") &&
      session.subjectColor !== null &&
      (typeof session.subjectColor !== "string" ||
        !SUBJECT_COLOR_PATTERN.test(session.subjectColor)))
  );
}

function hasOnlyKeys(value: unknown, allowed: readonly string[]): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return true;
  return Object.keys(value).every((key) => allowed.includes(key));
}

function hasUnknownStudyFields(value: unknown): boolean {
  if (!hasOnlyKeys(value, ["sessions", "subjects"])) return true;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const studyData = value as Record<string, unknown>;
  if (Array.isArray(studyData.sessions)) {
    for (const session of studyData.sessions) {
      if (
        !hasOnlyKeys(session, [
          "id",
          "startedAt",
          "endedAt",
          "durationSeconds",
          "durationMinutes",
          "taskId",
          "taskTitle",
          "notes",
          "subjectId",
          "subjectName",
          "subjectColor",
          "activeSegments",
        ])
      ) {
        return true;
      }
      if (typeof session === "object" && session !== null && !Array.isArray(session)) {
        const activeSegments = (session as Record<string, unknown>).activeSegments;
        if (
          Array.isArray(activeSegments) &&
          activeSegments.some((segment) => !hasOnlyKeys(segment, ["startedAt", "endedAt"]))
        ) {
          return true;
        }
      }
    }
  }
  return Array.isArray(studyData.subjects)
    ? studyData.subjects.some((subject) => !hasOnlyKeys(subject, ["id", "name", "color"]))
    : false;
}

export interface BackupSummary {
  exportedAt: string;
  sourceSha256?: string;
  habitsCount: number;
  habitEntriesCount: number;
  moodEntriesCount: number;
  journalEntriesCount: number;
  todoItemsCount?: number;
  dailyCapturesCount?: number;
  calendarEventsCount: number;
  /** True only when this backup's calendar fingerprint matches the current connection. */
  calendarBindingMatches?: boolean;
  studyData?: StudyBackupData;
}

export function normalizeStudyBackupData(value: unknown): StudyBackupData {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(
      "Study data is malformed; the backup was stopped to protect your study history.",
    );
  }
  const studyData = value as Record<string, unknown>;
  if (!Array.isArray(studyData.sessions) || !Array.isArray(studyData.subjects)) {
    throw new Error(
      "Study data is incomplete; the backup was stopped to protect your study history.",
    );
  }
  if (
    studyData.sessions.length > MAX_STUDY_SESSIONS ||
    studyData.subjects.length > MAX_STUDY_SUBJECTS
  ) {
    throw new Error(
      "Study data exceeds Daymark's safe restore limits; the backup was stopped to protect your data.",
    );
  }
  let activeSegmentCount = 0;
  for (const rawSession of studyData.sessions) {
    if (typeof rawSession !== "object" || rawSession === null || Array.isArray(rawSession))
      continue;
    const activeSegments = (rawSession as Record<string, unknown>).activeSegments;
    if (Array.isArray(activeSegments)) {
      activeSegmentCount += activeSegments.length;
      if (activeSegmentCount > MAX_STUDY_SEGMENTS) {
        throw new Error(
          "Study data exceeds Daymark's safe restore limits; the backup was stopped to protect your data.",
        );
      }
    }
  }
  if (studyData.sessions.some(hasInvalidStudySessionMetadata)) {
    throw new Error(
      "Study data contains invalid session details; the backup was stopped to prevent losing notes or task and subject links.",
    );
  }
  if (
    studyData.subjects.some(
      (subject) =>
        typeof subject === "object" &&
        subject !== null &&
        !Array.isArray(subject) &&
        "name" in subject &&
        typeof subject.name === "string" &&
        subject.name.trim().length > 36,
    )
  ) {
    throw new Error(
      "Study data contains a subject name that is too long; the backup was stopped to avoid changing it.",
    );
  }
  const explicitSubjectIds = new Set<string>();
  for (const value of studyData.subjects) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) continue;
    const id = (value as Record<string, unknown>).id;
    if (typeof id !== "string" || !id.trim()) continue;
    if (id.length > MAX_STUDY_ID_LENGTH) {
      throw new Error(
        "Study data contains an ID that is too long; the backup was stopped to protect your data.",
      );
    }
    if (explicitSubjectIds.has(id)) {
      throw new Error(
        "Study data contains duplicate subject IDs; the backup was stopped to protect session links.",
      );
    }
    explicitSubjectIds.add(id);
  }
  const sessions = normalizeStudySessions(studyData.sessions);
  const subjects = normalizeStudySubjects(studyData.subjects);
  if (
    sessions.length !== studyData.sessions.length ||
    subjects.length !== studyData.subjects.length
  ) {
    throw new Error(
      "Study data contains invalid sessions or subjects; the backup was stopped to prevent missing history.",
    );
  }
  if (sessions.some((session) => session.id.length > MAX_STUDY_ID_LENGTH)) {
    throw new Error(
      "Study data contains an ID that is too long; the backup was stopped to protect your data.",
    );
  }
  if (sessions.length + subjects.length + activeSegmentCount > MAX_BACKUP_RECORDS_TOTAL) {
    throw new Error(
      "Study data exceeds Daymark's safe restore limits; the backup was stopped to protect your data.",
    );
  }
  return {
    sessions,
    subjects,
  };
}

export function parseBackupSummary(value: unknown): BackupSummary {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("The backup summary returned by Daymark is invalid.");
  }
  const summary = value as Record<string, unknown>;
  const counts = [
    summary.habitsCount,
    summary.habitEntriesCount,
    summary.moodEntriesCount,
    summary.journalEntriesCount,
    summary.todoItemsCount ?? 0,
    summary.dailyCapturesCount ?? 0,
    summary.calendarEventsCount ?? 0,
  ];
  const todoItemsCount = summary.todoItemsCount ?? 0;
  const dailyCapturesCount = summary.dailyCapturesCount ?? 0;
  const calendarEventsCount = summary.calendarEventsCount ?? 0;
  const calendarBindingMatches = summary.calendarBindingMatches;
  const sourceSha256 = summary.sourceSha256;
  if (
    typeof summary.exportedAt !== "string" ||
    !Number.isFinite(Date.parse(summary.exportedAt)) ||
    counts.some(
      (count) => typeof count !== "number" || !Number.isSafeInteger(count) || count < 0,
    ) ||
    typeof calendarEventsCount !== "number" ||
    !Number.isSafeInteger(calendarEventsCount) ||
    calendarEventsCount < 0 ||
    (calendarBindingMatches !== undefined && typeof calendarBindingMatches !== "boolean") ||
    (sourceSha256 !== undefined &&
      (typeof sourceSha256 !== "string" || !/^[\da-f]{64}$/i.test(sourceSha256)))
  ) {
    throw new Error("The backup summary returned by Daymark is invalid.");
  }
  if (Object.hasOwn(summary, "studyData") && hasUnknownStudyFields(summary.studyData)) {
    throw new Error(
      "Study data contains unsupported fields; the backup was stopped to avoid dropping data.",
    );
  }
  const studyData = Object.hasOwn(summary, "studyData")
    ? normalizeStudyBackupData(summary.studyData)
    : undefined;
  const studyRecordCount = studyData
    ? studyData.subjects.length +
      studyData.sessions.reduce(
        (total, session) => total + 1 + (session.activeSegments?.length ?? 0),
        0,
      )
    : 0;
  if (
    counts.some(
      (count) => typeof count === "number" && count > MAX_BACKUP_RECORDS_PER_COLLECTION,
    ) ||
    counts.reduce<number>((total, count) => total + Number(count), 0) + studyRecordCount >
      MAX_BACKUP_RECORDS_TOTAL
  ) {
    throw new Error("Backup exceeds Daymark's safe restore limits.");
  }
  const normalized: Record<string, unknown> = {
    ...summary,
    todoItemsCount,
    dailyCapturesCount,
    calendarEventsCount,
  };
  if (typeof calendarBindingMatches === "boolean") {
    normalized.calendarBindingMatches = calendarBindingMatches;
  }
  if (typeof sourceSha256 === "string") normalized.sourceSha256 = sourceSha256;
  if (studyData) normalized.studyData = studyData;
  else delete normalized.studyData;
  return normalized as unknown as BackupSummary;
}

function validatePath(path: string): string {
  if (!path.trim() || !path.toLowerCase().endsWith(".json")) {
    throw new Error("Choose a file with the .json extension.");
  }
  return path;
}

export const backupApi = {
  exportTo: async (destinationPath: string, studyData?: StudyBackupData) =>
    parseBackupSummary(
      await invoke<unknown>("export_backup", {
        destinationPath: validatePath(destinationPath),
        ...(studyData ? { studyData: normalizeStudyBackupData(studyData) } : {}),
      }),
    ),
  validate: async (path: string) => {
    const summary = parseBackupSummary(
      await invoke<unknown>("validate_backup", { path: validatePath(path) }),
    );
    if (!summary.sourceSha256) {
      throw new Error("Daymark could not bind this backup to the reviewed file. Select it again.");
    }
    return summary;
  },
  replaceWith: async (path: string, expectedSha256: string) => {
    if (!/^[\da-f]{64}$/i.test(expectedSha256)) {
      throw new Error("Select the backup file again so Daymark can verify it has not changed.");
    }
    return parseBackupSummary(
      await invoke<unknown>("import_backup_replace", {
        path: validatePath(path),
        expectedSha256,
      }),
    );
  },
};

export function errorMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === "object" && reason !== null && "message" in reason) {
    const { message: detail } = reason;
    if (typeof detail === "string") return detail;
  }
  return String(reason);
}
