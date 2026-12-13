import { invoke } from "@tauri-apps/api/core";
import type { CalendarEvent } from "../types/models";

export type CalendarEventInput = {
  title: string;
  details: string | null;
  location: string | null;
  startAt: string;
  endAt: string;
  todoId?: string | null;
};
export type CalendarSyncResult = {
  imported: number;
  sent: number;
  removed: number;
  calendarName: string;
  syncedAt: string;
};
export type CreateCalendarEventResult = {
  event: CalendarEvent;
  synced: boolean;
  syncError: string | null;
};
export type DeleteCalendarEventResult = {
  deleted: boolean;
  remoteEvent: boolean;
  synced: boolean;
  syncError: string | null;
};

export const calendarEventsApi = {
  list: (startDate: string, endDate: string) =>
    invoke<CalendarEvent[]>("calendar_events_list", { startDate, endDate }),
  listGooglePrimary: (startDate: string, endDate: string) =>
    invoke<CalendarEvent[]>("google_calendar_primary_events_list", { startDate, endDate }),
  listForLinkedTasks: (taskIds: string[]) =>
    invoke<CalendarEvent[]>("calendar_events_for_linked_tasks", { taskIds }),
  create: (input: CalendarEventInput) =>
    invoke<CreateCalendarEventResult>("calendar_event_create", { input }),
  update: (id: string, input: CalendarEventInput) =>
    invoke<CreateCalendarEventResult>("calendar_event_update", { id, input }),
  remove: (id: string) => invoke<DeleteCalendarEventResult>("calendar_event_delete", { id }),
  sync: () => invoke<CalendarSyncResult>("calendar_events_sync"),
};
