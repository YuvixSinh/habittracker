# User flows

## First launch

Daymark asks for a name, shows the greeting animation, and then opens the dashboard. Clicking the name returns to the welcome screen so it can be changed.

## Dashboard and daily detail

The dashboard shows the selected month, habit calendar, completion trend, habit progress, monthly mood and energy trend, and a quick capture composer. When enough distinct dates are available, its activity/mood insight compares average mood for dates with and without a logged activity. This is a local descriptive pattern, not evidence that an activity caused a mood change. Selecting a date opens its daily detail. The day page contains the journal, separate thought/moment/reminder captures, daily progress, tasks, habits, and hourly mood/energy check-ins. Journal edits save explicitly or when navigating away.

## Quick actions

Open **Quick actions** from the navigation rail or press `Ctrl+K`. Search the available actions, use the arrow keys to move through the results, press `Enter` to select, or press `Escape` to close and return focus to the previous control.

## Planner

The Planner offers day, week, and month views for Daymark tasks, Google Tasks, local study sessions, and calendar events. Daymark tasks can include a start/end time; when Google is connected, a scheduled task is mirrored to the dedicated Daymark calendar as an event. Clearing its schedule or deleting the task removes that linked event on the next sync. In day view, an unfinished task can be moved to tomorrow; it remains a task and keeps its optional time range. In day and week views, calendar events show their time or all-day label, title, location, and optional details. Month and week views indicate event dates. Google Tasks are shown separately by list, and changing completion in Daymark updates Google Tasks.

Use **Add event** to enter a title, start/end time, and optional location/details. Daymark saves the event locally. When Google is connected, creating, editing, or deleting a Daymark-created event immediately syncs it to the dedicated Daymark Google Calendar and may import Google-side changes as part of that sync; otherwise it stays local and changes can be sent after connection. Scheduled Daymark tasks also create linked calendar events, managed from their task controls. Daymark-created events can be edited or deleted from the selected day's event list; task-linked events are managed from the task itself. Those changes are saved locally first and queued for retry if Google is offline; imported Google events remain read-only in Daymark and should be edited or deleted in Google Calendar, then refreshed with **Sync Google Calendar**. If both Daymark and Google changed the same event, the newer timestamp wins, with Google winning an exact tie. Use **Sync Google Calendar** to manually import changes, reflect removals, and send pending event creations, edits, and deletions. Google Tasks are loaded separately, and completion changes are written back; study sessions remain local.

## Google Calendar connection

Open Settings and connect using the system browser. Sign-in uses OAuth PKCE; credentials remain in Windows Credential Manager. The build needs `VITE_GOOGLE_CALENDAR_CLIENT_ID` configured, and the Google Tasks scope requires re-consent after update. Enable Google Calendar API and Google Tasks API in the same project. On first sync, Daymark finds or creates a dedicated calendar marked as belonging to the app; it does not read unrelated calendars. Google Tasks list/item data is fetched when the Planner opens or is refreshed and only held in app memory; changing a Google task's completion sends that status back. Scheduled Daymark tasks are mirrored as events on the dedicated calendar; unscheduled tasks, study sessions, habits, mood/energy, journal entries, daily captures, and the weekly study target stay local. Disconnecting or switching accounts clears imported Google events, the previous calendar ID and sync cursor, and remote event IDs while preserving locally created Daymark events. Version 8 JSON backups include scheduled task times, Daymark-created events, and optional local study sessions/subjects; Google-imported data, account/calendar IDs, credentials, sync tokens, and the weekly study target stay out of backups.

## Settings

Settings controls appearance, local JSON backup/restore, and Google Calendar connection. Backup validation completes before replacement. SQLite replacement is transactional; Focus study data is staged separately in localStorage and conditionally rolled back if the database import fails. If study history changes during restore, the newer timer data is preserved and Daymark reports the conflict. These two storage systems do not share one transaction. Version 8 backups can include scheduled task times, Daymark-created calendar events, and optional study sessions/subjects; Google-imported data, account/calendar IDs, credentials, sync tokens, and the separate local weekly study target are excluded.
