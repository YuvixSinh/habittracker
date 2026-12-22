import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  buildMonthGrid,
  calculateDailyCompletion,
  calculateHabitMonthCompletion,
  getElapsedMonthDates,
  getGridEntry,
  getHabitDailyProgress,
  getMonthDates,
  isHabitActiveOnDate,
  type MonthEntry,
  type MonthHabit,
  monthSummary,
} from "../domain/monthlyDashboard";
import { moodAverages } from "../domain/mood";
import type { MoodEntry } from "../types/models";
import { ActivityMoodInsight } from "./ActivityMoodInsight";
import { AnimatedNumber } from "./AnimatedNumber";
import ChartValueTooltip from "./ChartValueTooltip";
import { nearestChartHitTarget, nearestChartPoint } from "./chartHitTesting";
import "../styles/dashboardMotion.css";

type Props = {
  month: Date;
  today: Date;
  habits: MonthHabit[];
  entries: MonthEntry[];
  moodEntries?: MoodEntry[];
  onMonthChange: (date: Date) => void;
  onToday: () => void;
  onAddHabit: () => void;
  onEditHabit: (habit: MonthHabit) => void;
  onSelectDate: (date: string) => void;
  onSave: (habit: MonthHabit, date: string, completed: boolean, value: number | null) => void;
  onClearNumeric: (habit: MonthHabit, date: string) => void;
  journalSlot: ReactNode;
};

