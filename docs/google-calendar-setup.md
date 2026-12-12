# Google Calendar setup

Daymark supports event sync with a dedicated Google Calendar named **Daymark**, plus a Google Tasks panel. Use **Sync Google Calendar** to import Google-side calendar changes and refresh the Planner. Creating, editing, or deleting a Daymark-created Planner event while connected triggers an immediate sync that sends the change and may also import Google-side changes. If Google is unavailable, those changes remain local and are queued for a later sync. Imported Google Calendar events are read-only in Daymark and should be edited or deleted in Google Calendar, then refreshed with **Sync Google Calendar**. Daymark-created timed tasks are mirrored as events on the dedicated Daymark calendar; untimed Daymark tasks remain local. Study sessions, habits, mood/energy check-ins, journal entries, daily captures, and the weekly study target remain local. Daymark does not retrieve event data from the user's other calendars.

The Google Tasks panel fetches task-list names and task snapshots into app memory for display. It does not save those Google task records in Daymark's SQLite database or JSON backups. Daymark can change only a Google task's completion status; create, edit, and delete actions are not sent to Google Tasks. Google Task due dates are date-only; they do not include a time. This is separate from Daymark-created timed tasks, which are represented as Google Calendar events.

Google connection is unavailable in builds without a configured OAuth Desktop client ID. No OAuth credentials are checked into this repository. The Windows release workflow accepts the GitHub Actions variable `vars.VITE_GOOGLE_CALENDAR_CLIENT_ID` to provide the client ID at build time. Live sign-in and remote sync remain unverified.

## Configure Google Cloud

1. Create or select a project in Google Cloud Console.
2. Enable both the **Google Calendar API** and the **Google Tasks API** for that project.
3. Configure the OAuth consent screen with Daymark's app name, support email, and privacy policy. Add tester accounts while the app is in testing. Google may require OAuth app verification before broader distribution.
4. Create an OAuth client with application type **Desktop app**.
5. Configure the app build with the resulting client ID. For local development, set `VITE_GOOGLE_CALENDAR_CLIENT_ID` in `.env.local`; for a release build, provide it to the Vite/Tauri build environment. Google's Desktop OAuth flow uses PKCE and documents `client_secret` as optional. If Google's token endpoint responds that the secret is missing, you may add the generated Desktop-client value as `DAYMARK_GOOGLE_CALENDAR_CLIENT_SECRET` in the ignored `.env.local`; the Rust build script reads it without exposing it to the frontend. It is still embedded in the executable and extractable, so it is not confidential. Do not use a Web application client's secret. PKCE remains the security protection.

Example local `.env.local` entry:

    VITE_GOOGLE_CALENDAR_CLIENT_ID=your-desktop-client-id.apps.googleusercontent.com
    DAYMARK_GOOGLE_CALENDAR_CLIENT_SECRET=your-desktop-client-secret

The desktop app opens the system browser and uses an ephemeral loopback redirect with PKCE. Required scopes:

- `https://www.googleapis.com/auth/calendar.app.created` — create a secondary Daymark calendar and manage events on app-created calendars.
- `https://www.googleapis.com/auth/calendar.calendarlist.readonly` — check calendar-list entries' IDs, names, and descriptions to locate the Daymark-marked calendar. The request asks Google to return only those fields plus the next-page token. Daymark fetches event details only from that dedicated calendar and does not change other calendars.
- `https://www.googleapis.com/auth/tasks` — fetch Google task lists and task snapshots, and update the completion status when a user checks or reopens a Google task in Daymark. Google defines this as a broad read/write Tasks scope; Daymark's current Tasks API calls only list tasks and patch completion status.

Because the Tasks scope was added after the original Calendar connection, disconnect the existing Google account in Daymark, connect it again, and accept the Tasks permission. Also enable both APIs in the same Google Cloud project as the OAuth client.

Tokens are stored in Windows Credential Manager. They are not placed in the Daymark SQLite database or browser storage.

## Use event sync

1. Open **Settings → Google Calendar** and connect the account.
2. Open the Planner and select **Sync Google Calendar**. The first sync creates or finds the dedicated marked Daymark calendar and imports its events.
3. Use **Add event** in the Planner to create a local event with a title and start/end times; location and details are optional. When connected, creating it triggers an immediate sync that sends it to the dedicated Google Calendar and may import Google-side changes. If a request is unavailable or fails, the event stays saved locally and can be sent on a later manual sync.
4. Use the edit or delete controls on a Daymark-created event in the selected day's event list. Changes are saved locally first. If Google is offline, the pending edit or deletion is kept for retry. A deletion remains as a local tombstone until sync confirms the Google event is absent or deleted. For an event without a saved Google ID, sync checks its deterministic local ID before clearing the tombstone, so an earlier create request with a lost response cannot be recreated after deletion. If Google has a newer or equally recent event version, Daymark keeps that version and reports the conflict instead of applying the local deletion. Imported Google events remain read-only in Daymark.
5. Use **Sync Google Calendar** to import Google-side changes/removals and send pending Daymark-created events, edits, and deletions. Repeated syncs use an incremental sync token and stable event IDs to avoid duplicate creation.

All-day events use their Google start date and exclusive end date. Recurring calendar occurrences are expanded by the Calendar API when listed.

## Use Google Tasks and timed Daymark tasks

The Google Tasks panel loads the account's task lists and visible tasks when the Planner opens and when refreshed. Completed tasks are included; deleted and hidden tasks are not. Check or uncheck a Google task in Daymark to update only its completion status in Google Tasks. Other Google task fields are read-only in Daymark, and the fetched task snapshot is held in app memory rather than Daymark's local database or backup.

Daymark tasks without a time remain local. When a Daymark task has a scheduled time, Daymark mirrors it as an event on the dedicated **Daymark** Google Calendar. Study sessions and their summaries remain local and are not sent to Google Calendar or Google Tasks.

## Disconnect or switch accounts

Disconnecting or successfully connecting another account removes the imported Google-event cache, stored calendar ID, incremental sync token, and old Google event IDs from Daymark-created rows. Disconnect attempts token revocation and then removes the saved OAuth credential; if local credential removal fails, the command reports the failure. A successful account switch replaces the credential with the newly authorized account's credential. Daymark-created events remain local and can be sent to the new account. Their `last_synced_at` timestamps remain only as local reconciliation markers so the next full sync can reattach a matching event to the same local row instead of duplicating it. This timestamp is not sent to Google and is excluded from JSON backups. Local tasks and study sessions are not affected. No live account-switch test has been completed; live sync remains unverified.
