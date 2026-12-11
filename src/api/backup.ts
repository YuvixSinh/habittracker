import { invoke } from "@tauri-apps/api/core";
import {
  normalizeStudySessions,
  normalizeStudySubjects,
  type StudySession,
  type StudySubject,
} from "../domain/studySessions";

export type StudyBackupData = { sessions: StudySession[]; subjects: StudySubject[] };

const SUBJECT_COLOR_PATTERN = /^#[\da-f]{6}$/i;

function hasInvalidStudySessionMetadata(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return true;
  const session = value as Record<string, unknown>;
  const nullableTextFields = ["taskId", "taskTitle", "subjectId", "subjectName"];

  return (
    (Object.hasOwn(session, "id") &&
      (typeof session.id !== "string" || session.id.trim().length === 0)) ||
    (Object.hasOwn(session, "notes") &&
      session.notes !== null &&
      typeof session.notes !== "string") ||
    nullableTextFields.some(
      (field) =>
        Object.hasOwn(session, field) &&
        session[field] !== null &&
        typeof session[field] !== "string",
    ) ||
    (Object.hasOwn(session, "subjectColor") &&
      session.subjectColor !== null &&
      (typeof session.subjectColor !== "string" ||
        !SUBJECT_COLOR_PATTERN.test(session.subjectColor)))
  );
}

export interface BackupSummary {
  exportedAt: string;
  habitsCount: number;
  habitEntriesCount: number;
  moodEntriesCount: number;
  journalEntriesCount: number;
  calendarEventsCount: number;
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
  if (studyData.sessions.some(hasInvalidStudySessionMetadata)) {
    throw new Error(
      "Study data contains invalid session details; the backup was stopped to prevent losing notes or task and subject links.",
    );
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
  ];
  const calendarEventsCount = summary.calendarEventsCount ?? 0;
  if (
    typeof summary.exportedAt !== "string" ||
    !Number.isFinite(Date.parse(summary.exportedAt)) ||
    counts.some(
      (count) => typeof count !== "number" || !Number.isSafeInteger(count) || count < 0,
    ) ||
    typeof calendarEventsCount !== "number" ||
    !Number.isSafeInteger(calendarEventsCount) ||
    calendarEventsCount < 0
  ) {
    throw new Error("The backup summary returned by Daymark is invalid.");
  }
  const studyData = Object.hasOwn(summary, "studyData")
    ? normalizeStudyBackupData(summary.studyData)
    : undefined;
  const normalized: Record<string, unknown> = { ...summary, calendarEventsCount };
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
  validate: async (path: string) =>
    parseBackupSummary(await invoke<unknown>("validate_backup", { path: validatePath(path) })),
  replaceWith: async (path: string) =>
    parseBackupSummary(
      await invoke<unknown>("import_backup_replace", { path: validatePath(path) }),
    ),
};

export function errorMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === "object" && reason !== null && "message" in reason) {
    const { message: detail } = reason;
    if (typeof detail === "string") return detail;
  }
  return String(reason);
}
