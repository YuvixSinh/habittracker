import { formatLocalDate, parseLocalDate } from "../domain/dates";
import { isHabitActiveOnDate } from "../domain/monthlyDashboard";
import { formatDuration, studySessionSliceForDate } from "../domain/studySessions";
import { calculateWeeklyReview, type WeeklyReviewInput } from "../domain/weeklyReview";

export type WeeklyReviewCardProps = WeeklyReviewInput & { today: Date };

function formatDay(date: string) {
  const parsed = parseLocalDate(date);
  return parsed
    ? new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(parsed)
    : date;
}

function rhythmDays(today: Date, data: WeeklyReviewInput) {
  const review = calculateWeeklyReview(today, data);
  return review.days.map((date) => {
    const activeHabitIds = new Set(
      data.habits
        .filter((habit) => {
          if (!isHabitActiveOnDate(habit, date)) return false;
          if (!habit.archivedAt) return true;
          const archivedAt = new Date(habit.archivedAt);
          return !Number.isFinite(archivedAt.getTime()) || date <= formatLocalDate(archivedAt);
        })
        .map((habit) => habit.id),
    );
    const habitById = new Map(data.habits.map((habit) => [habit.id, habit]));
    const habits = data.habitEntries.some((entry) => {
      if (entry.date !== date || !activeHabitIds.has(entry.habitId)) return false;
      const habit = habitById.get(entry.habitId);
      return habit?.target === null ? entry.completed : entry.completed || entry.value !== null;
    });

    return {
      date,
      activities: {
        habits,
        tasks: data.tasks.some((task) => task.date === date),
        mood: data.moodEntries.some((entry) => entry.date === date),
        study: data.studySessions.some((session) => {
          const slice = studySessionSliceForDate(session, date);
          return slice !== null && slice.durationSeconds > 0;
        }),
      },
    };
  });
}

const rhythmAreas = [
  { key: "habits", label: "Habits" },
  { key: "tasks", label: "Tasks" },
  { key: "mood", label: "Mood & energy" },
  { key: "study", label: "Study" },
] as const;

function ProgressMetric({
  label,
  completed,
  total,
  percentage,
  noData,
  showNoDataNote,
}: {
  label: string;
  completed: number;
  total: number;
  percentage: number | null;
  noData: string;
  showNoDataNote: boolean;
}) {
  return (
    <article className="weekly-review-metric">
      <span className="weekly-review-label">{label}</span>
      <strong className="weekly-review-value">
        {percentage === null ? "—" : `${percentage}%`}
      </strong>
      {percentage === null ? (
        showNoDataNote ? (
          <small className="weekly-review-note">{noData}</small>
        ) : null
      ) : (
        <>
          <div
            className="weekly-review-progress"
            role="progressbar"
            aria-label={`${label} completion`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percentage}
          >
            <span style={{ width: `${percentage}%` }} />
          </div>
          <small className="weekly-review-note">
            {completed} of {total} {label === "Habits" ? "check-ins" : "tasks"}
          </small>
        </>
      )}
    </article>
  );
}

export function WeeklyReviewCard({ today, ...data }: WeeklyReviewCardProps) {
  const review = calculateWeeklyReview(today, data);
  const days = rhythmDays(today, data);
  const dateRange =
    review.startDate === review.endDate
      ? `${formatDay(review.startDate)} · week to date`
      : `${formatDay(review.startDate)} – ${formatDay(review.endDate)}`;
  const hasAnyData =
    review.habits.hasData ||
    review.tasks.total > 0 ||
    review.moodCheckIns > 0 ||
    review.studySessions > 0;

  return (
    <section className="panel weekly-review" aria-labelledby="weekly-review-title">
      <header className="weekly-review-header">
        <div>
          <p className="eyebrow">WEEK AT A GLANCE</p>
          <h2 id="weekly-review-title">Weekly review</h2>
        </div>
        <p className="weekly-review-range">{dateRange}</p>
      </header>
      <div className="weekly-review-grid" role="group" aria-label="Weekly progress">
        <article className="weekly-review-metric">
          <span className="weekly-review-label">Mood average</span>
          <strong className="weekly-review-value">
            {review.mood === null ? "—" : `${review.mood.toFixed(1)}/10`}
          </strong>
          <small className="weekly-review-note">
            {review.mood === null
              ? hasAnyData
                ? "No check-ins yet"
                : ""
              : `${review.moodCheckIns} check-in${review.moodCheckIns === 1 ? "" : "s"}`}
          </small>
        </article>
        <article className="weekly-review-metric">
          <span className="weekly-review-label">Energy average</span>
          <strong className="weekly-review-value">
            {review.energy === null ? "—" : `${review.energy.toFixed(1)}/10`}
          </strong>
          <small className="weekly-review-note">
            {review.energy === null
              ? hasAnyData
                ? "No check-ins yet"
                : ""
              : `${review.moodCheckIns} check-in${review.moodCheckIns === 1 ? "" : "s"}`}
          </small>
        </article>
        <ProgressMetric
          label="Habits"
          completed={review.habits.completed}
          total={review.habits.total}
          percentage={review.habits.percentage}
          noData={review.habits.total === 0 ? "No active habits this week" : "No check-ins yet"}
          showNoDataNote={hasAnyData}
        />
        <ProgressMetric
          label="Tasks"
          completed={review.tasks.completed}
          total={review.tasks.total}
          percentage={review.tasks.percentage}
          noData="No tasks this week"
          showNoDataNote={hasAnyData}
        />
      </div>
      <article className="weekly-review-metric weekly-review-study">
        <span className="weekly-review-label">Study time</span>
        <strong className="weekly-review-value">{formatDuration(review.studySeconds)}</strong>
        <small className="weekly-review-note">
          {review.studySessions > 0
            ? `${review.studySessions} study session${review.studySessions === 1 ? "" : "s"}`
            : hasAnyData
              ? "No study sessions logged"
              : ""}
        </small>
      </article>
      <section className="weekly-review-rhythm" aria-labelledby="weekly-review-rhythm-title">
        <header className="weekly-review-rhythm-header">
          <h3 id="weekly-review-rhythm-title">Weekly rhythm</h3>
          <p>A dot marks a day with activity</p>
        </header>
        <div className="weekly-review-rhythm-table-wrap">
          <table className="weekly-review-rhythm-table">
            <caption className="weekly-review-rhythm-caption">
              Current week activity by day for habits, tasks, mood and energy check-ins, and study.
            </caption>
            <thead>
              <tr>
                <th scope="col">Area</th>
                {days.map(({ date }) => {
                  const parsed = parseLocalDate(date);
                  const weekday = parsed
                    ? new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(parsed)
                    : date;
                  return (
                    <th scope="col" key={date}>
                      <time dateTime={date} aria-label={formatDay(date)}>
                        <span aria-hidden="true">{weekday}</span>
                        <span aria-hidden="true">{parsed?.getDate()}</span>
                      </time>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rhythmAreas.map((area) => (
                <tr key={area.key}>
                  <th scope="row">{area.label}</th>
                  {days.map(({ date, activities }) => {
                    const active = activities[area.key];
                    return (
                      <td key={date}>
                        <span
                          className={`weekly-review-rhythm-mark${active ? " is-active" : ""}`}
                          role="img"
                          aria-label={active ? "Activity logged" : "No activity logged"}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {!hasAnyData && (
        <p className="weekly-review-empty">
          Your weekly picture will fill in as you log check-ins, tasks, and study time.
        </p>
      )}
    </section>
  );
}
