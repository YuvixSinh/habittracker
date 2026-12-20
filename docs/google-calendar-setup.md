# Google Calendar and Tasks setup

Daymark reads the connected account's primary-calendar events for the visible Planner range. They are read-only in Daymark. Daymark-created events and timed task blocks sync to a separate calendar marked for Daymark. Google Tasks can be managed in Planner. Untimed Daymark tasks, habits, check-ins, journal entries, captures, and study sessions stay local.

## Configure Google Cloud

1. Create or select a project in Google Cloud Console. Enable both the **Google Calendar API** and **Google Tasks API** in that project.
2. In Google Auth Platform, configure branding, audience, and data access. For an External app in testing, add the accounts that will test it. Review Google's verification requirements before distributing the app.
3. Create an OAuth client with application type **Desktop app**.
4. Set the public client ID in the ignored root .env.local for local builds. The Windows release workflow accepts the GitHub Actions variable VITE_GOOGLE_CALENDAR_CLIENT_ID at build time.

~~~dotenv
VITE_GOOGLE_CALENDAR_CLIENT_ID=your-desktop-client-id.apps.googleusercontent.com
# Optional matching Desktop client value for token-endpoint compatibility
DAYMARK_GOOGLE_CALENDAR_CLIENT_SECRET=your-desktop-client-secret
~~~

Restart or rebuild after changing the configuration. The optional Desktop value is compiled into the native executable and can be extracted. Keep it out of Git and never use a Web application client's secret. Do not put secrets in VITE_ variables.

The system browser handles OAuth with PKCE and a temporary loopback callback. Tokens are stored in Windows Credential Manager. The requested scopes are

- calendar.app.created for app-created calendars and their events.
- calendar.calendarlist.readonly to identify calendars.
- calendar.events.readonly to read primary-calendar events for the visible range. This scope grants broader read access than the calls Daymark currently makes.
- tasks for Google Tasks read/write operations.

The full scope prefix is https://www.googleapis.com/auth/. If an older grant lacks event-read access, use **Refresh permissions** in Settings and approve the updated request. See the [Desktop OAuth guide](https://developers.google.com/identity/protocols/oauth2/native-app), [Calendar scopes](https://developers.google.com/workspace/calendar/api/auth), and [Tasks scopes](https://developers.google.com/workspace/tasks/auth).

## Use event sync

1. Open **Settings → Google Calendar** and connect the account.
2. Open the Planner and select **Sync Google Calendar**. The first sync creates or finds the dedicated marked Daymark calendar and imports its events.
3. Use **Add event** in the Planner to create a local event with a title and start/end times; location and details are optional. When connected, creating it triggers an immediate sync that sends it to the dedicated Google Calendar and may import Google-side changes. If a request is unavailable or fails, the event stays saved locally and can be sent on a later manual sync.
4. Use the edit or delete controls on a Daymark-created event in the selected day's event list. Changes are saved locally first. If Google is offline, the pending edit or deletion is kept for retry. A deletion remains as a local tombstone until sync confirms the Google event is absent or deleted. For an event without a saved Google ID, sync checks its deterministic local ID before clearing the tombstone, so an earlier create request with a lost response cannot be recreated after deletion. If Google has a newer or equally recent event version, Daymark keeps that version and reports the conflict instead of applying the local deletion. Imported Google events remain read-only in Daymark.
5. Use **Sync Google Calendar** to import Google-side changes/removals and send pending Daymark-created events, edits, and deletions. Repeated syncs use an incremental sync token and stable event IDs to avoid duplicate creation.

All-day events use their Google start date and exclusive end date. Recurring calendar occurrences are expanded by the Calendar API when listed.

## Use Google Tasks and timed Daymark tasks

The task form uses a themed date picker for due dates. Navigate months with the arrows, select **Today**, or use the keyboard arrow keys to move between days. A Google due date is date-only. Optional start and end times create a linked calendar block. Task entry fields disable browser autocomplete while preserving intentionally saved tasks.

The Google Tasks panel loads visible task lists and items into memory. Completed tasks are included; deleted and hidden tasks are not. You can create a group, create or edit a task, delete it, and check or reopen it. These changes are sent to Google Tasks. A due date is date-only. Optional time blocks are linked calendar events on the dedicated Daymark calendar. Linked event fields can persist in SQLite and backups as Daymark-created events.

Daymark tasks without a time remain local. When a Daymark task has a scheduled time, Daymark mirrors it as an event on the dedicated **Daymark** Google Calendar. Study sessions and their summaries remain local and are not sent to Google Calendar or Google Tasks.

## Disconnect or switch accounts

Disconnecting or successfully connecting another account removes the imported Google-event cache, stored calendar ID, incremental sync token, and old Google event IDs from Daymark-created rows. Disconnect attempts token revocation and then removes the saved OAuth credential; if local credential removal fails, the command reports the failure. A successful account switch replaces the credential with the newly authorized account's credential. Daymark-created events remain local and can be sent to the new account. Their `last_synced_at` timestamps remain only as local reconciliation markers so the next full sync can reattach a matching event to the same local row instead of duplicating it. This timestamp is not sent to Google and is excluded from JSON backups. Local tasks and study sessions are not affected. Live account switching and sync still need verification on the release build.

## Backup caution

A scheduled Google task creates a local calendar event containing its title, notes, and task reference. The current backup validator expects linked events to refer to Daymark to-do records. This suggests exports with Google-task time blocks may be rejected. This is a source-code finding that still needs a targeted test. Keep an existing verified backup and avoid relying on a new export until this case is checked.
