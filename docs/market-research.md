# Market research and product direction

Reviewed 11 December 2026. This comparison guides Daymark's feature choices; it is not a claim that Daymark matches every competitor feature.

## Product patterns worth learning from

| Product | Strong pattern | Relevance to Daymark |
| --- | --- | --- |
| [Todoist](https://www.todoist.com/features) | A focused Today view, an Upcoming view, flexible list/calendar/board presentations, task details, priorities, and subtasks. | Daymark already has daily, weekly, and monthly planning plus task details. A lightweight next-day action is a better next step than adding project-management layers. |
| [TickTick](https://ticktick.com/features?language=en_us) | Tasks, calendar, habits, Pomodoro, and statistics sit together; it also offers recurring task rules and a Next 7 Days view. Its [help guide](https://help.ticktick.com/articles/7054286604315131904) describes scheduling, recurring tasks, focus history, and habit tracking. | Daymark's combined Focus and Habits dashboard, study calendar blocks, and weekly review follow the useful all-in-one pattern. Keep controls simpler than TickTick's full set of modules. |
| [YPT](https://apps.apple.com/us/app/ypt-study-timer-tracker/id1441909643) | Study time is recorded by subject, shown in daily/weekly/monthly statistics, and combined with a daily planner and to-do list. Its recent timeline and study-group features make time use more visible. | Daymark logs subject-colored study sessions and notes locally. Its weekly review and optional local weekly study target add a compact personal feedback loop. Social rankings would require accounts and a different privacy model. |
| [Daylio](https://daylio.net/faq/docs/daylio-faq/about/activity-and-mood-statistics/) | Activity frequency and activity/mood comparisons make journal data easier to interpret. Daylio discusses confidence and the need for enough observations. Its [goals guide](https://daylio.net/faq/docs/daylio-faq/tutorials/setting-up-goals/) also describes weekly repetition, streaks, and success rates. | Daymark lets users optionally record an activity with a mood/energy check-in. A small local comparison can make that data useful without uploading it. It should be described as an association, require a minimum sample, and avoid implying that an activity caused a mood. |

## Competitive gaps and product position

Daymark should be a calm, local-first Windows workspace for people who want habits, reflection, tasks, and study time together without setting up a social account. Its useful distinction is the connection between these personal records, optional Google Calendar event sync, Google Tasks completion controls, and local backups.

Established task managers set expectations for quick capture, clear Today/Upcoming views, priorities, and recurring tasks. Study trackers set expectations for subject-level time and useful weekly/monthly records. Mood journals show how activity patterns can make check-ins more useful. Daymark covers much of this ground, but is intentionally a solo workspace with a smaller surface area.

| Area | Common competitor pattern | Current Daymark gap or choice |
| --- | --- | --- |
| Task organization | Priorities, filters, recurrence, subtasks, and shared lists. | Daymark has dated lists and details, with a one-step next-day action. Priorities and recurring tasks need user validation. |
| Time planning | Tasks scheduled in calendar views, focus blocks, and recurring plans. | Daymark combines dated tasks, calendar events, and local study blocks; Google Tasks appear in the Planner, and timed Daymark tasks can sync as events on the dedicated calendar. |
| Study feedback | Per-subject time logs, heat maps, goals, rankings, and groups. | Daymark has subject-colored local sessions, history, and an optional weekly target. Groups/rankings are out of scope until there is a privacy/account design. |
| Reflection | Mood/activity comparisons, goals, and historical summaries. | Daymark adds a monthly, local activity/mood comparison only when it has at least three distinct days with and without an activity. It states that a pattern is descriptive, not causal. |

## Feature choices

### Added or underway in this development pass

- A weekly review combining mood, energy, habit completion, tasks, and local study time.
- A weekly rhythm table showing which days had activity in each area, with future days omitted.
- A local activity/mood comparison with sample thresholds and non-causal wording.
- Recovery of unfinished study-session summaries and notes drafts across restarts and page changes.
- A one-step action to move an open task to the next day.
- An optional weekly study-time target stored locally.
- Safer account switching and all-day event handling for Google Calendar.

### Recommended next

1. **Validate the basics with testers.** Observe whether new users understand onboarding, the Focus/Habits switcher, daily navigation, backups, and the local vs Google event boundary.
2. **Consider recurring tasks after user testing.** Repeating tasks are common in Todoist and TickTick, but they overlap with Daymark habits. Keep the distinction explicit: habits measure repeated behavior; recurring tasks represent dated obligations.
3. **Add task priorities only if users need them.** Start with a single lightweight priority, not complex filters, labels, and project hierarchies.
4. **Keep weekly summaries exportable and user-controlled.** A summary image or CSV could help testers share progress without accounts or cloud storage; let users choose exactly what it contains.
5. **Defer cross-device sync and social rankings.** These require conflict handling, account recovery, encryption, privacy terms, support, moderation, and deletion workflows. They are not safe “quick wins” for a local-first product.

## Research limits

This comparison uses official product pages, official help documentation, and the YPT App Store listing. Feature availability can differ by platform, region, and plan. It is not a pricing study, user-interview study, or evidence that any feature will improve retention for Daymark. Validate proposed features with testers before committing to a larger sync, collaboration, or subscription system.
