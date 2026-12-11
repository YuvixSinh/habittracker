import { invoke } from "@tauri-apps/api/core";
import {
  normalizeStudySessions,
  normalizeStudySubjects,
  type StudySession,
  type StudySubject,
} from "../domain/studySessions";

export type StudyBackupData = { sessions: StudySession[]; subjects: StudySubject[] };

export interface BackupSummary {
  exportedAt: string;
  habitsCount: number;
  habitEntriesCount: number;
  moodEntriesCount: number;
  journalEntriesCount: number;
  calendarEventsCount: number;
  studyData?: StudyBackupData;
}

export function normalizeStudyBackupData(value: unknown): StudyBackupData | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const studyData = value as Record<string, unknown>;
  if (!Array.isArray(studyData.sessions) || !Array.isArray(studyData.subjects)) return undefined;
  return {
    sessions: normalizeStudySessions(studyData.sessions),
    subjects: normalizeStudySubjects(studyData.subjects),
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
  const studyData = normalizeStudyBackupData(summary.studyData);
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
