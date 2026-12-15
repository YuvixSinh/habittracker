# Market research and product direction

Reviewed 13 December 2026. This comparison guides Daymark's feature choices; it is not a claim that Daymark matches every competitor feature. Price and product details below are public US/launch prices observed on this date and can change by country or platform.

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

## Sales viability assessment (13 December 2026)

### Verdict

**Could Daymark be sold? Yes. Is there evidence yet that this version will sell enough to be a worthwhile business? No.** There are buyers for paid Windows productivity and journaling software, but the current feature bundle is already covered by established alternatives, and the repo contains no user interviews, active-user/retention data, preorders, public release, or sales. A sale is plausible as a small indie product; meaningful income is unproven and should not be assumed.

The product has a coherent possible niche: people who do most of their planning and study at a Windows computer and want habits, study records, reflection, and dated tasks kept together on-device. Its local storage, mood/energy reflections, study history, and combined weekly review give that niche a real product story. The hard question is whether enough people care about that combination enough to switch and pay.

### What buyers can choose instead

| Alternative | Public evidence observed | What it means for Daymark |
| --- | --- | --- |
| [TickTick](https://ticktick.com/upgrade?language=en_us), [feature guide](https://help.ticktick.com/articles/7054286604315131904) | The closest bundled substitute: tasks, calendar, Pomodoro, and habit tracking, with device sync. Its US free tier is usable; Premium is shown at $49.99/year on its upgrade page. | Daymark cannot win by listing more modules. It needs to be materially calmer, easier, more private, or specifically better for study-and-reflection workflows. |
| [YPT](https://apps.apple.com/us/app/ypt-study-timer-tracker/id1441909643) | A study-first product with study records, planning, to-dos, and social/group features. Its US iOS listing shows a $29.99 annual Premium in-app purchase. | Students already have purpose-built study trackers. Daymark is currently Windows-only and lacks YPT's phone-first and social loop. |
| [Lunatask](https://lunatask.app/) | A direct all-in-one competitor covering tasks, habits, calendar integration, mood tracking, and journaling across desktop and mobile. The public page shows a free tier and Premium at $6/month billed annually; lifetime is offered at a much higher price. | The combination of features is not unique. Daymark's distinction would have to be local data ownership and a deliberately smaller, Windows-focused experience. |
| [Diarium on Microsoft Store](https://www.microsoft.com/en-us/store/top-paid/apps/pc?category=lifestyle) | A focused Windows journal listed at $19.99 in the US Store's paid Lifestyle apps. It is not a full Daymark substitute. | There is some demonstrated platform-level willingness to pay for a Windows personal-record app, but this is not evidence that buyers want Daymark specifically. |
| [Orydin](https://orydin.com/) | An available local-first Windows life organizer advertises a €29 launch price, one-time purchase, signed installer, and no cloud account. It covers tasks, planning, habits, records, and other life areas. | This is close to Daymark's privacy/desktop positioning. The niche exists, but there is already a direct indie competitor. Its displayed price proves an offer exists, not its sales volume. |
| [Optima](https://optimaplanner.com/) | A local-first Mac/Windows planner advertises a $19 launch price, $29 standard price, one-time license, and a 14-day trial, but its page says it is still awaiting launch. | Useful price/packaging precedent only; a waitlist and displayed price do not establish paid demand. |

### Blunt assessment of Daymark today

- **Product:** substantial, thoughtful functionality, but it is still broad rather than sharply differentiated. TickTick already bundles most of the “organize the day” features. Lunatask covers nearly the same personal-management combination. YPT owns a stronger student-study loop.
- **Best angle to test:** “A private Windows study-and-life journal: plan tasks, record study sessions, track habits and mood, and review your week in one local workspace.” Keep “local-first” concrete: the user can see where records live, back them up, and continue offline. Do not market generic “all-in-one productivity.”
- **Weakest commercial fit:** people who need mobile capture, reminders away from their PC, or seamless phone/computer sync. Daymark's current desktop-only, mostly local data design makes it a poor fit for them. Google integration does not solve cross-device continuity for Daymark's habits, journal, mood, captures, or study history.
- **Price:** comparable one-time Windows products sit from roughly $20 to €29, while broad freemium competitors make a subscription hard to justify. If testing a paid release after release blockers are cleared, test a one-time price around **US$9.99–14.99** (or local equivalent) with a real trial. Treat that as a starting hypothesis, not a researched optimal price. Charging $20+ would require stronger proof of quality, support, and a distinctive outcome.
- **Execution:** Daymark is not sellable as a normal consumer product today. The README says no signed installer or public release exists. The release checklist still has open signing, name clearance, icon rights, privacy/support/seller/payment/consumer terms, third-party notices, clean-install tests, and live Google OAuth/sync checks. These are buyer-trust and operational requirements, not optional polish.
- **Name:** the checklist correctly flags commercial clearance for “Daymark.” Searchability is also a concern because the word is already used by other products. Clear the name and check discoverability before investing in launch assets.

### What would change the verdict

Do a small validation pass before adding more features:

1. Recruit 15–20 people who actually use Windows for study or personal planning, including people who keep private journals/check-ins. Ask them to complete the same weekly workflow in Daymark and their current tools; observe where they hesitate and what they would stop using.
2. Give them a working build for four weeks and measure weekly use of the core loop (plan, study/focus, reflect/review), not download count. Ask for a real purchase decision at a stated one-time price, not just “would you buy this?”
3. A practical early signal would be at least 8 of 15 still using it weekly at week four and at least 5 willing to pay around $10–15. This is a small directional test, not statistically representative. If people like the idea but do not return or pay, narrow or stop rather than expanding the feature list.
4. Only after that signal, complete the release checklist and run a public trial. Track trial-to-paid conversion, refunds, and support issues before forecasting revenue.

Public market-size estimates for “habit tracker apps” vary dramatically in scope and usually mix mobile wellness subscriptions with desktop productivity apps. They do not provide a credible estimate of Daymark's reachable Windows audience, so this assessment does not use them to imply a large addressable market.
