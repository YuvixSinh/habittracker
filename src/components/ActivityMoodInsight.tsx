import "../styles/activityMoodInsight.css";
import {
  type ActivityMoodInput,
  calculateActivityMoodInsights,
} from "../domain/activityMoodInsights";

export type ActivityMoodInsightProps = {
  moodEntries: readonly ActivityMoodInput[];
};

function formatDays(count: number): string {
  return `${count} distinct ${count === 1 ? "day" : "days"}`;
}

export function ActivityMoodInsight({ moodEntries }: ActivityMoodInsightProps) {
  const insight = calculateActivityMoodInsights(moodEntries)[0];
  if (!insight) return null;

  return (
    <section className="panel activity-mood-insight" aria-labelledby="activity-mood-insight-title">
      <header className="activity-mood-insight-header">
        <div>
          <p className="eyebrow">MONTHLY PATTERN</p>
          <h2 id="activity-mood-insight-title">Activity and mood pattern</h2>
        </div>
        <p className="activity-mood-insight-activity">
          For <strong>{insight.activity}</strong>
        </p>
      </header>

      <div
        className="activity-mood-insight-comparison"
        role="group"
        aria-label={`Average mood on days with and without ${insight.activity} logged`}
      >
        <article className="activity-mood-insight-metric">
          <span className="activity-mood-insight-label">With activity logged</span>
          <strong className="activity-mood-insight-value">
            {insight.loggedAverageMood.toFixed(1)}
            <small>/10</small>
          </strong>
          <span className="activity-mood-insight-sample">{formatDays(insight.loggedDays)}</span>
        </article>
        <article className="activity-mood-insight-metric">
          <span className="activity-mood-insight-label">Without activity logged</span>
          <strong className="activity-mood-insight-value">
            {insight.unloggedAverageMood.toFixed(1)}
            <small>/10</small>
          </strong>
          <span className="activity-mood-insight-sample">{formatDays(insight.unloggedDays)}</span>
        </article>
      </div>

      <p className="activity-mood-insight-note">
        A descriptive pattern in your recorded days; it does not show that the activity caused a
        mood change.
      </p>
    </section>
  );
}
