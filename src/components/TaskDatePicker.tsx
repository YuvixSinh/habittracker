import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { formatLocalDate, parseLocalDate, shiftLocalDate } from "../domain/dates";
import "../styles/taskDatePicker.css";

type Props = {
  value: string;
  onChange: (date: string) => void;
  id?: string;
  label?: string;
  allowClear?: boolean;
};

export function TaskDatePicker({ value, onChange, id, label = "Task date", allowClear }: Props) {
  const generatedId = useId();
  const dialogId = `${generatedId}-calendar`;
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => value || formatLocalDate(new Date()));
  const [focusDay, setFocusDay] = useState(false);
  const date = parseLocalDate(cursor) ?? new Date();
  const first = new Date(date.getFullYear(), date.getMonth(), 1, 12);
  const gridStart = shiftLocalDate(first, -first.getDay());
  const today = formatLocalDate(new Date());
  const days = Array.from({ length: 42 }, (_, index) => shiftLocalDate(gridStart, index));

  useEffect(() => {
    if (open && focusDay) {
      root.current?.querySelector<HTMLButtonElement>(`[data-date="${cursor}"]`)?.focus();
      setFocusDay(false);
    }
  }, [open, cursor, focusDay]);

  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  function moveMonth(offset: number) {
    const next = new Date(date.getFullYear(), date.getMonth() + offset, 1, 12);
    setCursor(formatLocalDate(next));
  }
  function moveDay(offset: number) {
    setCursor(formatLocalDate(shiftLocalDate(date, offset)));
    setFocusDay(true);
  }
  function select(key: string) {
    onChange(key);
    close();
  }

  return (
    <div className="task-date-picker" ref={root}>
      <button
        type="button"
        id={id}
        ref={trigger}
        className="task-date-trigger"
        aria-label={label}
        aria-description={
          parseLocalDate(value)?.toLocaleDateString(undefined, { dateStyle: "full" }) ??
          "No date selected"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        onClick={() => {
          if (open) close();
          else {
            setCursor(value || today);
            setFocusDay(true);
            setOpen(true);
          }
        }}
      >
        <CalendarDays size={16} aria-hidden="true" />
        <span>
          {value && parseLocalDate(value)
            ? parseLocalDate(value)?.toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })
            : "Choose date"}
        </span>
      </button>
      {open && (
        <div
          className="task-date-popover"
          id={dialogId}
          role="dialog"
          aria-label={`Choose ${label.toLowerCase()}`}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }}
        >
          <div className="task-date-heading">
            <button type="button" aria-label="Previous month" onClick={() => moveMonth(-1)}>
              <ChevronLeft size={17} />
            </button>
            <strong aria-live="polite">
              {date.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
            </strong>
            <button type="button" aria-label="Next month" onClick={() => moveMonth(1)}>
              <ChevronRight size={17} />
            </button>
          </div>
          <div className="task-date-grid" role="group" aria-label="Calendar days">
            {Array.from({ length: 7 }, (_, index) => (
              <span
                key={formatLocalDate(shiftLocalDate(new Date(2024, 0, 7, 12), index))}
                className="task-date-weekday"
                aria-hidden="true"
              >
                {shiftLocalDate(new Date(2024, 0, 7, 12), index)
                  .toLocaleDateString(undefined, { weekday: "short" })
                  .slice(0, 2)}
              </span>
            ))}
            {days.map((day) => {
              const key = formatLocalDate(day);
              return (
                <button
                  type="button"
                  key={key}
                  data-date={key}
                  className={`${day.getMonth() !== date.getMonth() ? "outside" : ""} ${key === today ? "today" : ""}`}
                  aria-label={day.toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
                  aria-pressed={key === value}
                  tabIndex={key === cursor ? 0 : -1}
                  onClick={() => select(key)}
                  onKeyDown={(event) => {
                    const offsets: Record<string, number> = {
                      ArrowLeft: -1,
                      ArrowRight: 1,
                      ArrowUp: -7,
                      ArrowDown: 7,
                      Home: -day.getDay(),
                      End: 6 - day.getDay(),
                    };
                    if (event.key in offsets) {
                      event.preventDefault();
                      moveDay(offsets[event.key]);
                    }
                  }}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>
          <div className="task-date-footer">
            <button type="button" onClick={() => select(today)}>
              Today
            </button>
            {allowClear && (
              <button type="button" onClick={() => select("")}>
                Clear date
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
