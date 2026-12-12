import { useState } from "react";
import type { moodAverages } from "../domain/mood";
import type { MoodEntry } from "../types/models";
import ChartValueTooltip from "./ChartValueTooltip";
import { nearestChartHitTarget, nearestChartPoint } from "./chartHitTesting";

const HOURS = [
  "00",
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "21",
  "22",
  "23",
] as const;
export function MoodHoursCard({
  date,
  entries,
  averages,
  onSelectHour,
  home = false,
}: {
  date: string;
  entries: MoodEntry[];
  averages: ReturnType<typeof moodAverages>;
  onSelectHour: (hour: number) => void;
  home?: boolean;
}) {
  const label = home
    ? `Today · ${new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(new Date(`${date}T12:00:00`))}`
    : date;
  return (
    <section
      className={`panel mood-panel ${home ? "home-mood-panel" : ""}`}
      aria-labelledby="mood-title"
    >
      <div className="section-heading">
        <div>
          <span className="section-icon mood">♥</span>
          <div>
            <h2 id="mood-title">Mood &amp; energy</h2>
            <p className="mood-summary">
              {averages.mood === null
                ? "No check-ins yet"
                : `Mood ${averages.mood.toFixed(1)} / 10 · Energy ${averages.energy?.toFixed(1)} / 10`}
            </p>
            <p className="mood-time-helper">Each check-in is tied to a specific hour.</p>
          </div>
        </div>
        <div className="mood-card-meta">
          {home && <span className="mood-date-label">{label}</span>}
          <span className="mood-total">{entries.length} logged</span>
        </div>
      </div>
      <div className="mood-hours" aria-label={`Mood and energy check-in times for ${date}`}>
        {HOURS.map((hourLabel) => {
          const hour = Number(hourLabel);
          const entry = entries.find((item) => item.hour === hour);
          return (
            <button
              key={`${date}-${hourLabel}`}
              className={`mood-hour ${entry ? "logged" : ""}`}
              aria-label={`${String(hour).padStart(2, "0")}:00${entry ? `, mood ${entry.mood}, energy ${entry.energy}` : ", not logged"}`}
              onClick={() => onSelectHour(hour)}
            >
              <span>{String(hour).padStart(2, "0")}:00</span>
              <i style={entry ? { opacity: 0.35 + entry.mood * 0.065 } : undefined} />
            </button>
          );
        })}
      </div>
      {!home && <MoodTrendChart entries={entries} date={date} />}
    </section>
  );
}

