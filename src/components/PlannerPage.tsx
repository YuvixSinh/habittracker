import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  ArrowRight,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type CalendarEventInput,
  type CalendarSyncResult,
  calendarEventsApi,
} from "../api/calendarEvents";
import { todosApi } from "../api/todos";
import { formatLocalDate } from "../domain/dates";
import {
  formatClockTime,
  formatDuration,
  loadStudySessions,
  STUDY_SESSIONS_EVENT,
  type StudySession,
  studyBlockHeightPercent,
  studySessionBlocksForDate,
  studySessionSliceForDate,
} from "../domain/studySessions";
import type { CalendarEvent, TodoItem } from "../types/models";
import "../styles/plannerEvents.css";
import { FocusPage } from "./FocusPage";
import { GoogleTasksPanel } from "./GoogleTasksPanel";
import { TodoScheduleFields } from "./TodoScheduleFields";
import { WeeklyStudyGoal } from "./WeeklyStudyGoal";

const monthLabel = (date: Date) =>
  date.toLocaleDateString(undefined, { month: "long", year: "numeric" });
type GoogleCalendarAuthAction = "connect" | "reconnect";

function googleCalendarAuthActionForError(message: string): GoogleCalendarAuthAction | null {
  const normalized = message.toLocaleLowerCase();
  if (
    /expired|revoked|reconnect|insufficient permission|insufficient authentication scopes|notfound|not found/.test(
      normalized,
    )
  )
    return "reconnect";
  if (normalized.includes("connect google calendar before syncing")) return "connect";
  return null;
}

type CalendarView = "day" | "week" | "month";
type CalendarEventsLoadResult = "loaded" | "failed" | "superseded";
type EventActionFocusRequest = { kind: "add" } | { kind: "edit" | "delete"; eventId: string };
type GoogleCalendarConnectStatus = {
  connected: boolean;
  expiresAt: number | null;
  needsReconnect: boolean;
};
const STUDY_HOURS = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, "0"));
const WEEKDAY_LABELS = [
  { id: "sunday", label: "S" },
  { id: "monday", label: "M" },
  { id: "tuesday", label: "T" },
  { id: "wednesday", label: "W" },
  { id: "thursday", label: "T" },
  { id: "friday", label: "F" },
  { id: "saturday", label: "S" },
];

