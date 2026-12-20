# User flows

## First launch

Daymark asks for a name, shows the greeting animation, and then opens the dashboard. Clicking the name returns to the welcome screen so it can be changed.

## Dashboard and daily detail

The dashboard shows the selected month, habit calendar, completion trend, habit progress, monthly mood and energy trend, and a quick capture composer. When enough distinct dates are available, its activity/mood insight compares average mood for dates with and without a logged activity. This is a local descriptive pattern, not evidence that an activity caused a mood change. Selecting a date opens its daily detail. The day page contains the journal, separate thought/moment/reminder captures, daily progress, tasks, habits, and hourly mood/energy check-ins. Journal edits save explicitly or when navigating away.

## Quick actions

Open **Quick actions** from the navigation rail or press `Ctrl+K`. Search the available actions, use the arrow keys to move through the results, press `Enter` to select, or press `Escape` to close and return focus to the previous control.

## Planner

When adding a Daymark task, use the date button below the task field to choose its day. The calendar supports month navigation, arrow keys, **Today**, and `Escape`. Leave the optional times empty for an all-day task. Multiple all-day tasks stack in the same date column. Multi-day calendar events can still span dates. Task entry fields turn browser autocomplete off.

The Planner offers day, week, and month views for Daymark tasks, Google Tasks, local study sessions, and calendar events. Daymark tasks can include a start/end time; when Google is connected, a scheduled task is mirrored to the dedicated Daymark calendar as an event. Clearing its schedule or deleting the task removes that linked event on the next sync. In day view, an unfinished task can be moved to tomorrow; it remains a task and keeps its optional time range. In day and week views, calendar events show their time or all-day label, title, location, and optional details. Month and week views indicate event dates. Google Tasks are shown separately by list, and changing completion in Daymark updates Google Tasks.

Use **Add event** to enter a title, start/end time, and optional location or details. Daymark saves the event locally. Connected event changes trigger sync to the dedicated Daymark calendar and can import changes. Task-linked events are managed from their task controls. Pending changes remain local if sync fails. Imported events and primary-calendar events are read-only in Daymark. If local and Google versions conflict, the newer timestamp wins, with Google winning an exact tie. Use **Sync Google Calendar** to refresh dedicated-calendar changes and send pending changes. Google Tasks are managed separately in Planner; study sessions remain local.

## Google Calendar connection

Open Settings and connect using the system browser. The build needs VITE_GOOGLE_CALENDAR_CLIENT_ID and both Calendar and Tasks APIs enabled in the same project. Refresh permissions after scope changes. Planner reads primary-calendar events for the visible range without editing them. Daymark-created events and timed blocks sync to the marked Daymark calendar. Google Tasks can be created, edited, deleted, or completed in Planner. Disconnecting or switching clears imported sync state while preserving Daymark-created events. See [Google setup](google-calendar-setup.md) and [privacy](privacy.md) for details.

## Settings

Settings controls appearance, local JSON backup/restore, and Google Calendar connection. Backup validation completes before replacement. SQLite replacement is transactional; Focus study data is staged separately in localStorage and conditionally rolled back if the database import fails. If study history changes during restore, the newer timer data is preserved and Daymark reports the conflict. These two storage systems do not share one transaction. Version 8 backups can include scheduled task times, Daymark-created calendar events, and optional study sessions/subjects; Google-imported data, account/calendar IDs, credentials, sync tokens, and the separate local weekly study target are excluded.
