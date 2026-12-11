# User flows

## First launch

Daymark asks for a name, shows the greeting animation, and then opens the dashboard. Clicking the name returns to the welcome screen so it can be changed.

## Dashboard and daily detail

The dashboard shows the selected month, habit calendar, completion trend, habit progress, monthly mood and energy trend, and a quick capture composer. When enough distinct dates are available, its activity/mood insight compares average mood for dates with and without a logged activity. This is a local descriptive pattern, not evidence that an activity caused a mood change. Selecting a date opens its daily detail. The day page contains the journal, separate thought/moment/reminder captures, daily progress, tasks, habits, and hourly mood/energy check-ins. Journal edits save explicitly or when navigating away.

## Quick actions

Open **Quick actions** from the navigation rail or press `Ctrl+K`. Search the available actions, use the arrow keys to move through the results, press `Enter` to select, or press `Escape` to close and return focus to the previous control.

## Planner

The Planner offers day, week, and month views for local tasks, local study sessions, and calendar events. Events are distinct from tasks and study blocks. In day view, an unfinished task can be moved to tomorrow; it remains a task and does not become a calendar event. In day and week views, events show their time or all-day label, title, location, and optional details. Month and week views indicate event dates.

Use **Add event** to enter a title, start/end time, and optional location/details. Daymark saves the event locally. When Google is connected, the event is sent to the dedicated Daymark Google Calendar; otherwise it stays locally saved and can be sent after connection. Use **Sync Google Calendar** to manually import Google-side changes, reflect removed events, and send pending Daymark events. Google Tasks and study sessions are not synced.

## Google Calendar connection

Open Settings and connect using the system browser. Sign-in uses OAuth PKCE; credentials remain in Windows Credential Manager. The build needs `VITE_GOOGLE_CALENDAR_CLIENT_ID` configured. On first sync, Daymark finds or creates a dedicated calendar marked as belonging to the app; it does not read unrelated calendars. Only calendar events sync: habits, mood/energy, journal entries, daily captures, tasks, study sessions, and the weekly study target stay local. Disconnecting or switching accounts clears imported Google events and the previous sync cursor while preserving locally created Daymark events. Version 6 JSON backups include Daymark-created events and optional local study sessions/subjects; imported events, account/sync state, and the weekly study target stay out of backups.

## Settings

Settings controls appearance, local JSON backup/restore, and Google Calendar connection. Backup validation completes before replacement so an invalid backup does not partially modify local records. Version 6 backups can include Daymark-created calendar events and optional study sessions/subjects; Google-imported events, account/sync state, and the separate local weekly study target are excluded.