function MoodTrendChart({ entries, date }: { entries: MoodEntry[]; date: string }) {
  const [activeHour, setActiveHour] = useState<number | null>(null);
  const [pinnedHour, setPinnedHour] = useState<number | null>(null);
  if (entries.length === 0) {
    return <p className="mood-chart-empty">Log an hour to see your mood and energy trend.</p>;
  }
  const width = 720;
  const height = 150;
  const left = 32;
  const right = width - 12;
  const top = 12;
  const bottom = height - 30;
  const xFor = (hour: number) => left + (hour / 23) * (right - left);
  const yFor = (score: number) => bottom - ((score - 1) / 9) * (bottom - top);
  const ordered = [...entries].sort((a, b) => a.hour - b.hour);
  const seriesPoints = (key: "mood" | "energy") =>
    ordered.map((entry) => ({ hour: entry.hour, x: xFor(entry.hour), y: yFor(entry[key]) }));
  const points = (key: "mood" | "energy") =>
    seriesPoints(key)
      .map((point) => `${point.x},${point.y}`)
      .join(" ");
  const activateNearestHour = (
    event: React.MouseEvent<SVGPolylineElement>,
    key: "mood" | "energy",
  ) => {
    const nearest = nearestChartPoint(
      event.currentTarget.ownerSVGElement,
      event,
      seriesPoints(key),
    );
    if (nearest) setActiveHour(nearest.hour);
  };
  const activeEntry = ordered.find((entry) => entry.hour === activeHour);
  const activeX = activeEntry ? xFor(activeEntry.hour) : 0;
  const activeY = activeEntry ? Math.min(yFor(activeEntry.mood), yFor(activeEntry.energy)) : 0;
  const tooltipWidth = 182;
  const tooltipY = activeY > top + 46 ? activeY - 40 : activeY + 10;

  return (
    <div className="mood-trend-chart">
      <div className="mood-chart-legend" aria-hidden="true">
        <span>
          <i className="mood-series-mood" /> Mood
        </span>
        <span>
          <i className="mood-series-energy" /> Energy
        </span>
      </div>
      <div className="chart-plot mood-chart-plot">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="group"
          aria-label={`Mood and energy scores by hour for ${date}`}
        >
          {[1, 5, 10].map((score) => (
            <g key={score}>
              <line
                x1={left}
                x2={right}
                y1={yFor(score)}
                y2={yFor(score)}
                className="chart-grid-line"
              />
              <text x={left - 8} y={yFor(score) + 4} textAnchor="end" className="chart-axis-label">
                {score}
              </text>
            </g>
          ))}
          {[0, 6, 12, 18, 23].map((hour) => (
            <text
              key={hour}
              x={xFor(hour)}
              y={height - 6}
              textAnchor="middle"
              className="chart-axis-label"
            >
              {String(hour).padStart(2, "0")}
            </text>
          ))}
          {ordered.length > 1 && (
            <>
              <polyline
                points={points("mood")}
                className={`mood-series-line mood-series-mood ${activeEntry ? "is-active" : ""}`}
              />
              <polyline
                points={points("energy")}
                className={`mood-series-line mood-series-energy ${activeEntry ? "is-active" : ""}`}
              />
              {/* biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only chart hit area; accessible hour points remain keyboard-focusable. */}
              <polyline
                points={points("mood")}
                data-testid="mood-trend-line-hit-target"
                focusable="false"
                fill="none"
                stroke="transparent"
                strokeWidth="24"
                pointerEvents="stroke"
                cursor="pointer"
                onMouseEnter={(event) => activateNearestHour(event, "mood")}
                onMouseMove={(event) => activateNearestHour(event, "mood")}
                onMouseLeave={() => setActiveHour(pinnedHour)}
              />
              {/* biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only chart hit area; accessible hour points remain keyboard-focusable. */}
              <polyline
                points={points("energy")}
                data-testid="energy-trend-line-hit-target"
                focusable="false"
                fill="none"
                stroke="transparent"
                strokeWidth="24"
                pointerEvents="stroke"
                cursor="pointer"
                onMouseEnter={(event) => activateNearestHour(event, "energy")}
                onMouseMove={(event) => activateNearestHour(event, "energy")}
                onMouseLeave={() => setActiveHour(pinnedHour)}
              />
            </>
          )}
          {activeEntry && (
            <line x1={activeX} x2={activeX} y1={top} y2={bottom} className="chart-hover-guide" />
          )}
          {ordered.map((entry) => (
            <g
              key={`${date}:${entry.hour}`}
              className={`mood-chart-hour ${activeHour === entry.hour ? "is-active" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={`${String(entry.hour).padStart(2, "0")}:00 · mood ${entry.mood} out of 10 · energy ${entry.energy} out of 10`}
              onMouseEnter={() => setActiveHour(entry.hour)}
              onMouseLeave={() => setActiveHour(pinnedHour)}
              onClick={(event) => {
                const hitTarget = nearestChartHitTarget(event.currentTarget.ownerSVGElement, event);
                const hour = Number(hitTarget?.dataset.chartHour ?? entry.hour);
                setPinnedHour(hour);
                setActiveHour(hour);
              }}
              onFocus={() => setActiveHour(entry.hour)}
              onBlur={() => setActiveHour(pinnedHour)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setPinnedHour(entry.hour);
                  setActiveHour(entry.hour);
                }
              }}
            >
              <circle
                cx={xFor(entry.hour)}
                cy={yFor(entry.mood)}
                r="4"
                className="chart-hit-target"
                data-chart-hour={entry.hour}
                data-chart-x={xFor(entry.hour)}
                data-chart-y={yFor(entry.mood)}
                focusable="false"
              />
              {entry.energy !== entry.mood && (
                <circle
                  cx={xFor(entry.hour)}
                  cy={yFor(entry.energy)}
                  r="4"
                  className="chart-hit-target"
                  data-chart-hour={entry.hour}
                  data-chart-x={xFor(entry.hour)}
                  data-chart-y={yFor(entry.energy)}
                  focusable="false"
                />
              )}
              {entry.mood === entry.energy ? (
                <g className="mood-point-overlap">
                  <circle
                    cx={xFor(entry.hour)}
                    cy={yFor(entry.mood)}
                    r="6"
                    className="mood-point mood-point-overlap-ring"
                  />
                  <rect
                    x={xFor(entry.hour) - 3}
                    y={yFor(entry.mood) - 3}
                    width="6"
                    height="6"
                    rx="1"
                    transform={`rotate(45 ${xFor(entry.hour)} ${yFor(entry.mood)})`}
                    className="mood-point-overlap-core"
                  />
                  <title>{`Mood and energy: ${entry.mood}/10 at ${String(entry.hour).padStart(2, "0")}:00`}</title>
                </g>
              ) : (
                <>
                  <circle
                    cx={xFor(entry.hour)}
                    cy={yFor(entry.mood)}
                    r="4"
                    className="mood-point mood-point-mood"
                  />
                  <circle
                    cx={xFor(entry.hour)}
                    cy={yFor(entry.energy)}
                    r="4"
                    className="mood-point mood-point-energy"
                  />
                </>
              )}
            </g>
          ))}
        </svg>
        {activeEntry && (
          <ChartValueTooltip
            centerPercent={(activeX / width) * 100}
            topPercent={(tooltipY / height) * 100}
            width={tooltipWidth}
            lines={[
              `${String(activeEntry.hour).padStart(2, "0")}:00 · Mood ${activeEntry.mood} · Energy ${activeEntry.energy}`,
            ]}
          />
        )}
      </div>
    </div>
  );
}
