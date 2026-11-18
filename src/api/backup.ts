import { invoke } from "@tauri-apps/api/core";

export interface BackupSummary {
  exportedAt: string;
  habitsCount: number;
  habitEntriesCount: number;
  moodEntriesCount: number;
  journalEntriesCount: number;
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
  if (
    typeof summary.exportedAt !== "string" ||
    !Number.isFinite(Date.parse(summary.exportedAt)) ||
    counts.some((count) => typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
  ) {
    throw new Error("The backup summary returned by Daymark is invalid.");
  }
  return summary as unknown as BackupSummary;
}

function validatePath(path: string): string {
  if (!path.trim() || !path.toLowerCase().endsWith(".json")) {
    throw new Error("Choose a file with the .json extension.");
  }
  return path;
}

export const backupApi = {
  exportTo: async (destinationPath: string) =>
    parseBackupSummary(
      await invoke<unknown>("export_backup", { destinationPath: validatePath(destinationPath) }),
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