function hourMinute(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}
function nextLocalDate(date: string) {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + 1);
  return formatLocalDate(value);
}
function eventTimeLabel(event: CalendarEvent) {
  return event.allDay
    ? "All day"
    : `${new Date(event.startAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}–${new Date(event.endAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}
function eventIsOnDate(event: CalendarEvent, date: string) {
  if (event.allDay) return event.startDate <= date && event.endDate > date;
  const dayStart = new Date(`${date}T00:00:00`).getTime();
  const dayEnd = new Date(`${nextLocalDate(date)}T00:00:00`).getTime();
  return Date.parse(event.startAt) < dayEnd && Date.parse(event.endAt) > dayStart;
}
function eventIntersectsRange(event: CalendarEvent, range: readonly [string, string]) {
  if (event.allDay) return event.startDate < range[1] && event.endDate > range[0];
  const rangeStart = new Date(`${range[0]}T00:00:00`).getTime();
  const rangeEnd = new Date(`${range[1]}T00:00:00`).getTime();
  return Date.parse(event.startAt) < rangeEnd && Date.parse(event.endAt) > rangeStart;
}
function datetimeLocalValue(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return `${formatLocalDate(date)}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function taskScheduleLabel(task: TodoItem) {
  return task.startTime && task.endTime ? `${task.startTime}–${task.endTime}` : null;
}

function DayTimeline({
  date,
  sessions,
  onSelect,
  compact = false,
}: {
  date: string;
  sessions: StudySession[];
  onSelect: (session: StudySession) => void;
  compact?: boolean;
}) {
  return (
    <div
      className={`study-timeline-box ${compact ? "compact" : ""}`}
      role="region"
      aria-label={`24-hour study timeline for ${date}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: The scrollable timeline must accept keyboard focus for arrow and page scrolling.
      tabIndex={0}
    >
      <div className={`study-timeline ${compact ? "compact" : ""}`}>
        {STUDY_HOURS.map((hour) => (
          <div className="study-hour" key={hour}>
            <span>{hour}:00</span>
            <i />
          </div>
        ))}
        {sessions.map((session) => {
          const blocks = studySessionBlocksForDate(session, date);
          const color = session.subjectColor ?? "#a69b82";
          return blocks.map((block) => {
            const top = Math.min(99, (hourMinute(new Date(block.startedAt)) / 1440) * 100);
            const blockSeconds = (Date.parse(block.endedAt) - Date.parse(block.startedAt)) / 1000;
            const height = studyBlockHeightPercent(block.startedAt, block.endedAt, top);
            const shortBlock = blockSeconds < 30 * 60;
            return (
              <button
                key={`${session.id}-${block.startedAt}`}
                className={`study-block${shortBlock ? " is-short" : ""}`}
                style={{
                  top: `${top}%`,
                  height: `${height}%`,
                  borderColor: color,
                  borderLeftColor: color,
                  backgroundColor: `color-mix(in srgb, ${color} 18%, var(--surface-raised))`,
                }}
                onClick={() => onSelect(session)}
                aria-label={`${session.subjectName ?? session.taskTitle ?? "General study"}, ${formatClockTime(block.startedAt)} to ${formatClockTime(block.endedAt)}, ${formatDuration(block.durationSeconds)}`}
                title={`${session.subjectName ?? session.taskTitle ?? "General study"} · ${formatClockTime(block.startedAt)}–${formatClockTime(block.endedAt)} · ${formatDuration(block.durationSeconds)}`}
              >
                {!shortBlock && (
                  <>
                    <strong>
                      {formatClockTime(block.startedAt)}–{formatClockTime(block.endedAt)}
                    </strong>
                    <span>{session.subjectName ?? session.taskTitle ?? "General study"}</span>
                    {!compact && <small>{formatDuration(block.durationSeconds)}</small>}
                  </>
                )}
              </button>
            );
          });
        })}
      </div>
    </div>
  );
}

function StudySessionBlockList({
  date,
  sessions,
  onSelect,
}: {
  date: string;
  sessions: StudySession[];
  onSelect: (session: StudySession) => void;
}) {
  const blocks = sessions.flatMap((session) =>
    studySessionBlocksForDate(session, date).map((block) => ({ session, block })),
  );
  if (blocks.length === 0) return null;
  return (
    <div className="study-session-list" role="group" aria-label={`Study blocks on ${date}`}>
      {blocks.map(({ session, block }) => {
        const title = session.subjectName ?? session.taskTitle ?? "General study";
        const timeRange = `${formatClockTime(block.startedAt)}–${formatClockTime(block.endedAt)}`;
        return (
          <button
            key={`${session.id}-${block.startedAt}`}
            type="button"
            className="study-session-list-item"
            aria-label={`${title}, ${timeRange}, ${formatDuration(block.durationSeconds)}. Open session notes`}
            onClick={() => onSelect(session)}
          >
            <span
              className="study-session-dot"
              style={{ backgroundColor: session.subjectColor ?? undefined }}
              aria-hidden="true"
            />
            <span>
              <strong>{title}</strong>
              <small>{timeRange}</small>
            </span>
            <b>{formatDuration(block.durationSeconds)}</b>
          </button>
        );
      })}
    </div>
  );
}

function SessionDetails({ session, onClose }: { session: StudySession; onClose: () => void }) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getAttribute("aria-hidden") !== "true");
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocusRef.current?.isConnected) previousFocusRef.current.focus();
    };
  }, [onClose]);
  return (
    <div className="study-session-backdrop">
      <button
        className="study-session-dismiss"
        type="button"
        tabIndex={-1}
        aria-label="Close study session details"
        onClick={onClose}
      />
      <section
        ref={dialogRef}
        className="panel study-session-details"
        role="dialog"
        aria-modal="true"
        aria-labelledby="study-session-title"
        tabIndex={-1}
      >
        <button
          ref={closeButtonRef}
          type="button"
          className="study-session-close"
          onClick={onClose}
          aria-label="Close session details"
        >
          ×
        </button>
        <p className="eyebrow">STUDY SESSION</p>
        <h2 id="study-session-title">
          {session.subjectName ?? session.taskTitle ?? "General study"}
        </h2>
        <p className="study-session-range">
          {new Date(session.startedAt).toLocaleDateString(undefined, {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}
        </p>
        {session.subjectName && (
          <p className="study-session-subject">
            <span
              className="study-subject-dot"
              style={{ backgroundColor: session.subjectColor ?? "#a69b82" }}
            />
            {session.subjectName}
          </p>
        )}
        <div className="study-session-facts">
          <div>
            <small>Started</small>
            <strong>{formatClockTime(session.startedAt)}</strong>
          </div>
          <div>
            <small>Finished</small>
            <strong>{formatClockTime(session.endedAt)}</strong>
          </div>
          <div>
            <small>Focused</small>
            <strong>{formatDuration(session.durationSeconds)}</strong>
          </div>
        </div>
        {session.taskTitle && <p className="study-session-task">Task · {session.taskTitle}</p>}
        <div className="study-session-notes">
          <small>Session notes</small>
          <p>{session.notes || "No notes were added for this session."}</p>
        </div>
        <button type="button" className="primary-button" onClick={onClose}>
          Done
        </button>
      </section>
    </div>
  );
}

export function PlannerPage() {
  const googleCalendarClientId = import.meta.env.VITE_GOOGLE_CALENDAR_CLIENT_ID?.trim() ?? "";
  const desktopAvailable = isTauri();
  const [month, setMonth] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => formatLocalDate(new Date()));
  const [tasksByDate, setTasksByDate] = useState<Record<string, TodoItem[]>>({});
  const [googleAccountConnected, setGoogleAccountConnected] = useState(false);
  const [googleConnectionReady, setGoogleConnectionReady] = useState(!desktopAvailable);
  const [googleTasks, setGoogleTasks] = useState<TodoItem[]>([]);
  const [googleTasksLoading, setGoogleTasksLoading] = useState(true);
  const [googleTasksFailed, setGoogleTasksFailed] = useState(false);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [taskLoadFailed, setTaskLoadFailed] = useState(false);
  const taskLoadRevision = useRef(0);
  const [draft, setDraft] = useState("");
  const [taskStartTime, setTaskStartTime] = useState("");
  const [taskEndTime, setTaskEndTime] = useState("");
  const [taskScheduleOpen, setTaskScheduleOpen] = useState(false);
  const [error, setError] = useState("");
  const [expandedTask, setExpandedTask] = useState<string | null>(null);
  const [detailsDraft, setDetailsDraft] = useState("");
  const [detailsStartTime, setDetailsStartTime] = useState("");
  const [detailsEndTime, setDetailsEndTime] = useState("");
  const [sessions, setSessions] = useState<StudySession[]>(loadStudySessions);
  const [view, setView] = useState<CalendarView>("week");
  const [selectedSession, setSelectedSession] = useState<StudySession | null>(null);
  const closeSessionDetails = useCallback(() => setSelectedSession(null), []);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [calendarEventsLoading, setCalendarEventsLoading] = useState(true);
  const [calendarEventsError, setCalendarEventsError] = useState("");
  const eventLoadRevision = useRef(0);
  const initialCalendarSyncDone = useRef(false);
  const [eventFormOpen, setEventFormOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventMutationBusy, setEventMutationBusy] = useState(false);
  const [deleteEventId, setDeleteEventId] = useState<string | null>(null);
  const [eventTitle, setEventTitle] = useState("");
  const [eventDetails, setEventDetails] = useState("");
  const [eventLocation, setEventLocation] = useState("");
  const [eventStart, setEventStart] = useState(() => `${formatLocalDate(new Date())}T09:00`);
  const [eventEnd, setEventEnd] = useState(() => `${formatLocalDate(new Date())}T10:00`);
  const eventTitleRef = useRef<HTMLInputElement>(null);
  const addEventButtonRef = useRef<HTMLButtonElement>(null);
  const editEventButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const deleteEventButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const [eventActionFocusRequest, setEventActionFocusRequest] =
    useState<EventActionFocusRequest | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [reconnectBusy, setReconnectBusy] = useState(false);
  const syncCalendarButtonRef = useRef<HTMLButtonElement>(null);
  const restoreSyncFocusRef = useRef(false);
  const [googleCalendarAuthAction, setGoogleCalendarAuthAction] =
    useState<GoogleCalendarAuthAction | null>(null);
  const [eventMessage, setEventMessage] = useState("");
  const [eventActionError, setEventActionError] = useState("");
  const [taskCalendarSyncMessage, setTaskCalendarSyncMessage] = useState("");
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const days = useMemo(
    () =>
      Array.from({ length: new Date(year, monthIndex + 1, 0).getDate() }, (_, i) =>
        formatLocalDate(new Date(year, monthIndex, i + 1)),
      ),
    [year, monthIndex],
  );
  const visibleDaysRef = useRef(days);
  visibleDaysRef.current = days;
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  function selectDate(date: string) {
    setSelectedDate(date);
    const next = new Date(`${date}T12:00:00`);
    if (next.getFullYear() !== year || next.getMonth() !== monthIndex)
      setMonth(new Date(next.getFullYear(), next.getMonth(), 1));
  }
  const weekDates = useMemo(() => {
    const selected = new Date(`${selectedDate}T12:00:00`);
    const start = new Date(
      selected.getFullYear(),
      selected.getMonth(),
      selected.getDate() - selected.getDay(),
    );
    return Array.from({ length: 7 }, (_, index) =>
      formatLocalDate(new Date(start.getFullYear(), start.getMonth(), start.getDate() + index)),
    );
  }, [selectedDate]);
  const periodLabel = useMemo(() => {
    if (view === "month") return monthLabel(month);
    if (view === "day")
      return new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });

    const start = new Date(`${weekDates[0]}T12:00:00`);
    const end = new Date(`${weekDates[6]}T12:00:00`);
    if (start.getFullYear() !== end.getFullYear()) {
      return `${start.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
    }
    if (start.getMonth() !== end.getMonth()) {
      return `${start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
    }
    return `${start.toLocaleDateString(undefined, { month: "long" })} ${start.getDate()}–${end.getDate()}, ${end.getFullYear()}`;
  }, [view, month, selectedDate, weekDates]);
  const range = useMemo(() => {
    if (view === "day") return [selectedDate, nextLocalDate(selectedDate)] as const;
    if (view === "week") return [weekDates[0], nextLocalDate(weekDates[6])] as const;
    return [
      formatLocalDate(new Date(year, monthIndex, 1)),
      formatLocalDate(new Date(year, monthIndex + 1, 1)),
    ] as const;
  }, [view, selectedDate, weekDates, year, monthIndex]);
  const rangeRef = useRef(range);
  rangeRef.current = range;

  function shiftMonth(amount: number) {
    const next = new Date(year, monthIndex + amount, 1);
    const day = Math.min(
      Number(selectedDate.slice(-2)),
      new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate(),
    );
    setMonth(next);
    setSelectedDate(formatLocalDate(new Date(next.getFullYear(), next.getMonth(), day)));
  }

  function shiftCalendarPeriod(amount: number) {
    if (view === "month") {
      shiftMonth(amount);
      return;
    }
    const next = new Date(`${selectedDate}T12:00:00`);
    next.setDate(next.getDate() + amount * (view === "week" ? 7 : 1));
    selectDate(formatLocalDate(next));
  }

  const loadMonth = useCallback(async () => {
    const revision = ++taskLoadRevision.current;
    setTasksLoading(true);
    try {
      const entries = await Promise.all(
        days.map(async (date) => [date, await todosApi.list(date)] as const),
      );
      if (revision !== taskLoadRevision.current) return;
      setTasksByDate(Object.fromEntries(entries));
      setTaskLoadFailed(false);
      setError("");
    } catch (cause) {
      if (revision === taskLoadRevision.current) {
        setTaskLoadFailed(true);
        setError(cause instanceof Error ? cause.message : "Could not load tasks.");
      }
    } finally {
      if (revision === taskLoadRevision.current) setTasksLoading(false);
    }
  }, [days]);
  async function refreshTaskDates(dates: string[]) {
    const revision = ++taskLoadRevision.current;
    setTasksLoading(true);
    try {
      const entries = await Promise.all(
        [...new Set([...visibleDaysRef.current, ...dates])].map(
          async (date) => [date, await todosApi.list(date)] as const,
        ),
      );
      if (revision === taskLoadRevision.current) {
        setTasksByDate((current) => ({ ...current, ...Object.fromEntries(entries) }));
        setTaskLoadFailed(false);
      }
    } catch (cause) {
      if (revision === taskLoadRevision.current) setTaskLoadFailed(true);
      throw cause;
    } finally {
      if (revision === taskLoadRevision.current) setTasksLoading(false);
    }
  }
  useEffect(() => {
    void loadMonth();
  }, [loadMonth]);
  useEffect(() => {
    if (!desktopAvailable) {
      setGoogleAccountConnected(false);
      setGoogleConnectionReady(true);
      return;
    }
    let active = true;
    const refreshConnection = async () => {
      try {
        const status = await invoke<GoogleCalendarConnectStatus>("google_calendar_auth_status");
        if (active) {
          setGoogleAccountConnected(status.connected && !status.needsReconnect);
          setGoogleCalendarAuthAction(
            status.connected && status.needsReconnect ? "reconnect" : null,
          );
        }
      } catch {
        if (active) setGoogleAccountConnected(false);
      } finally {
        if (active) setGoogleConnectionReady(true);
      }
    };
    void refreshConnection();
    window.addEventListener("focus", refreshConnection);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshConnection);
    };
  }, [desktopAvailable]);
  const loadCalendarEvents = useCallback(
    async (
      requestedRange: readonly [string, string] = rangeRef.current,
    ): Promise<CalendarEventsLoadResult> => {
      const revision = ++eventLoadRevision.current;
      setCalendarEventsLoading(true);
      try {
        const localEvents = await calendarEventsApi.list(requestedRange[0], requestedRange[1]);
        const googleEvents = googleAccountConnected
          ? await calendarEventsApi.listGooglePrimary(requestedRange[0], requestedRange[1])
          : [];
        const uniqueEvents = new Map<string, CalendarEvent>();
        for (const event of [...localEvents, ...googleEvents]) {
          uniqueEvents.set(event.googleEventId ?? event.id, event);
        }
        const events = [...uniqueEvents.values()].sort((left, right) =>
          left.startAt.localeCompare(right.startAt),
        );
        if (
          revision !== eventLoadRevision.current ||
          requestedRange[0] !== rangeRef.current[0] ||
          requestedRange[1] !== rangeRef.current[1]
        ) {
          return "superseded";
        }
        setCalendarEvents(events);
        setCalendarEventsError("");
        return "loaded";
      } catch (cause) {
        if (
          revision !== eventLoadRevision.current ||
          requestedRange[0] !== rangeRef.current[0] ||
          requestedRange[1] !== rangeRef.current[1]
        ) {
          return "superseded";
        }
        const reason =
          typeof cause === "string"
            ? cause
            : cause instanceof Error
              ? cause.message
              : "Try changing the date or syncing again.";
        setGoogleCalendarAuthAction(googleCalendarAuthActionForError(reason));
        setCalendarEventsError(`Could not load calendar events: ${reason}`);
        return "failed";
      } finally {
        if (revision === eventLoadRevision.current) setCalendarEventsLoading(false);
      }
    },
    [googleAccountConnected],
  );
  const refreshCalendarEvents = useCallback(() => {
    void loadCalendarEvents();
  }, [loadCalendarEvents]);
  useEffect(() => {
    void loadCalendarEvents(range);
  }, [range, loadCalendarEvents]);
  useEffect(() => {
    if (!googleConnectionReady || !googleAccountConnected || initialCalendarSyncDone.current)
      return;
    initialCalendarSyncDone.current = true;
    let active = true;
    setSyncBusy(true);
    void (async () => {
      try {
        await calendarEventsApi.sync();
        if (active) await loadCalendarEvents(rangeRef.current);
      } catch (cause) {
        if (active) {
          const syncError =
            typeof cause === "string"
              ? cause
              : cause instanceof Error
                ? cause.message
                : "Could not sync Google Calendar.";
          setGoogleCalendarAuthAction(googleCalendarAuthActionForError(syncError));
          setEventActionError(syncError);
        }
      } finally {
        if (active) setSyncBusy(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [googleAccountConnected, googleConnectionReady, loadCalendarEvents]);
  useEffect(() => {
    if (!reconnectBusy && restoreSyncFocusRef.current) {
      restoreSyncFocusRef.current = false;
      syncCalendarButtonRef.current?.focus();
    }
  }, [reconnectBusy]);
  useEffect(() => {
    if (!eventActionFocusRequest || eventMutationBusy) return;

    const target =
      eventActionFocusRequest.kind === "add"
        ? addEventButtonRef.current
        : (eventActionFocusRequest.kind === "edit"
            ? editEventButtonRefs.current
            : deleteEventButtonRefs.current
          ).get(eventActionFocusRequest.eventId);
    if (target && !target.disabled) {
      setEventActionFocusRequest(null);
      target.focus();
      return;
    }

    const fallback = addEventButtonRef.current;
    if (fallback && !fallback.disabled) {
      setEventActionFocusRequest(null);
      fallback.focus();
    }
  }, [eventActionFocusRequest, eventMutationBusy]);
  useEffect(() => {
    const refresh = (event?: Event) =>
      setSessions(
        event instanceof CustomEvent ? (event.detail as StudySession[]) : loadStudySessions(),
      );
    window.addEventListener(STUDY_SESSIONS_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(STUDY_SESSIONS_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  async function syncScheduledTaskCalendar() {
    if (!googleAccountConnected) return;
    setTaskCalendarSyncMessage("");
    try {
      await calendarEventsApi.sync();
      const refreshed = await loadCalendarEvents();
      if (refreshed === "failed") {
        setTaskCalendarSyncMessage(
          "Task saved in Daymark; its calendar block may still be pending. Use Sync Google Calendar to retry.",
        );
        return;
      }
      setTaskCalendarSyncMessage("Scheduled task synced to Google Calendar.");
    } catch (cause) {
      const syncError =
        typeof cause === "string"
          ? cause
          : cause instanceof Error
            ? cause.message
            : "Could not sync the scheduled task.";
      setGoogleCalendarAuthAction(googleCalendarAuthActionForError(syncError));
      setTaskCalendarSyncMessage(
        "Task saved in Daymark; its calendar block is pending. Connect or sync Google Calendar to retry.",
      );
    }
  }

  async function addTask(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.trim()) return;
    if (Boolean(taskStartTime) !== Boolean(taskEndTime)) {
      setError("Add both a start time and an end time, or leave both empty.");
      return;
    }
    try {
      const schedule =
        taskStartTime && taskEndTime
          ? { startTime: taskStartTime, endTime: taskEndTime }
          : undefined;
      await todosApi.create(selectedDate, draft, undefined, schedule);
      setDraft("");
      setTaskStartTime("");
      setTaskEndTime("");
      setTaskScheduleOpen(false);
      await loadMonth();
      if (schedule) await syncScheduledTaskCalendar();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add task.");
    }
  }
  async function completeTask(task: TodoItem) {
    try {
      await todosApi.update(task.id, { completed: !task.completed });
      await loadMonth();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update task.");
    }
  }
  async function deleteTask(task: TodoItem) {
    try {
      await todosApi.remove(task.id);
      await loadMonth();
      if (taskScheduleLabel(task)) await syncScheduledTaskCalendar();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete task.");
    }
  }
  async function moveTaskToTomorrow(task: TodoItem) {
    const sourceDate = selectedDate;
    const tomorrow = new Date(`${sourceDate}T12:00:00`);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowDate = formatLocalDate(tomorrow);
    try {
      await todosApi.update(task.id, { date: tomorrowDate });
      await refreshTaskDates([sourceDate, tomorrowDate]);
      if (taskScheduleLabel(task)) await syncScheduledTaskCalendar();
      if (selectedDateRef.current === sourceDate) {
        setExpandedTask(null);
        setError("");
        selectDate(tomorrowDate);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not move task to tomorrow.");
    }
  }
  async function saveDetails(task: TodoItem) {
    try {
      await todosApi.update(task.id, {
        details: detailsDraft,
        startTime: detailsStartTime || null,
        endTime: detailsEndTime || null,
      });
      await loadMonth();
      setExpandedTask(null);
      if ((task.startTime ?? "") !== detailsStartTime || (task.endTime ?? "") !== detailsEndTime) {
        await syncScheduledTaskCalendar();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save task details.");
    }
  }
  function clearEventForm() {
    setEditingEventId(null);
    setEventTitle("");
    setEventDetails("");
    setEventLocation("");
    setEventFormOpen(false);
    setEventActionError("");
  }
  function editCalendarEvent(calendarEvent: CalendarEvent) {
    if (calendarEvent.source !== "daymark" || eventMutationBusy || syncBusy) return;
    setEditingEventId(calendarEvent.id);
    setEventTitle(calendarEvent.title);
    setEventDetails(calendarEvent.details ?? "");
    setEventLocation(calendarEvent.location ?? "");
    setEventStart(datetimeLocalValue(calendarEvent.startAt));
    setEventEnd(datetimeLocalValue(calendarEvent.endAt));
    setEventMessage("");
    setEventActionError("");
    setEventFormOpen(true);
    setDeleteEventId(null);
    requestAnimationFrame(() => eventTitleRef.current?.focus());
  }
  async function saveCalendarEvent(event: React.FormEvent) {
    event.preventDefault();
    if (!eventTitle.trim() || eventMutationBusy || syncBusy) return;
    const startAt = new Date(eventStart);
    const endAt = new Date(eventEnd);
    if (
      !Number.isFinite(startAt.getTime()) ||
      !Number.isFinite(endAt.getTime()) ||
      endAt <= startAt
    ) {
      setEventActionError("The event end time must be after its start time.");
      return;
    }
    setEventActionError("");
    setEventMessage("");
    setGoogleCalendarAuthAction(null);
    setEventMutationBusy(true);
    const editedEventId = editingEventId;
    const input: CalendarEventInput = {
      title: eventTitle.trim(),
      details: eventDetails.trim() || null,
      location: eventLocation.trim() || null,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
    };
    try {
      const result = editedEventId
        ? await calendarEventsApi.update(editedEventId, input)
        : await calendarEventsApi.create(input);
      setEventActionFocusRequest(
        editedEventId ? { kind: "edit", eventId: result.event.id } : { kind: "add" },
      );
      setCalendarEvents((current) => {
        const withoutChanged = current.filter((item) => item.id !== result.event.id);
        return eventIntersectsRange(result.event, rangeRef.current)
          ? [result.event, ...withoutChanged]
          : withoutChanged;
      });
      clearEventForm();
      setGoogleCalendarAuthAction(
        result.syncError ? googleCalendarAuthActionForError(result.syncError) : null,
      );
      const refreshed = await loadCalendarEvents();
      if (refreshed === "failed") {
        setEventMessage(
          result.syncError ??
            `${editedEventId ? "Event updated" : "Event saved"} in Daymark, but the calendar list could not refresh; Google sync status may be out of date.`,
        );
        return;
      }
      if (refreshed === "superseded") return;
      setEventMessage(
        result.syncError ??
          (editedEventId
            ? result.synced
              ? "Event updated in Daymark and Google Calendar."
              : googleAccountConnected
                ? "Event updated in Daymark; Google sync is pending."
                : "Event updated in your local calendar."
            : result.synced
              ? "Event added to Daymark and Google Calendar."
              : googleAccountConnected
                ? "Event saved in Daymark; Google sync is pending."
                : "Event saved in your local calendar."),
      );
    } catch (cause) {
      setEventActionError(
        cause instanceof Error
          ? cause.message
          : `Could not ${editedEventId ? "update" : "create"} calendar event.`,
      );
    } finally {
      setEventMutationBusy(false);
    }
  }
  async function deleteCalendarEvent(calendarEvent: CalendarEvent) {
    if (calendarEvent.source !== "daymark" || eventMutationBusy || syncBusy) return;
    setEventMutationBusy(true);
    setEventActionError("");
    setEventMessage("");
    setGoogleCalendarAuthAction(null);
    try {
      const result = await calendarEventsApi.remove(calendarEvent.id);
      setEventActionFocusRequest(
        result.deleted ? { kind: "add" } : { kind: "delete", eventId: calendarEvent.id },
      );
      setDeleteEventId(null);
      if (result.deleted) {
        if (editingEventId === calendarEvent.id) clearEventForm();
        setCalendarEvents((current) => current.filter((item) => item.id !== calendarEvent.id));
      }
      setGoogleCalendarAuthAction(
        result.syncError ? googleCalendarAuthActionForError(result.syncError) : null,
      );
      const refreshed = await loadCalendarEvents();
      if (refreshed === "failed") {
        setEventMessage(
          result.syncError ??
            "Event deleted in Daymark, but the calendar list could not refresh; Google sync status may be out of date.",
        );
        return;
      }
      if (refreshed === "superseded") return;
      if (!result.deleted) {
        setEventActionError(
          result.syncError ??
            "A newer Google Calendar change kept this event in Planner. Review it before trying again.",
        );
        return;
      }
      setEventMessage(
        result.syncError ??
          (result.remoteEvent && result.synced
            ? "Event deleted from Daymark and Google Calendar."
            : result.remoteEvent
              ? "Event deleted in Daymark; Google removal is pending."
              : "Event deleted from Daymark."),
      );
    } catch (cause) {
      setEventActionError(
        cause instanceof Error ? cause.message : "Could not delete calendar event.",
      );
    } finally {
      setEventMutationBusy(false);
    }
  }
  async function syncGoogleEvents() {
    if (syncBusy || eventMutationBusy || eventFormOpen) return;
    setSyncBusy(true);
    setEventMessage("");
    setEventActionError("");
    setGoogleCalendarAuthAction(null);
    try {
      const result: CalendarSyncResult = await calendarEventsApi.sync();
      const refreshed = await loadCalendarEvents();
      if (refreshed === "failed") {
        setEventMessage(
          "Google Calendar sync may have completed, but the Planner could not refresh the event list. Try syncing again.",
        );
        return;
      }
      if (refreshed === "superseded") return;
      setEventMessage(
        `Synced ${result.imported} Google event${result.imported === 1 ? "" : "s"}${result.sent ? ` and sent ${result.sent} from Daymark` : ""}${result.removed ? ` · removed ${result.removed}` : ""}.`,
      );
    } catch (cause) {
      const syncError =
        typeof cause === "string"
          ? cause
          : cause instanceof Error
            ? cause.message
            : "Could not sync Google Calendar.";
      setGoogleCalendarAuthAction(googleCalendarAuthActionForError(syncError));
      try {
        await loadCalendarEvents();
      } catch {
        // Keep the sync failure visible if the best-effort refresh also fails.
      }
      setEventActionError(syncError);
    } finally {
      setSyncBusy(false);
    }
  }

  async function reconnectGoogleCalendar() {
    if (
      !googleCalendarClientId ||
      !desktopAvailable ||
      reconnectBusy ||
      syncBusy ||
      eventMutationBusy ||
      eventFormOpen
    )
      return;
    setReconnectBusy(true);
    setEventActionError("");
    setEventMessage("");
    try {
      const status = await invoke<GoogleCalendarConnectStatus>("google_calendar_connect", {
        clientId: googleCalendarClientId,
      });
      if (status.needsReconnect) {
        setGoogleCalendarAuthAction("reconnect");
        setEventMessage("Google Calendar still needs reconnection. Try reconnecting again.");
      } else if (!status.connected) {
        setGoogleCalendarAuthAction("connect");
        setEventMessage("Google Calendar was not connected. Try connecting again.");
      } else {
        restoreSyncFocusRef.current = true;
        setGoogleCalendarAuthAction(null);
        initialCalendarSyncDone.current = false;
        setGoogleAccountConnected(true);
        setGoogleConnectionReady(true);
        setEventMessage("Google Calendar reconnected. Syncing your events now.");
      }
    } catch (cause) {
      setEventActionError(
        typeof cause === "string"
          ? cause
          : cause instanceof Error
            ? cause.message
            : "Could not reconnect Google Calendar.",
      );
    } finally {
      setReconnectBusy(false);
    }
  }

  const googleTasksByDate = useMemo(() => {
    const grouped: Record<string, TodoItem[]> = {};
    for (const task of googleTasks) {
      if (task.date === "undated") continue;
      grouped[task.date] = [...(grouped[task.date] ?? []), task];
    }
    return grouped;
  }, [googleTasks]);
  const activeTasksByDate = googleAccountConnected ? googleTasksByDate : tasksByDate;
  const tasks = activeTasksByDate[selectedDate] ?? [];
  const activeTasksLoading = googleAccountConnected ? googleTasksLoading : tasksLoading;
  const activeTaskLoadFailed = googleAccountConnected ? googleTasksFailed : taskLoadFailed;
  const openTasks = tasks.filter((task) => !task.completed);
  const completedTasks = tasks.filter((task) => task.completed);
  const sessionsOn = (date: string) =>
    sessions
      .filter((session) => studySessionSliceForDate(session, date))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  const daySessions = sessionsOn(selectedDate);
  const eventsOn = (date: string) =>
    calendarEvents
      .filter((event) => eventIsOnDate(event, date))
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
  const selectedEvents = eventsOn(selectedDate);
  const daySeconds = (date: string) =>
    sessionsOn(date).reduce(
      (total, session) => total + (studySessionSliceForDate(session, date)?.durationSeconds ?? 0),
      0,
    );
  const totalSeconds = daySeconds(selectedDate);

  return (
    <div className="planner-study-layout">
      <section className="panel planner-panel" aria-label="Tasks and study calendar">
        <div className="panel-title-row planner-title-row">
          <div>
            <p className="eyebrow">PLAN A LITTLE, FOCUS A LITTLE</p>
            <h2>Plan &amp; study</h2>
            <p>Your tasks and study time, together.</p>
          </div>
          <div className="planner-day-summary">
            <strong>{formatDuration(totalSeconds)}</strong>
            <span>studied that day</span>
          </div>
        </div>
        <div className="planner-calendar-toolbar">
          <div className="planner-month-nav">
            <button
              className="icon-button"
              aria-label={`Previous ${view}`}
              onClick={() => shiftCalendarPeriod(-1)}
            >
              <ChevronLeft size={17} />
            </button>
            <strong aria-live="polite" aria-atomic="true">
              {periodLabel}
            </strong>
            <button
              className="icon-button"
              aria-label={`Next ${view}`}
              onClick={() => shiftCalendarPeriod(1)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="planner-view-switch" role="group" aria-label="Calendar view">
            {(["day", "week", "month"] as const).map((option) => (
              <button
                key={option}
                className={view === option ? "selected" : ""}
                aria-pressed={view === option}
                onClick={() => setView(option)}
              >
                {option[0].toUpperCase() + option.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div className="planner-event-actions">
          <button
            ref={addEventButtonRef}
            type="button"
            className="secondary-button"
            onClick={() => {
              if (eventFormOpen) {
                clearEventForm();
              } else {
                setEditingEventId(null);
                setEventTitle("");
                setEventDetails("");
                setEventLocation("");
                setEventStart(`${selectedDate}T09:00`);
                setEventEnd(`${selectedDate}T10:00`);
                setEventFormOpen(true);
                setEventActionError("");
                requestAnimationFrame(() => eventTitleRef.current?.focus());
              }
              setEventMessage("");
            }}
            disabled={eventMutationBusy || syncBusy}
            aria-expanded={eventFormOpen}
          >
            <CalendarPlus size={15} />
            {eventFormOpen ? "Close event form" : "Add event"}
          </button>
          {googleAccountConnected ? (
            <button
              ref={syncCalendarButtonRef}
              type="button"
              className="secondary-button planner-sync-button"
              onClick={() => void syncGoogleEvents()}
              disabled={syncBusy || reconnectBusy || eventMutationBusy || eventFormOpen}
              aria-describedby={eventFormOpen ? "planner-event-sync-hint" : undefined}
              title={eventFormOpen ? "Save or close the event form before syncing." : undefined}
            >
              <RefreshCw size={14} className={syncBusy ? "is-spinning" : ""} />
              {syncBusy ? "Syncing…" : "Sync Google Calendar"}
            </button>
          ) : (
            <span className="planner-calendar-local-status" role="status">
              {googleConnectionReady ? "Local calendar" : "Checking connection…"}
            </span>
          )}
        </div>
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {reconnectBusy ? "Opening Google sign-in…" : ""}
        </p>
        {calendarEventsError && (
          <p className="error-message planner-event-load-error" role="alert">
            {calendarEventsError}
          </p>
        )}
        {eventActionError && (
          <p className="error-message planner-event-action-error" role="alert">
            {eventActionError}
          </p>
        )}
        {eventFormOpen && (
          <p id="planner-event-sync-hint" className="planner-event-sync-hint">
            Save or close the event form before syncing or reconnecting Google Calendar.
          </p>
        )}
        {googleCalendarAuthAction && (
          <div
            className="planner-google-auth-action"
            role="group"
            aria-label="Google Calendar sign-in"
          >
            <p>
              {googleCalendarAuthAction === "reconnect"
                ? "Google needs refreshed access to your primary calendar. Refresh permissions and reconnect to resume event sync."
                : "Connect Google Calendar to sync your events."}
            </p>
            <button
              className="secondary-button"
              type="button"
              disabled={
                reconnectBusy ||
                syncBusy ||
                eventMutationBusy ||
                eventFormOpen ||
                !googleCalendarClientId ||
                !desktopAvailable
              }
              aria-describedby={eventFormOpen ? "planner-event-sync-hint" : undefined}
              onClick={() => void reconnectGoogleCalendar()}
            >
              {reconnectBusy
                ? "Opening Google sign-in…"
                : googleCalendarAuthAction === "reconnect"
                  ? "Refresh Google permissions"
                  : "Connect Google Calendar"}
            </button>
            {(!googleCalendarClientId || !desktopAvailable) && (
              <small>
                {!googleCalendarClientId
                  ? "Google sign-in isn’t configured for this build. Add the OAuth client ID to enable reconnecting."
                  : "Google Calendar sign-in is available in the Windows desktop app."}
              </small>
            )}
          </div>
        )}
        {eventFormOpen && (
          <form className="planner-event-form" onSubmit={(event) => void saveCalendarEvent(event)}>
            <label>
              Event name
              <input
                ref={eventTitleRef}
                required
                maxLength={160}
                value={eventTitle}
                disabled={eventMutationBusy}
                onChange={(event) => {
                  setEventTitle(event.target.value);
                  setEventActionError("");
                }}
                placeholder="What’s happening?"
              />
            </label>
            <div className="planner-event-times">
              <label>
                Starts
                <input
                  type="datetime-local"
                  required
                  value={eventStart}
                  disabled={eventMutationBusy}
                  onChange={(event) => {
                    setEventStart(event.target.value);
                    setEventActionError("");
                  }}
                />
              </label>
              <label>
                Ends
                <input
                  type="datetime-local"
                  required
                  min={eventStart}
                  value={eventEnd}
                  disabled={eventMutationBusy}
                  onChange={(event) => {
                    setEventEnd(event.target.value);
                    setEventActionError("");
                  }}
                />
              </label>
            </div>
            <div className="planner-event-times">
              <label>
                Location <span>optional</span>
                <input
                  maxLength={300}
                  value={eventLocation}
                  disabled={eventMutationBusy}
                  onChange={(event) => {
                    setEventLocation(event.target.value);
                    setEventActionError("");
                  }}
                  placeholder="Add a place"
                />
              </label>
              <label>
                Details <span>optional</span>
                <input
                  maxLength={2000}
                  value={eventDetails}
                  disabled={eventMutationBusy}
                  onChange={(event) => {
                    setEventDetails(event.target.value);
                    setEventActionError("");
                  }}
                  placeholder="Add a note"
                />
              </label>
            </div>
            <p>
              {editingEventId
                ? "Changes are saved in Daymark and synced to your dedicated Google Calendar when connected."
                : "Saved to Daymark and synced to your dedicated Google Calendar when connected."}
            </p>
            <div className="planner-event-form-actions">
              <button
                className="primary-button"
                type="submit"
                disabled={!eventTitle.trim() || eventMutationBusy || syncBusy}
              >
                {eventMutationBusy ? "Saving…" : editingEventId ? "Save changes" : "Create event"}
              </button>
              {editingEventId && (
                <button
                  className="secondary-button"
                  type="button"
                  disabled={eventMutationBusy}
                  onClick={clearEventForm}
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}
        {view === "month" && (
          <>
            <div className="planner-weekdays" aria-hidden="true">
              {WEEKDAY_LABELS.map((day) => (
                <span key={day.id}>{day.label}</span>
              ))}
            </div>
            <div
              className="planner-calendar month-view"
              role="group"
              aria-label={monthLabel(month)}
            >
              {days.map((date) => {
                const open = (activeTasksByDate[date] ?? []).filter(
                  (task) => !task.completed,
                ).length;
                const seconds = daySeconds(date);
                const day = new Date(`${date}T12:00:00`);
                const colors = [
                  ...new Set(
                    sessionsOn(date)
                      .map((session) => session.subjectColor)
                      .filter((color): color is string => Boolean(color)),
                  ),
                ].slice(0, 4);
                const eventCount = eventsOn(date).filter((event) => !event.todoId).length;
                return (
                  <button
                    key={date}
                    className={`planner-day ${selectedDate === date ? "selected" : ""} ${sessionsOn(date).length ? "has-sessions" : ""}`}
                    style={date === days[0] ? { gridColumnStart: firstWeekday + 1 } : undefined}
                    onClick={() => setSelectedDate(date)}
                    aria-pressed={selectedDate === date}
                    aria-label={`${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${open} open tasks, ${eventCount} events, ${formatDuration(seconds)} study time`}
                  >
                    <span>{day.getDate()}</span>
                    <small>{open > 0 ? `${open} task${open === 1 ? "" : "s"}` : ""}</small>
                    {eventCount > 0 && (
                      <small className="planner-event-count">
                        {eventCount} event{eventCount === 1 ? "" : "s"}
                      </small>
                    )}
                    <small className="planner-day-study-time">
                      {seconds > 0 ? formatDuration(seconds) : ""}
                    </small>
                    <span className="planner-subject-dots" aria-hidden="true">
                      {colors.map((color) => (
                        <i key={color} style={{ backgroundColor: color }} />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {view === "week" && (
          <div className="planner-week-grid">
            {weekDates.map((date) => {
              const seconds = daySeconds(date);
              const dateSessions = sessionsOn(date);
              const dateEvents = eventsOn(date);
              const dateTasks = (activeTasksByDate[date] ?? []).filter((task) => !task.completed);
              const mirroredTaskIds = new Set(
                dateEvents.flatMap((calendarEvent) =>
                  calendarEvent.todoId ? [calendarEvent.todoId] : [],
                ),
              );
              const scheduledTasks = dateTasks.filter(
                (task) => taskScheduleLabel(task) && !mirroredTaskIds.has(task.id),
              );
              return (
                <button
                  key={date}
                  className={`planner-week-day ${selectedDate === date ? "selected" : ""}`}
                  aria-pressed={selectedDate === date}
                  onClick={() => selectDate(date)}
                >
                  <span>
                    {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
                      weekday: "short",
                    })}
                  </span>
                  <strong>{Number(date.slice(-2))}</strong>
                  {seconds > 0 && <small>{formatDuration(seconds)}</small>}
                  {dateEvents.slice(0, 2).map((calendarEvent) => (
                    <em
                      key={calendarEvent.id}
                      className={`planner-week-event${calendarEvent.todoId ? " planner-week-task" : ""}`}
                    >
                      {calendarEvent.todoId ? "Task · " : ""}
                      {eventTimeLabel(calendarEvent)} · {calendarEvent.title}
                    </em>
                  ))}
                  {scheduledTasks.slice(0, 2).map((task) => (
                    <em key={task.id} className="planner-week-task">
                      {taskScheduleLabel(task)} · {task.title}
                    </em>
                  ))}
                  {dateSessions.slice(0, 2).map((session) => {
                    const slice = studySessionSliceForDate(session, date);
                    return (
                      <em key={session.id} style={{ color: session.subjectColor ?? undefined }}>
                        {slice &&
                          `${formatClockTime(slice.startedAt)}–${formatClockTime(slice.endedAt)}`}{" "}
                        · {session.subjectName ?? session.taskTitle ?? "Study"}
                      </em>
                    );
                  })}
                  {dateEvents.length + scheduledTasks.length + dateSessions.length > 4 && (
                    <i>
                      +{dateEvents.length + scheduledTasks.length + dateSessions.length - 4} more
                    </i>
                  )}
                  {dateEvents.length + scheduledTasks.length + dateSessions.length === 0 && (
                    <i>No events</i>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {view === "day" && (
          <DayTimeline date={selectedDate} sessions={daySessions} onSelect={setSelectedSession} />
        )}
        {view === "week" && daySessions.length > 0 && (
          <DayTimeline
            date={selectedDate}
            sessions={daySessions}
            onSelect={setSelectedSession}
            compact
          />
        )}
        {daySessions.length > 0 && (
          <StudySessionBlockList
            date={selectedDate}
            sessions={daySessions}
            onSelect={setSelectedSession}
          />
        )}
        {!selectedEvents.length && calendarEventsLoading && (
          <p className="planner-event-message" role="status">
            Loading calendar events…
          </p>
        )}
        {eventMessage && (
          <p className="planner-event-message" role="status">
            {eventMessage}
          </p>
        )}
        {selectedEvents.length > 0 && (
          <section className="planner-events-list" aria-label={`Events on ${selectedDate}`}>
            <div className="planner-events-heading">
              <h3>Events</h3>
              <span>{selectedEvents.length}</span>
            </div>
            {selectedEvents.map((event) => (
              <article className="planner-event-row" key={event.id}>
                <time>{eventTimeLabel(event)}</time>
                <div className="planner-event-content">
                  <strong>{event.title}</strong>
                  {event.location && <small>{event.location}</small>}
                  {event.details && <p>{event.details}</p>}
                </div>
                <span
                  className={`planner-event-source ${event.synced || !googleAccountConnected ? "is-synced" : ""}`}
                >
                  {event.todoId
                    ? "Task"
                    : event.synced
                      ? "Google"
                      : googleAccountConnected
                        ? "Pending"
                        : "Local"}
                </span>
                {event.source === "daymark" && !event.todoId && (
                  <div className="planner-event-row-actions">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Edit event ${event.title}`}
                      ref={(node) => {
                        if (node) editEventButtonRefs.current.set(event.id, node);
                        else editEventButtonRefs.current.delete(event.id);
                      }}
                      disabled={eventMutationBusy || syncBusy}
                      onClick={() => editCalendarEvent(event)}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Delete event ${event.title}`}
                      ref={(node) => {
                        if (node) deleteEventButtonRefs.current.set(event.id, node);
                        else deleteEventButtonRefs.current.delete(event.id);
                      }}
                      disabled={eventMutationBusy || syncBusy}
                      onClick={() => {
                        setDeleteEventId(event.id);
                        setEventMessage("");
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
                {deleteEventId === event.id && (
                  <div
                    className="planner-event-delete-confirm"
                    role="group"
                    aria-label={`Confirm deleting ${event.title}`}
                  >
                    <span>Delete this event?</span>
                    <button
                      type="button"
                      className="danger-button"
                      disabled={eventMutationBusy || syncBusy}
                      onClick={() => void deleteCalendarEvent(event)}
                    >
                      {eventMutationBusy ? "Deleting…" : "Delete event"}
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={eventMutationBusy}
                      onClick={() => {
                        setEventActionFocusRequest({ kind: "delete", eventId: event.id });
                        setDeleteEventId(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </article>
            ))}
          </section>
        )}
        {!googleConnectionReady ? (
          <div className="planner-empty" role="status">
            <p>Checking task and calendar connection…</p>
          </div>
        ) : googleAccountConnected ? (
          <GoogleTasksPanel
            connected={googleAccountConnected}
            selectedDate={selectedDate}
            onTasksChange={setGoogleTasks}
            onCalendarChange={refreshCalendarEvents}
            onLoadingChange={setGoogleTasksLoading}
            onFailureChange={setGoogleTasksFailed}
          />
        ) : (
          <>
            <div className="planner-task-heading">
              <div>
                <h3>
                  {new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                  })}
                </h3>
                <span>
                  {openTasks.length} open · {completedTasks.length} done
                </span>
              </div>
            </div>
            <form
              className="todo-add-form planner-add-form todo-scheduled-add-form"
              onSubmit={(event) => void addTask(event)}
            >
              <div className="todo-add-main-row">
                <input
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  maxLength={160}
                  placeholder="Add a task…"
                  aria-label="Add a task"
                />
                <button
                  className="todo-schedule-toggle"
                  type="button"
                  aria-expanded={taskScheduleOpen}
                  onClick={() => setTaskScheduleOpen((open) => !open)}
                >
                  <Clock3 size={14} /> {taskScheduleOpen ? "Hide time" : "Add time"}
                </button>
                <button className="secondary-button" type="submit" disabled={!draft.trim()}>
                  <Plus size={16} /> Add
                </button>
              </div>
              {taskScheduleOpen && (
                <TodoScheduleFields
                  startTime={taskStartTime}
                  endTime={taskEndTime}
                  onStartTimeChange={setTaskStartTime}
                  onEndTimeChange={setTaskEndTime}
                />
              )}
            </form>
            {error && (
              <p className="error-message" role="alert">
                {error}
              </p>
            )}
            {tasks.length === 0 && activeTasksLoading ? (
              <div className="planner-empty" role="status" aria-live="polite">
                <p>Loading tasks…</p>
              </div>
            ) : tasks.length === 0 && activeTaskLoadFailed ? (
              <div className="planner-empty" role="status">
                <p>Tasks could not be loaded.</p>
                <button type="button" className="secondary-button" onClick={() => void loadMonth()}>
                  Try again
                </button>
              </div>
            ) : tasks.length === 0 ? (
              <div className="planner-empty">
                <p>No tasks for this day yet.</p>
                <small>Add a task or start a study session when you’re ready.</small>
              </div>
            ) : (
              <ul className="todo-list planner-task-list" aria-busy={activeTasksLoading}>
                {openTasks.map((task) => (
                  <li key={task.id} className="todo-item planner-task-item">
                    <div className="planner-task-row planner-task-row-with-actions">
                      <label className="planner-check">
                        <input
                          type="checkbox"
                          checked={task.completed}
                          onChange={() => void completeTask(task)}
                        />
                        <span className="sr-only">Complete {task.title}</span>
                      </label>
                      <button
                        className="planner-task-main"
                        aria-expanded={expandedTask === task.id}
                        aria-label={`${expandedTask === task.id ? "Hide" : "View or edit"} details for ${task.title}`}
                        onClick={() => {
                          setExpandedTask(expandedTask === task.id ? null : task.id);
                          setDetailsDraft(task.details ?? "");
                          setDetailsStartTime(task.startTime ?? "");
                          setDetailsEndTime(task.endTime ?? "");
                        }}
                      >
                        <strong className="planner-task-title">{task.title}</strong>
                        <small>
                          {taskScheduleLabel(task) ? `${taskScheduleLabel(task)} · ` : ""}
                          {task.details || "Add a note"}
                        </small>
                      </button>
                      <button
                        type="button"
                        className="planner-task-postpone"
                        aria-label={`Move ${task.title} to tomorrow`}
                        title="Move to tomorrow"
                        onClick={() => void moveTaskToTomorrow(task)}
                      >
                        <ArrowRight size={15} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="todo-delete"
                        aria-label={`Delete ${task.title}`}
                        onClick={() => void deleteTask(task)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    {expandedTask === task.id && (
                      <div className="planner-task-details">
                        <label htmlFor={`details-${task.id}`}>
                          A note for this task <span>optional</span>
                        </label>
                        <textarea
                          id={`details-${task.id}`}
                          maxLength={2000}
                          value={detailsDraft}
                          onChange={(event) => setDetailsDraft(event.target.value)}
                          placeholder="What would help you get this done?"
                        />
                        <TodoScheduleFields
                          startTime={detailsStartTime}
                          endTime={detailsEndTime}
                          onStartTimeChange={setDetailsStartTime}
                          onEndTimeChange={setDetailsEndTime}
                        />
                        <button className="secondary-button" onClick={() => void saveDetails(task)}>
                          Save task
                        </button>
                      </div>
                    )}
                  </li>
                ))}
                {completedTasks.length > 0 && (
                  <li className="planner-completed-group">
                    <details>
                      <summary>
                        Completed <span>{completedTasks.length}</span>
                      </summary>
                      {completedTasks.map((task) => (
                        <div className="planner-task-row completed" key={task.id}>
                          <label className="planner-check">
                            <input
                              type="checkbox"
                              checked
                              onChange={() => void completeTask(task)}
                            />
                            <span className="sr-only">Reopen {task.title}</span>
                          </label>
                          <span className="planner-task-title">{task.title}</span>
                          {taskScheduleLabel(task) && (
                            <small className="planner-task-schedule-label">
                              {taskScheduleLabel(task)}
                            </small>
                          )}
                          <button
                            className="todo-delete"
                            aria-label={`Delete ${task.title}`}
                            onClick={() => void deleteTask(task)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                    </details>
                  </li>
                )}
              </ul>
            )}
            {taskCalendarSyncMessage && (
              <p className="planner-task-calendar-sync" role="status">
                {taskCalendarSyncMessage}
              </p>
            )}
          </>
        )}
        <div className="planner-study-history">
          <strong>{formatDuration(totalSeconds)} studied</strong>
          <span>{daySessions.length} sessions logged on this day</span>
        </div>
      </section>
      <div className="planner-focus-column">
        <FocusPage
          tasks={(googleAccountConnected ? googleTasks : Object.values(tasksByDate).flat()).filter(
            (task) => !task.completed,
          )}
          onSessionsChange={setSessions}
          tasksLoading={activeTasksLoading}
          tasksLoadFailed={activeTaskLoadFailed}
        />
        <WeeklyStudyGoal studySessions={sessions} />
      </div>
      {selectedSession && (
        <SessionDetails session={selectedSession} onClose={closeSessionDetails} />
      )}
    </div>
  );
}
