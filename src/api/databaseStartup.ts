import { invoke } from "@tauri-apps/api/core";

export interface DatabaseStartupStatus {
  ready: boolean;
  problem: string | null;
  details: string | null;
}

function parseStatus(value: unknown): DatabaseStartupStatus {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Daymark returned an invalid database startup status.");
  }
  const status = value as Record<string, unknown>;
  if (
    typeof status.ready !== "boolean" ||
    (status.problem !== null && typeof status.problem !== "string") ||
    (status.details !== null && typeof status.details !== "string")
  ) {
    throw new Error("Daymark returned an invalid database startup status.");
  }
  return {
    ready: status.ready,
    problem: status.problem,
    details: status.details,
  };
}

export const databaseStartupApi = {
  status: async () => parseStatus(await invoke<unknown>("database_startup_status")),
  retry: async () => parseStatus(await invoke<unknown>("database_retry_startup")),
};
