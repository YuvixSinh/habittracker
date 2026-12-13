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

export type GoogleTaskInput = {
  title: string;
  notes: string;
  due: string | null;
};

export const googleTasksApi = {
  snapshot: () => invoke<GoogleTasksSnapshot>("google_tasks_snapshot"),
  createList: (title: string) => invoke<GoogleTaskList>("google_task_list_create", { title }),
  create: (taskListId: string, input: GoogleTaskInput) =>
    invoke<GoogleTask>("google_task_create", {
      taskListId,
      ...input,
      due: input.due || null,
      notes: input.notes || null,
    }),
  update: (taskListId: string, taskId: string, input: GoogleTaskInput) =>
    invoke<GoogleTask>("google_task_update", {
      taskListId,
      taskId,
      ...input,
      due: input.due || null,
      notes: input.notes || null,
    }),
  delete: (taskListId: string, taskId: string) =>
    invoke<void>("google_task_delete", { taskListId, taskId }),
  setCompleted: (taskListId: string, taskId: string, completed: boolean) =>
    invoke<void>("google_task_set_completed", { taskListId, taskId, completed }),
};
