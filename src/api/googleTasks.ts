import { invoke } from "@tauri-apps/api/core";

export type GoogleTask = {
  id: string;
  title: string;
  notes: string | null;
  due?: string | null;
  completed: boolean;
  updated?: string | null;
  webViewLink?: string | null;
};

export type GoogleTaskList = {
  id: string;
  title: string;
  tasks: GoogleTask[];
};

export type GoogleTasksSnapshot = { taskLists: GoogleTaskList[] };

export const googleTasksApi = {
  snapshot: () => invoke<GoogleTasksSnapshot>("google_tasks_snapshot"),
  setCompleted: (taskListId: string, taskId: string, completed: boolean) =>
    invoke<void>("google_task_set_completed", { taskListId, taskId, completed }),
};
