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
  const textLimits: Record<string, number> = {
    taskId: 160,
    taskTitle: 160,
    subjectId: 160,
    subjectName: 36,
  };

  return (
    (Object.hasOwn(session, "id") &&
      (typeof session.id !== "string" || session.id.trim().length === 0)) ||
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
  const normalized: Record<string, unknown> = { ...summary, calendarEventsCount };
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