export function MonthlyDashboard({
  month,
  today,
  habits,
  entries,
  moodEntries = [],
  onMonthChange,
  onToday,
  onAddHabit,
  onEditHabit,
  onSelectDate,
  onSave,
  onClearNumeric,
  journalSlot,
}: Props) {
  const [numericDrafts, setNumericDrafts] = useState<Record<string, string>>({});
  const [summaryMode, setSummaryMode] = useState<"list" | "graph">("list");
  const cancelledNumericDrafts = useRef(new Set<string>());
  const matrixScrollRef = useRef<HTMLDivElement>(null);
  const chartScrollRef = useRef<HTMLDivElement>(null);
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const dates = useMemo(() => getMonthDates(year, monthIndex), [year, monthIndex]);
  const elapsedDates = useMemo(
    () => getElapsedMonthDates(year, monthIndex, today),
    [year, monthIndex, today],
  );
  const todayKey = localDate(today);
  const grid = useMemo(() => buildMonthGrid(entries), [entries]);
  const summary = useMemo(
    () => monthSummary(habits, entries, elapsedDates),
    [habits, entries, elapsedDates],
  );
  const moodSummary = useMemo(() => moodAverages(moodEntries), [moodEntries]);
  const daily = useMemo(
    () => dates.map((date) => calculateDailyCompletion(habits, entries, date)),
    [dates, habits, entries],
  );
  const recordedDays = daily.filter((day) => day.percentage !== null);
  const average = recordedDays.length
    ? Math.round(
        recordedDays.reduce((sum, day) => sum + (day.percentage ?? 0), 0) / recordedDays.length,
      )
    : null;
  const best = recordedDays.reduce<(typeof recordedDays)[number] | null>(
    (current, day) =>
      current === null || (day.percentage ?? 0) > (current.percentage ?? 0) ? day : current,
    null,
  );
  const title = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(
    month,
  );
  const isCurrentMonth = year === today.getFullYear() && monthIndex === today.getMonth();

  function moveMonth(offset: number) {
    onMonthChange(new Date(year, monthIndex + offset, 1));
  }

  function dateLabel(date: string) {
    return new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(new Date(`${date}T12:00:00`));
  }

  function saveNumeric(habit: MonthHabit, date: string, text: string) {
    const key = `${habit.id}:${date}`;
    if (cancelledNumericDrafts.current.delete(key)) return;
    setNumericDrafts((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
    if (text.trim() === "") {
      onClearNumeric(habit, date);
      return;
    }
    const value = Number(text);
    if (Number.isFinite(value) && value >= 0) onSave(habit, date, false, value);
  }

  return (
    <div className="dashboard-view">
      <section className="dashboard-heading">
        <div className="month-title-row">
          <div className="month-toolbar">
            <div className="month-controls" aria-label="Month navigation">
              <button
                className="icon-button"
                onClick={() => moveMonth(-1)}
                aria-label="Previous month"
              >
                <ChevronLeft size={18} />
              </button>
              <h1 className="dashboard-month-title">{title}</h1>
              <button className="icon-button" onClick={() => moveMonth(1)} aria-label="Next month">
                <ChevronRight size={18} />
              </button>
            </div>
            <button
              className="secondary-button today-button"
              onClick={onToday}
              disabled={isCurrentMonth}
            >
              Go to today
            </button>
          </div>
        </div>
        <div className="month-metrics" aria-label="Month summary">
          <div>
            <span>Active habits</span>
            <strong>{habits.length}</strong>
          </div>
          <div>
            <span>Completed entries</span>
            <strong>
              <AnimatedNumber value={summary.completedEntries} />
            </strong>
          </div>
          <div>
            <span>Completion</span>
            <strong>
              <AnimatedNumber value={summary.percentage} suffix="%" />
            </strong>
          </div>
          <div>
            <span>Average mood</span>
            <strong>{moodSummary.mood === null ? "—" : moodSummary.mood.toFixed(1)}</strong>
          </div>
          <div>
            <span>Average energy</span>
            <strong>{moodSummary.energy === null ? "—" : moodSummary.energy.toFixed(1)}</strong>
          </div>
          <p className="metric-note">
            {elapsedDates.length === 0
              ? "No days elapsed in this month yet"
              : `Based on ${elapsedDates.length} elapsed ${elapsedDates.length === 1 ? "day" : "days"}`}
          </p>
        </div>
      </section>

      {journalSlot}

      <section className="dashboard-workspace" aria-label={`${title} habits`}>
        <div className="dashboard-main-column">
          <div className="panel matrix-panel">
            <div className="panel-title-row matrix-title-row">
              <div>
                <h2>Habit calendar</h2>
                <p>Choose a day to open its check-ins and journal.</p>
              </div>
              <div className="matrix-title-actions">
                <span className="neutral-key">
                  <i /> Not logged
                </span>
                <button className="secondary-button add-habit-button" onClick={onAddHabit}>
                  <Plus size={16} aria-hidden="true" /> Add habit
                </button>
              </div>
            </div>
            {habits.length === 0 ? (
              <div className="dashboard-empty">
                <strong>Your monthly grid starts with a habit</strong>
                <span>Add a checkbox or numeric habit to start tracking.</span>
              </div>
            ) : (
              <div
                className="matrix-scroll"
                ref={matrixScrollRef}
                onScroll={(event) => {
                  const chart = chartScrollRef.current;
                  if (chart && chart.scrollLeft !== event.currentTarget.scrollLeft)
                    chart.scrollLeft = event.currentTarget.scrollLeft;
                }}
                role="region"
                aria-label="Scrollable monthly habit grid"
              >
                <table className="habit-matrix">
                  <colgroup>
                    <col className="habit-column" />
                    {dates.map((date) => (
                      <col className="date-column" key={date} />
                    ))}
                  </colgroup>
                  <thead>
                    <tr>
                      <th className="habit-sticky matrix-corner" scope="col">
                        Habit
                      </th>
                      {dates.map((date) => {
                        const weekday = new Date(`${date}T12:00:00`).getDay();
                        const dateNumber = Number(date.slice(-2));
                        return (
                          <th
                            className={`${weekday === 0 || weekday === 6 ? "weekend" : ""} ${date === todayKey ? "is-today" : ""}`}
                            key={date}
                            scope="col"
                          >
                            <button
                              className="day-header-button"
                              onClick={() => onSelectDate(date)}
                              aria-label={`Open ${dateLabel(date)}`}
                              title={`Open ${dateLabel(date)}`}
                            >
                              <span>
                                {new Intl.DateTimeFormat(undefined, { weekday: "short" })
                                  .format(new Date(`${date}T12:00:00`))
                                  .slice(0, 2)}
                              </span>
                              <strong
                                style={{ color: date === todayKey ? "var(--accent)" : undefined }}
                              >
                                {dateNumber}
                              </strong>
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {habits.map((habit) => {
                      const monthly = calculateHabitMonthCompletion(habit, entries, elapsedDates);
                      return (
                        <tr key={habit.id}>
                          <th className="habit-sticky habit-cell-label" scope="row">
                            <button
                              type="button"
                              className="habit-edit-trigger"
                              onClick={() => onEditHabit(habit)}
                              aria-label={`Edit ${habit.name}`}
                              title={`Edit ${habit.name}`}
                            >
                              <span className="habit-label-line">
                                <i
                                  className="habit-color"
                                  style={{ backgroundColor: habit.color }}
                                />
                                <span>{habit.name}</span>
                              </span>
                              <span className="habit-edit-hint">Edit</span>
                            </button>
                            {habit.target !== null && (
                              <small>{`Target ${habit.target}${habit.unit ? ` ${habit.unit}` : ""}`}</small>
                            )}
                            <small className="habit-month-stat">
                              <AnimatedNumber
                                value={monthly.percentage}
                                suffix="% this month"
                                emptyLabel="No check-ins yet"
                              />
                            </small>
                          </th>
                          {dates.map((date) => {
                            const active = isHabitActiveOnDate(habit, date);
                            const entry = getGridEntry(grid, habit.id, date);
                            const done = entry
                              ? habit.target === null
                                ? entry.completed
                                : entry.value !== null && entry.value >= habit.target
                              : false;
                            const weekday = new Date(`${date}T12:00:00`).getDay();
                            const cellClass = `${weekday === 0 || weekday === 6 ? "weekend" : ""} ${date === todayKey ? "is-today" : ""}`;
                            if (habit.target === null) {
                              return (
                                <td className={cellClass} key={date}>
                                  <button
                                    className={`habit-check-cell ${done ? "is-done" : ""}`}
                                    onClick={() => onSave(habit, date, !done, null)}
                                    disabled={!active}
                                    aria-disabled={!active}
                                    aria-label={`${habit.name}, ${dateLabel(date)}, ${done ? "complete" : "not complete"}`}
                                    aria-pressed={done}
                                    title={`${habit.name} · ${dateLabel(date)}${done ? " · complete" : " · not logged"}`}
                                  >
                                    <span className="habit-check-mark" aria-hidden="true">
                                      ✓
                                    </span>
                                  </button>
                                </td>
                              );
                            }
                            const key = `${habit.id}:${date}`;
                            const draft = numericDrafts[key];
                            return (
                              <td className={cellClass} key={date}>
                                <input
                                  className={`numeric-cell ${done ? "is-done" : ""} ${!active ? "is-disabled" : ""}`}
                                  type="text"
                                  inputMode="decimal"
                                  value={
                                    draft ??
                                    (entry?.value === null || entry?.value === undefined
                                      ? ""
                                      : String(entry.value))
                                  }
                                  placeholder="—"
                                  aria-label={`${habit.name}, ${dateLabel(date)} value; target ${habit.target}${habit.unit ? ` ${habit.unit}` : ""}`}
                                  title={`${habit.name} · ${dateLabel(date)} · target ${habit.target}${habit.unit ? ` ${habit.unit}` : ""}${entry?.value == null ? " · not logged" : ` · value ${entry.value}`}`}
                                  disabled={!active}
                                  onChange={(event) =>
                                    setNumericDrafts((previous) => ({
                                      ...previous,
                                      [key]: event.target.value,
                                    }))
                                  }
                                  onBlur={(event) =>
                                    saveNumeric(habit, date, event.currentTarget.value)
                                  }
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") event.currentTarget.blur();
                                    if (event.key === "Escape") {
                                      cancelledNumericDrafts.current.add(key);
                                      setNumericDrafts((previous) => {
                                        const next = { ...previous };
                                        delete next[key];
                                        return next;
                                      });
                                      event.currentTarget.blur();
                                    }
                                  }}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <DailyTrend
          days={daily}
          average={average}
          best={best}
          onSelectDate={onSelectDate}
          formatDate={dateLabel}
          scrollRef={chartScrollRef}
          matrixScrollRef={matrixScrollRef}
        />

        <aside className="panel habit-summary-panel" aria-label="Monthly habit progress">
          <div className="summary-panel-heading">
            <div>
              <h2>Habit progress</h2>
              <p>
                {summaryMode === "list"
                  ? "Completion across elapsed days"
                  : "Daily completion by habit"}
              </p>
            </div>
            {habits.length > 0 && (
              <div className="summary-view-switch" role="group" aria-label="Habit progress view">
                <button
                  type="button"
                  className={summaryMode === "list" ? "active" : ""}
                  aria-pressed={summaryMode === "list"}
                  onClick={() => setSummaryMode("list")}
                >
                  List
                </button>
                <button
                  type="button"
                  className={summaryMode === "graph" ? "active" : ""}
                  aria-pressed={summaryMode === "graph"}
                  onClick={() => setSummaryMode("graph")}
                >
                  Graph
                </button>
              </div>
            )}
          </div>
          {habits.length === 0 ? (
            <p className="summary-empty">Add a habit to see monthly progress.</p>
          ) : summaryMode === "graph" ? (
            <div className="summary-view-enter" key="graph">
              <HabitProgressChart habits={habits} entries={entries} dates={dates} />
            </div>
          ) : (
            <div className="summary-view-enter" key="list">
              <ul className="habit-progress-list">
                {habits.map((habit) => {
                  const progress = calculateHabitMonthCompletion(habit, entries, elapsedDates);
                  return (
                    <li key={habit.id}>
                      <div className="progress-label">
                        <i style={{ backgroundColor: habit.color }} />
                        <span>{habit.name}</span>
                        <strong>
                          <AnimatedNumber value={progress.percentage} suffix="%" />
                        </strong>
                      </div>
                      <div
                        className="progress-track"
                        aria-label={`${habit.name}: ${progress.percentage === null ? "no logged data" : `${progress.percentage}% complete`}`}
                      >
                        <span
                          style={{
                            width: `${progress.percentage ?? 0}%`,
                            backgroundColor: habit.color,
                          }}
                        />
                      </div>
                      <small>
                        {progress.percentage === null
                          ? "No check-ins yet"
                          : `${progress.completed} of ${progress.total} elapsed days`}
                      </small>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {elapsedDates.length > 0 && (
            <p className="denominator-note">Unlogged days remain visually blank in the calendar.</p>
          )}
          <section className="monthly-mood-summary" aria-labelledby="monthly-mood-title">
            <div className="summary-panel-heading">
              <div>
                <h2 id="monthly-mood-title">Mood &amp; energy this month</h2>
                <p>Daily averages from your timed check-ins</p>
              </div>
            </div>
            <MonthlyMoodChart entries={moodEntries} onSelectDate={onSelectDate} />
          </section>
        </aside>
      </section>
      {moodEntries.length > 0 && <ActivityMoodInsight moodEntries={moodEntries} />}
    </div>
  );
}

function MonthlyMoodChart({
  entries,
  onSelectDate,
}: {
  entries: MoodEntry[];
  onSelectDate: (date: string) => void;
}) {
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);
  const width = 760;
  const height = 190;
  const left = 34;
  const right = width - 12;
  const top = 12;
  const bottom = height - 30;
  const grouped = new Map<string, MoodEntry[]>();
  entries.forEach((entry) => {
    grouped.set(entry.date, [...(grouped.get(entry.date) ?? []), entry]);
  });
  const days = [...grouped.keys()]
    .sort()
    .map((date) => ({ date, ...moodAverages(grouped.get(date) ?? []) }));
  const firstDate = days[0]?.date ?? "";
  const [year, month] = firstDate.split("-").map(Number);
  const daysInMonth = year && month ? new Date(year, month, 0).getDate() : 31;
  const xFor = (date: string) => {
    const day = Number(date.slice(-2));
    return left + (daysInMonth <= 1 ? 0 : ((day - 1) / (daysInMonth - 1)) * (right - left));
  };
  const yFor = (score: number) => bottom - ((score - 1) / 9) * (bottom - top);
  const seriesPoints = (key: "mood" | "energy") =>
    days.flatMap((day) => {
      const value = day[key];
      return value === null
        ? []
        : [
            {
              date: day.date,
              mood: day.mood,
              energy: day.energy,
              x: xFor(day.date),
              y: yFor(value),
            },
          ];
    });
  const points = (key: "mood" | "energy") =>
    seriesPoints(key)
      .map((point) => `${point.x},${point.y}`)
      .join(" ");
  const activateNearestDay = (event: MouseEvent<SVGPolylineElement>, key: "mood" | "energy") => {
    const nearest = nearestChartPoint(
      event.currentTarget.ownerSVGElement,
      event,
      seriesPoints(key),
    );
    if (nearest) setActiveDate(nearest.date);
  };
  const activeDay = days.find((day) => day.date === activeDate);
  const activeValues = activeDay
    ? [activeDay.mood, activeDay.energy].filter((value): value is number => value !== null)
    : [];
  const activeX = activeDay ? xFor(activeDay.date) : 0;
  const activeY = activeDay && activeValues.length > 0 ? Math.min(...activeValues.map(yFor)) : 0;
  const tooltipWidth = 174;
  const tooltipY = activeY > top + 48 ? activeY - 42 : activeY + 12;

  if (days.length === 0)
    return <p className="summary-empty">Log a mood or energy check-in to see this trend.</p>;

  return (
    <div className="monthly-mood-chart">
      <div className="mood-chart-legend" aria-hidden="true">
        <span>
          <i className="mood-series-mood" /> Mood
        </span>
        <span>
          <i className="mood-series-energy" /> Energy
        </span>
        <span>
          <i className="monthly-overlap-key" /> Same score
        </span>
      </div>
      <div className="chart-plot monthly-mood-plot">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label="Daily average mood and energy for this month"
        >
          {[1, 5, 10].map((value) => (
            <g key={value}>
              <line
                x1={left}
                x2={right}
                y1={yFor(value)}
                y2={yFor(value)}
                className="chart-grid-line"
              />
              <text x={left - 8} y={yFor(value) + 4} textAnchor="end" className="chart-axis-label">
                {value}
              </text>
            </g>
          ))}
          {points("mood") && (
            <polyline
              points={points("mood")}
              className={`monthly-mood-line ${activeDay?.mood !== null && activeDay?.mood !== undefined ? "is-active" : ""}`}
            />
          )}
          {points("energy") && (
            <polyline
              points={points("energy")}
              className={`monthly-energy-line ${activeDay?.energy !== null && activeDay?.energy !== undefined ? "is-active" : ""}`}
            />
          )}
          {points("mood") && (
            <>
              {/* biome-ignore lint/a11y/noStaticElementInteractions: Pointer hit area; the day buttons remain keyboard-accessible. */}
              <polyline
                points={points("mood")}
                data-testid="monthly-mood-line-hit-target"
                focusable="false"
                fill="none"
                stroke="transparent"
                strokeWidth="24"
                pointerEvents="stroke"
                cursor="pointer"
                onMouseEnter={(event) => activateNearestDay(event, "mood")}
                onMouseMove={(event) => activateNearestDay(event, "mood")}
                onMouseLeave={() => setActiveDate(pinnedDate)}
              />
            </>
          )}
          {points("energy") && (
            <>
              {/* biome-ignore lint/a11y/noStaticElementInteractions: Pointer hit area; the day buttons remain keyboard-accessible. */}
              <polyline
                points={points("energy")}
                data-testid="monthly-energy-line-hit-target"
                focusable="false"
                fill="none"
                stroke="transparent"
                strokeWidth="24"
                pointerEvents="stroke"
                cursor="pointer"
                onMouseEnter={(event) => activateNearestDay(event, "energy")}
                onMouseMove={(event) => activateNearestDay(event, "energy")}
                onMouseLeave={() => setActiveDate(pinnedDate)}
              />
            </>
          )}
          {days.map((day) => {
            const mood = day.mood ?? 0;
            const energy = day.energy ?? 0;
            const same =
              day.mood !== null && day.energy !== null && Math.abs(mood - energy) < 0.001;
            return (
              <g
                key={day.date}
                className={`monthly-mood-day ${activeDate === day.date ? "is-active" : ""}`}
                onClick={(event) => {
                  const hitTarget = nearestChartHitTarget(
                    event.currentTarget.ownerSVGElement,
                    event,
                  );
                  const date = hitTarget?.dataset.chartDate ?? day.date;
                  setActiveDate(date);
                  setPinnedDate(date);
                  onSelectDate(date);
                }}
                onMouseEnter={() => setActiveDate(day.date)}
                onMouseLeave={() => setActiveDate(pinnedDate)}
                onFocus={() => setActiveDate(day.date)}
                onBlur={() => setActiveDate(pinnedDate)}
                role="button"
                tabIndex={0}
                aria-label={`${day.date}: mood ${day.mood?.toFixed(1) ?? "—"}, energy ${day.energy?.toFixed(1) ?? "—"}`}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setActiveDate(day.date);
                    setPinnedDate(day.date);
                    onSelectDate(day.date);
                  }
                }}
              >
                <title>{`${day.date}: mood ${day.mood?.toFixed(1) ?? "—"}, energy ${day.energy?.toFixed(1) ?? "—"}`}</title>
                {day.mood !== null && (
                  <circle
                    cx={xFor(day.date)}
                    cy={yFor(mood)}
                    r="4"
                    className="chart-hit-target"
                    data-chart-date={day.date}
                    data-chart-x={xFor(day.date)}
                    data-chart-y={yFor(mood)}
                    focusable="false"
                  />
                )}
                {day.energy !== null && !same && (
                  <circle
                    cx={xFor(day.date)}
                    cy={yFor(energy)}
                    r="4"
                    className="chart-hit-target"
                    data-chart-date={day.date}
                    data-chart-x={xFor(day.date)}
                    data-chart-y={yFor(energy)}
                    focusable="false"
                  />
                )}
                {day.mood !== null && (
                  <circle
                    cx={xFor(day.date)}
                    cy={yFor(mood)}
                    r={same ? 6 : 4}
                    className={same ? "monthly-mood-overlap" : "monthly-mood-point"}
                  />
                )}
                {day.energy !== null && !same && (
                  <rect
                    x={xFor(day.date) - 3.5}
                    y={yFor(energy) - 3.5}
                    width="7"
                    height="7"
                    rx="2"
                    className="monthly-energy-point"
                  />
                )}
                {Number(day.date.slice(-2)) % 5 === 1 ||
                Number(day.date.slice(-2)) === daysInMonth ? (
                  <text
                    x={xFor(day.date)}
                    y={height - 8}
                    textAnchor="middle"
                    className="chart-axis-label"
                  >
                    {Number(day.date.slice(-2))}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        {activeDay && activeValues.length > 0 && (
          <ChartValueTooltip
            centerPercent={(activeX / width) * 100}
            topPercent={(tooltipY / height) * 100}
            width={tooltipWidth}
            lines={[
              `${activeDay.date.slice(-2)} · Mood ${activeDay.mood?.toFixed(1) ?? "—"} · Energy ${activeDay.energy?.toFixed(1) ?? "—"}`,
            ]}
          />
        )}
      </div>
    </div>
  );
}

function HabitProgressChart({
  habits,
  entries,
  dates,
}: {
  habits: MonthHabit[];
  entries: MonthEntry[];
  dates: string[];
}) {
  const [activePoint, setActivePoint] = useState<{
    habitId: MonthHabit["id"];
    habitName: string;
    date: string;
    value: number;
    x: number;
    y: number;
  } | null>(null);
  const [pinnedPoint, setPinnedPoint] = useState<typeof activePoint>(null);
  const width = 760;
  const height = Math.max(190, habits.length * 30 + 54);
  const left = 42;
  const right = width - 16;
  const top = 12;
  const bottom = height - 32;
  const xFor = (index: number) =>
    left + (dates.length <= 1 ? 0 : (index / (dates.length - 1)) * (right - left));
  const yFor = (percentage: number) => bottom - (percentage / 100) * (bottom - top);

  return (
    <div className="habit-series-chart">
      {dates.length === 0 ? (
        <p className="summary-empty">No elapsed days to chart yet.</p>
      ) : (
        <div className="chart-plot habit-series-plot">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="group"
            aria-label={`Daily completion graph for ${habits.length} habits across ${dates.length} elapsed days`}
          >
            {[0, 50, 100].map((value) => (
              <g key={value}>
                <line
                  x1={left}
                  x2={right}
                  y1={yFor(value)}
                  y2={yFor(value)}
                  className="chart-grid-line"
                />
                <text
                  x={left - 8}
                  y={yFor(value) + 4}
                  textAnchor="end"
                  className="chart-axis-label"
                >
                  {value}%
                </text>
              </g>
            ))}
            {dates.map((date, index) =>
              index % 5 === 0 || index === dates.length - 1 ? (
                <text
                  key={date}
                  x={xFor(index)}
                  y={height - 8}
                  textAnchor="middle"
                  className="chart-axis-label"
                >
                  {Number(date.slice(-2))}
                </text>
              ) : null,
            )}
            {habits.map((habit) => {
              const points = dates.map((date, index) => {
                const entry = entries.find(
                  (item) => item.habitId === habit.id && item.date === date,
                );
                if (!entry || (habit.target !== null && entry.value === null)) return null;
                const value = getHabitDailyProgress(habit, entry);
                return { date, value, x: xFor(index), y: yFor(value) };
              });
              let path = "";
              points.forEach((point, index) => {
                if (point) path += `${points[index - 1] ? "L" : "M"}${point.x},${point.y} `;
              });
              const validPoints = points.filter(
                (point): point is NonNullable<typeof point> => point !== null,
              );
              if (!path) return null;
              const pointData = (point: (typeof validPoints)[number]) => ({
                habitId: habit.id,
                habitName: habit.name,
                date: point.date,
                value: point.value,
                x: point.x,
                y: point.y,
              });
              const activateNearestPoint = (event: React.MouseEvent<SVGPathElement>) => {
                const nearest = nearestChartPoint(
                  event.currentTarget.ownerSVGElement,
                  event,
                  validPoints,
                );
                if (nearest) setActivePoint(pointData(nearest));
              };
              return (
                <g key={habit.id}>
                  <path
                    d={path}
                    className={`habit-series-line ${activePoint?.habitId === habit.id ? "is-active" : ""}`}
                    style={{ color: habit.color, stroke: habit.color }}
                  >
                    <title>{habit.name}</title>
                  </path>
                  {/* biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only chart hit path; the plotted points remain separately keyboard-focusable. */}
                  <path
                    d={path}
                    data-testid="habit-progress-line-hit-target"
                    focusable="false"
                    fill="none"
                    stroke="transparent"
                    strokeWidth="24"
                    pointerEvents="stroke"
                    cursor="pointer"
                    onMouseEnter={activateNearestPoint}
                    onMouseMove={activateNearestPoint}
                    onMouseLeave={() => setActivePoint(pinnedPoint)}
                  />
                  {validPoints.map((point) => {
                    const selectedPointData = pointData(point);
                    const activatePoint = () => setActivePoint(selectedPointData);
                    const pinPoint = (event: React.MouseEvent<SVGCircleElement>) => {
                      const hitTarget = nearestChartHitTarget(
                        event.currentTarget.ownerSVGElement,
                        event,
                      );
                      const selectedPoint = hitTarget?.dataset.chartHabitId
                        ? {
                            habitId: hitTarget.dataset.chartHabitId,
                            habitName: hitTarget.dataset.chartHabitName ?? habit.name,
                            date: hitTarget.dataset.chartDate ?? point.date,
                            value: Number(hitTarget.dataset.chartValue ?? point.value),
                            x: Number(hitTarget.dataset.chartX ?? point.x),
                            y: Number(hitTarget.dataset.chartY ?? point.y),
                          }
                        : selectedPointData;
                      setPinnedPoint(selectedPoint);
                      setActivePoint(selectedPoint);
                    };
                    return (
                      <g key={point.date}>
                        <circle
                          cx={point.x}
                          cy={point.y}
                          r="4"
                          className="chart-hit-target"
                          data-chart-habit-id={habit.id}
                          data-chart-habit-name={habit.name}
                          data-chart-date={point.date}
                          data-chart-value={point.value}
                          data-chart-x={point.x}
                          data-chart-y={point.y}
                          style={{ pointerEvents: "none" }}
                        />
                        <circle
                          cx={point.x}
                          cy={point.y}
                          r="4"
                          className={`habit-series-point ${activePoint?.habitId === habit.id && activePoint.date === point.date ? "is-active" : ""}`}
                          style={{ fill: habit.color }}
                          tabIndex={0}
                          role="button"
                          aria-label={`${habit.name}: ${point.value}% on ${point.date}`}
                          onMouseEnter={activatePoint}
                          onMouseLeave={() => setActivePoint(pinnedPoint)}
                          onClick={pinPoint}
                          onFocus={activatePoint}
                          onBlur={() => setActivePoint(pinnedPoint)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setPinnedPoint(selectedPointData);
                              setActivePoint(selectedPointData);
                            }
                          }}
                        />
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </svg>
          {activePoint && (
            <ChartValueTooltip
              centerPercent={(activePoint.x / width) * 100}
              topPercent={(Math.max(6, activePoint.y - 44) / height) * 100}
              width={176}
              lines={[
                `${activePoint.habitName.slice(0, 20)} · ${activePoint.value}%`,
                activePoint.date,
              ]}
            />
          )}
        </div>
      )}
      <ul className="habit-series-legend" aria-label="Habit graph legend">
        {habits.map((habit) => (
          <li key={habit.id}>
            <i style={{ backgroundColor: habit.color }} />
            <span>{habit.name}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DailyTrend({
  days,
  average,
  best,
  onSelectDate,
  formatDate,
  scrollRef,
  matrixScrollRef,
}: {
  days: ReturnType<typeof calculateDailyCompletion>[];
  average: number | null;
  best: ReturnType<typeof calculateDailyCompletion> | null;
  onSelectDate: (date: string) => void;
  formatDate: (date: string) => string;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  matrixScrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const chartScrollRef = scrollRef;
  const [chartWidth, setChartWidth] = useState(1000);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);
  const points = days
    .map((day, index) => (day.percentage === null ? null : { day, index }))
    .filter((point): point is { day: (typeof days)[number]; index: number } => point !== null);
  const hasChart = points.length > 0;
  // The scroll element only exists while the chart has points, so re-bind the
  // observer whenever it appears (e.g. after the first entry of a month).
  // biome-ignore lint/correctness/useExhaustiveDependencies: chartScrollRef is a stable ref; hasChart tracks when its element mounts
  useEffect(() => {
    const element = chartScrollRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      setChartWidth(Math.max(1000, Math.round(element.clientWidth)));
    });
    observer.observe(element);
    setChartWidth(Math.max(1000, Math.round(element.clientWidth)));
    return () => observer.disconnect();
  }, [hasChart]);
  const width = chartWidth;
  const height = 240;
  const habitColumnWidth = 190;
  const dayColumnWidth = (width - habitColumnWidth) / days.length;
  const left = habitColumnWidth + dayColumnWidth / 2;
  const right = width - dayColumnWidth / 2;
  const top = 16;
  const bottom = height - 30;
  const xFor = (index: number) =>
    left + (days.length <= 1 ? 0 : (index / (days.length - 1)) * (right - left));
  const yFor = (percentage: number) => bottom - (percentage / 100) * (bottom - top);
  const chartPoints = points.map(({ day, index }) => `${xFor(index)},${yFor(day.percentage ?? 0)}`);
  const polyline = chartPoints.join(" ");
  const area =
    points.length > 1
      ? `${xFor(points[0].index)},${bottom} ${polyline} ${xFor(points[points.length - 1].index)},${bottom}`
      : "";
  const trackedDates = points.length;
  const activePoint = points.find(({ day }) => day.date === activeDate);
  const activeX = activePoint ? xFor(activePoint.index) : 0;
  const activeY = activePoint ? yFor(activePoint.day.percentage ?? 0) : 0;
  const tooltipWidth = 156;
  const tooltipY = activeY > top + 50 ? activeY - 46 : activeY + 12;

  return (
    <section className="panel trend-panel" aria-labelledby="trend-title">
      <div className="panel-title-row trend-title-row">
        <div>
          <h2 id="trend-title">Daily completion trend</h2>
          <p>Only days with at least one saved habit entry are plotted.</p>
        </div>
        <span className="trend-average">
          {average === null ? "—" : `${average}%`}
          <small> average</small>
        </span>
      </div>
      {trackedDates === 0 ? (
        <div className="chart-empty">Log a habit on a day to start this month’s trend.</div>
      ) : (
        <div
          className="chart-scroll"
          ref={chartScrollRef}
          onScroll={(event) => {
            const matrix = matrixScrollRef.current;
            if (matrix && matrix.scrollLeft !== event.currentTarget.scrollLeft)
              matrix.scrollLeft = event.currentTarget.scrollLeft;
          }}
        >
          <div className="chart-plot trend-chart-plot" style={{ width: `${width}px` }}>
            <svg
              className="trend-chart"
              viewBox={`0 0 ${width} ${height}`}
              role="group"
              aria-label={`Daily habit completion trend. Average ${average} percent across ${trackedDates} tracked days.`}
            >
              {[0, 50, 100].map((value) => (
                <g key={value}>
                  <line
                    x1={left}
                    x2={right}
                    y1={yFor(value)}
                    y2={yFor(value)}
                    className="chart-grid-line"
                  />
                  <text
                    x={left - 9}
                    y={yFor(value) + 4}
                    textAnchor="end"
                    className="chart-axis-label"
                  >
                    {value}%
                  </text>
                </g>
              ))}
              {days.map((day, index) =>
                index % 5 === 0 || index === days.length - 1 ? (
                  <text
                    key={day.date}
                    x={xFor(index)}
                    y={height - 7}
                    textAnchor="middle"
                    className="chart-axis-label"
                  >
                    {Number(day.date.slice(-2))}
                  </text>
                ) : null,
              )}
              {points.length > 1 && (
                <polygon key={`area:${area}`} points={area} className="trend-area" />
              )}
              {points.length > 1 && (
                <polyline
                  key={`line:${polyline}`}
                  points={polyline}
                  pathLength="1"
                  className={`trend-line ${activePoint ? "is-active" : ""}`}
                />
              )}
              {points.map(({ day, index }) => {
                const pointX = xFor(index);
                const pointY = yFor(day.percentage ?? 0);
                const pinDate = (event: React.MouseEvent<SVGCircleElement>) => {
                  const hitTarget = nearestChartHitTarget(
                    event.currentTarget.ownerSVGElement,
                    event,
                  );
                  const date = hitTarget?.dataset.chartDate ?? day.date;
                  setActiveDate(date);
                  setPinnedDate(date);
                  onSelectDate(date);
                };
                return (
                  <g key={day.date}>
                    <circle
                      cx={pointX}
                      cy={pointY}
                      r="5"
                      className="chart-hit-target"
                      data-chart-date={day.date}
                      data-chart-x={pointX}
                      data-chart-y={pointY}
                    />
                    <circle
                      className={`trend-point ${activeDate === day.date ? "is-active" : ""}`}
                      cx={pointX}
                      cy={pointY}
                      r="5"
                      role="button"
                      tabIndex={0}
                      aria-label={`${formatDate(day.date)}: ${day.percentage}% complete, ${day.completed} of ${day.total} habits`}
                      onMouseEnter={() => setActiveDate(day.date)}
                      onMouseLeave={() => setActiveDate(pinnedDate)}
                      onFocus={() => setActiveDate(day.date)}
                      onBlur={() => setActiveDate(pinnedDate)}
                      onClick={pinDate}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setActiveDate(day.date);
                          setPinnedDate(day.date);
                          onSelectDate(day.date);
                        }
                      }}
                    >
                      <title>{`${formatDate(day.date)} · ${day.percentage}% · ${day.completed} of ${day.total} habits`}</title>
                    </circle>
                  </g>
                );
              })}
            </svg>
            {activePoint && (
              <ChartValueTooltip
                centerPercent={(activeX / width) * 100}
                topPercent={(tooltipY / height) * 100}
                width={tooltipWidth}
                lines={[
                  `${formatDate(activePoint.day.date)} · ${activePoint.day.percentage}%`,
                  `${activePoint.day.completed} of ${activePoint.day.total} habits`,
                ]}
              />
            )}
          </div>
        </div>
      )}
      <div className="trend-summary" aria-live="polite">
        <span>
          <strong>{average === null ? "—" : `${average}%`}</strong> average daily completion
        </span>
        <span>
          <strong>{best === null ? "—" : `${best.percentage}%`}</strong> best recorded day
          {best ? ` · ${formatDate(best.date)}` : ""}
        </span>
        <span>
          <strong>{trackedDates}</strong> tracked {trackedDates === 1 ? "day" : "days"}
        </span>
      </div>
    </section>
  );
}

function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
