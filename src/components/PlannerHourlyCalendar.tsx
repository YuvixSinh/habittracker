import { type CSSProperties, useLayoutEffect, useMemo, useRef } from "react";
import {
  formatDuration,
  type StudySession,
  studySessionBlocksForDate,
} from "../domain/studySessions";
import type { CalendarEvent, TodoItem } from "../types/models";

type CalendarBlock = {
  id: string;
  kind: "task" | "event" | "study";
  title: string;
  details: string;
  start: number;
  end: number;
  color: string;
  task?: TodoItem;
  event?: CalendarEvent;
  session?: StudySession;
  durationSeconds?: number;
  completed?: boolean;
  lane?: number;
  laneCount?: number;
};
type AllDayItem = {
  id: string;
  kind: "task" | "event";
  title: string;
  startDate: string;
  endDate: string;
  lane?: number;
  task?: TodoItem;
  event?: CalendarEvent;
};

const TASK_COLOR = "#b8a16a";
const EVENT_COLOR = "#9583a2";
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function localTimeLabel(date: Date) {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function dateAfter(date: string) {
  const next = new Date(`${date}T12:00:00`);
  next.setDate(next.getDate() + 1);
  const year = next.getFullYear();
  return `${year}-${String(next.getMonth() + 1).padStart(2, "0")}-${String(next.getDate()).padStart(2, "0")}`;
}

function eventIsOnDate(event: CalendarEvent, date: string) {
  if (event.allDay) return event.startDate <= date && event.endDate > date;
  const start = new Date(`${date}T00:00:00`).getTime();
  const end = new Date(`${dateAfter(date)}T00:00:00`).getTime();
  return Date.parse(event.startAt) < end && Date.parse(event.endAt) > start;
}

function makeAllDayItems(
  dates: string[],
  tasksByDate: Record<string, TodoItem[]>,
  events: CalendarEvent[],
) {
  if (dates.length === 0) return [];
  const rangeStart = dates[0];
  const rangeEnd = dateAfter(dates[dates.length - 1]);
  const spanningEvents = events.filter(
    (event) => event.allDay && event.startDate < rangeEnd && event.endDate > rangeStart,
  );
  const mirroredTaskIds = new Set(
    spanningEvents.flatMap((event) => (event.todoId ? [event.todoId] : [])),
  );
  const items: AllDayItem[] = spanningEvents.map((event) => {
    const task = event.todoId
      ? dates.flatMap((date) => tasksByDate[date] ?? []).find((item) => item.id === event.todoId)
      : undefined;
    return {
      id: `all-day-event:${event.id}`,
      kind: event.todoId ? "task" : "event",
      title: task?.title ?? event.title,
      startDate: event.startDate,
      endDate: event.endDate,
      task,
      event,
    };
  });

  for (const date of dates) {
    for (const task of tasksByDate[date] ?? []) {
      if (task.completed || task.startTime || task.endTime || mirroredTaskIds.has(task.id))
        continue;
      items.push({
        id: `all-day-task:${task.id}`,
        kind: "task",
        title: task.title,
        startDate: date,
        endDate: dateAfter(date),
        task,
      });
    }
  }

  const laneEnds: string[] = [];
  return items
    .sort(
      (left, right) =>
        left.startDate.localeCompare(right.startDate) || right.endDate.localeCompare(left.endDate),
    )
    .map((item) => {
      let lane = laneEnds.findIndex((endDate) => endDate <= item.startDate);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = item.endDate;
      return { ...item, lane };
    });
}

function withLanes(blocks: CalendarBlock[]) {
  const sorted = [...blocks].sort(
    (left, right) => left.start - right.start || right.end - left.end,
  );
  const placed: CalendarBlock[] = [];
  let overlapGroup: CalendarBlock[] = [];
  let groupEnd = Number.NEGATIVE_INFINITY;

  const placeOverlapGroup = () => {
    const laneEnds: number[] = [];
    const assigned = overlapGroup.map((block) => {
      let lane = laneEnds.findIndex((end) => end <= block.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = block.end;
      return { ...block, lane };
    });
    const laneCount = Math.max(1, laneEnds.length);
    placed.push(...assigned.map((block) => ({ ...block, laneCount })));
    overlapGroup = [];
    groupEnd = Number.NEGATIVE_INFINITY;
  };

  for (const block of sorted) {
    if (overlapGroup.length > 0 && block.start >= groupEnd) placeOverlapGroup();
    overlapGroup.push(block);
    groupEnd = Math.max(groupEnd, block.end);
  }
  if (overlapGroup.length > 0) placeOverlapGroup();
  return placed;
}

function timedEventBlock(event: CalendarEvent, date: string): CalendarBlock | null {
  const dayStart = new Date(`${date}T00:00:00`).getTime();
  const dayEnd = new Date(`${dateAfter(date)}T00:00:00`).getTime();
  const start = Math.max(dayStart, Date.parse(event.startAt));
  const end = Math.min(dayEnd, Date.parse(event.endAt));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return {
    id: `event:${event.id}:${date}`,
    kind: event.todoId ? "task" : "event",
    title: event.title,
    details: event.details ?? event.location ?? "",
    start,
    end,
    color: event.todoId ? TASK_COLOR : EVENT_COLOR,
    event,
  };
}

function taskBlock(task: TodoItem, date: string): CalendarBlock | null {
  if (!task.startTime || !task.endTime) return null;
  const start = new Date(`${date}T${task.startTime}:00`).getTime();
  const end = new Date(`${date}T${task.endTime}:00`).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return {
    id: `task:${task.id}:${date}`,
    kind: "task",
    title: task.title,
    details: task.details ?? "",
    start,
    end,
    color: TASK_COLOR,
    task,
    completed: task.completed,
  };
}

function makeDayBlocks(
  date: string,
  tasks: TodoItem[],
  events: CalendarEvent[],
  sessions: StudySession[],
) {
  const dayEvents = events.filter((event) => eventIsOnDate(event, date));
  const mirroredTaskIds = new Set(
    dayEvents.flatMap((event) => (event.todoId ? [event.todoId] : [])),
  );
  const blocks: CalendarBlock[] = [];

  for (const event of dayEvents) {
    if (event.allDay) continue;
    const block = timedEventBlock(event, date);
    if (!block) continue;
    const linkedTask = event.todoId ? tasks.find((task) => task.id === event.todoId) : undefined;
    if (linkedTask) {
      block.task = linkedTask;
      block.completed = linkedTask.completed;
      block.title = linkedTask.title;
      block.details = linkedTask.details ?? block.details;
    }
    blocks.push(block);
  }

  for (const task of tasks) {
    if (task.completed || mirroredTaskIds.has(task.id)) continue;
    if (!task.startTime && !task.endTime) continue;
    const block = taskBlock(task, date);
    if (block) blocks.push(block);
  }

  for (const session of sessions) {
    for (const slice of studySessionBlocksForDate(session, date)) {
      const start = Date.parse(slice.startedAt);
      const end = Date.parse(slice.endedAt);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
      blocks.push({
        id: `study:${session.id}:${slice.startedAt}`,
        kind: "study",
        title: session.subjectName ?? session.taskTitle ?? "General study",
        details: session.notes ?? "",
        start,
        end,
        color: session.subjectColor ?? "#9b927e",
        session,
        durationSeconds: slice.durationSeconds,
      });
    }
  }

  return { blocks: withLanes(blocks) };
}

type PlannerHourlyCalendarProps = {
  dates: string[];
  selectedDate: string;
  tasksByDate: Record<string, TodoItem[]>;
  events: CalendarEvent[];
  sessionsByDate: (date: string) => StudySession[];
  onSelectDate: (date: string) => void;
  onSelectTask: (task: TodoItem, date: string) => void;
  onSelectEvent: (event: CalendarEvent, date: string) => void;
  onSelectSession: (session: StudySession) => void;
};

export function PlannerHourlyCalendar({
  dates,
  selectedDate,
  tasksByDate,
  events,
  sessionsByDate,
  onSelectDate,
  onSelectTask,
  onSelectEvent,
  onSelectSession,
}: PlannerHourlyCalendarProps) {
  const isWeek = dates.length > 1;
  const columns = `58px repeat(${dates.length}, minmax(${isWeek ? "112px" : "220px"}, 1fr))`;
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialScrollApplied = useRef(false);
  const allDayItems = useMemo(
    () => makeAllDayItems(dates, tasksByDate, events),
    [dates, tasksByDate, events],
  );
  const allDayLaneCount = Math.max(1, ...allDayItems.map((item) => (item.lane ?? 0) + 1));

  useLayoutEffect(() => {
    if (initialScrollApplied.current || !scrollRef.current) return;
    // Keep a normal waking-day section in view while the date and all-day rows stay pinned.
    scrollRef.current.scrollTop = 6 * 60;
    initialScrollApplied.current = true;
  }, []);

  const dayData = dates.map((date) => ({
    date,
    ...makeDayBlocks(date, tasksByDate[date] ?? [], events, sessionsByDate(date)),
  }));

  return (
    <div className="hourly-calendar-frame">
      <div
        ref={scrollRef}
        className={`hourly-calendar-scroll ${isWeek ? "is-week" : "is-day"}`}
        role="region"
        aria-label={`${isWeek ? "Weekly" : "Daily"} hourly calendar`}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: The scrollable calendar needs keyboard focus for page and arrow scrolling.
        tabIndex={0}
      >
        <div className="hourly-calendar" style={{ gridTemplateColumns: columns } as CSSProperties}>
          <div className="hourly-calendar-header" style={{ gridTemplateColumns: columns }}>
            <span className="hourly-calendar-timezone">LOCAL</span>
            {dates.map((date) => {
              const parsed = new Date(`${date}T12:00:00`);
              return (
                <button
                  type="button"
                  key={date}
                  className={`hourly-calendar-date ${selectedDate === date ? "selected" : ""}`}
                  onClick={() => onSelectDate(date)}
                  aria-pressed={selectedDate === date}
                >
                  <span>{parsed.toLocaleDateString(undefined, { weekday: "short" })}</span>
                  <strong>{parsed.getDate()}</strong>
                </button>
              );
            })}
          </div>

          <div
            className="hourly-calendar-all-day"
            style={{
              gridTemplateColumns: columns,
              gridTemplateRows: `repeat(${allDayLaneCount}, minmax(28px, auto))`,
            }}
          >
            <span style={{ gridColumn: 1, gridRow: `1 / ${allDayLaneCount + 1}` }}>All day</span>
            {dates.map((date, index) => (
              <span
                className="hourly-calendar-all-day-cell"
                key={date}
                aria-hidden="true"
                style={{ gridColumn: index + 2, gridRow: `1 / ${allDayLaneCount + 1}` }}
              />
            ))}
            {allDayItems.map((item) => {
              const visibleStartIndex = Math.max(
                0,
                dates.findIndex((date) => date >= item.startDate),
              );
              const endIndex = dates.findIndex((date) => date >= item.endDate);
              const visibleEndIndex = endIndex < 0 ? dates.length : endIndex;
              const columnStart = visibleStartIndex + 2;
              const columnEnd = Math.max(columnStart + 1, visibleEndIndex + 2);
              return (
                <button
                  type="button"
                  key={item.id}
                  className={`hourly-calendar-block is-${item.kind} is-all-day`}
                  style={
                    {
                      gridColumn: `${columnStart} / ${columnEnd}`,
                      gridRow: (item.lane ?? 0) + 1,
                      "--calendar-block-color": item.kind === "task" ? TASK_COLOR : EVENT_COLOR,
                    } as CSSProperties
                  }
                  onClick={() => {
                    if (item.task) onSelectTask(item.task, item.startDate);
                    else if (item.event) onSelectEvent(item.event, item.startDate);
                  }}
                  aria-label={`${item.kind === "task" ? "Task" : "Event"}: ${item.title}, all day, ${item.startDate}${item.endDate > dateAfter(item.startDate) ? ` to ${item.endDate}` : ""}`}
                  title={`${item.title} · All day`}
                >
                  <span>{item.title}</span>
                </button>
              );
            })}
          </div>

          <div className="hourly-calendar-body" style={{ gridTemplateColumns: columns }}>
            <div className="hourly-calendar-time-column" aria-hidden="true">
              {HOURS.map((hour) => (
                <span className="hourly-calendar-hour-label" key={hour}>
                  {new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: "numeric" })}
                </span>
              ))}
            </div>
            {dayData.map(({ date, blocks }) => (
              <div className="hourly-calendar-day-column" key={date}>
                {blocks.map((block) => {
                  const startTime = new Date(block.start);
                  const startMinutes =
                    startTime.getHours() * 60 +
                    startTime.getMinutes() +
                    startTime.getSeconds() / 60;
                  const top = (startMinutes / 1440) * 100;
                  const height = Math.max(0.36, ((block.end - block.start) / 86_400_000) * 100);
                  const laneWidth = 100 / (block.laneCount ?? 1);
                  const timeText = `${localTimeLabel(new Date(block.start))}–${localTimeLabel(new Date(block.end))}`;
                  const style = {
                    top: `${top}%`,
                    height: `${height}%`,
                    left: `calc(${(block.lane ?? 0) * laneWidth}% + 3px)`,
                    width: `calc(${laneWidth}% - 6px)`,
                    "--calendar-block-color": block.color,
                  } as CSSProperties;
                  const sessionLength =
                    block.kind === "study" && block.durationSeconds !== undefined
                      ? `, ${formatDuration(block.durationSeconds)}`
                      : "";
                  const label = `${block.kind === "study" ? "Study session" : block.kind === "task" ? "Task" : "Event"}: ${block.title}, ${date} ${timeText}${sessionLength}${block.details ? `, ${block.details}` : ""}`;
                  return (
                    <button
                      type="button"
                      key={block.id}
                      className={`hourly-calendar-block is-${block.kind}${block.completed ? " is-completed" : ""}`}
                      style={style}
                      onClick={() => {
                        if (block.session) onSelectSession(block.session);
                        else if (block.task) onSelectTask(block.task, date);
                        else if (block.event) onSelectEvent(block.event, date);
                      }}
                      aria-label={label}
                      title={`${block.title} · ${timeText}${sessionLength ? ` · ${sessionLength.slice(2)}` : ""}${block.details ? ` · ${block.details}` : ""}`}
                    >
                      <strong>{block.title}</strong>
                      <span>{timeText}</span>
                      {block.kind === "study" && block.durationSeconds !== undefined && (
                        <small>{formatDuration(block.durationSeconds)}</small>
                      )}
                      {block.completed && <small>Done</small>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="hourly-calendar-legend" aria-label="Calendar item types">
        <span className="is-task">Tasks</span>
        <span className="is-event">Events</span>
        <span className="is-study">Study time</span>
      </div>
    </div>
  );
}
