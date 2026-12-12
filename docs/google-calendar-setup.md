# Google Calendar setup

Daymark supports event-only two-way sync with a dedicated Google Calendar named **Daymark**. Use **Sync Google Calendar** to import Google-side changes and refresh the Planner. Creating, editing, or deleting a Daymark-created Planner event while connected triggers an immediate sync that sends the change and may also import Google-side changes. If Google is unavailable, those changes remain local and are queued for a later sync. Imported Google events are read-only in Daymark and should be edited or deleted in Google Calendar, then refreshed with **Sync Google Calendar**. Tasks, study sessions, habits, mood/energy check-ins, journal entries, daily captures, and the weekly study target are not synced, and Daymark does not retrieve event data from the user's other calendars.

Google connection is unavailable in builds without a configured public OAuth Desktop client ID. No client ID is checked into this repository. The Windows release workflow accepts the GitHub Actions variable `vars.VITE_GOOGLE_CALENDAR_CLIENT_ID` to provide the public ID at build time. Live sign-in and remote sync remain unverified.

## Configure Google Cloud

1. Create or select a project in Google Cloud Console.
2. Enable the **Google Calendar API** for that project.
3. Configure the OAuth consent screen with Daymark's app name, support email, and privacy policy. Add tester accounts while the app is in testing. Google may require OAuth app verification before broader distribution.
4. Create an OAuth client with application type **Desktop app**.
5. Configure the app build with the resulting public client ID. For local development, set `VITE_GOOGLE_CALENDAR_CLIENT_ID` in `.env.local`; for a release build, provide it to the Vite/Tauri build environment. Never create, bundle, or ship an OAuth client secret. The public client ID is not a password.

Example local `.env.local` entry:

    VITE_GOOGLE_CALENDAR_CLIENT_ID=your-desktop-client-id.apps.googleusercontent.com

The desktop app opens the system browser and uses an ephemeral loopback redirect with PKCE. Required scopes:

- `https://www.googleapis.com/auth/calendar.app.created` — create a secondary Daymark calendar and manage events on app-created calendars.
- `https://www.googleapis.com/auth/calendar.calendarlist.readonly` — check calendar-list entries' IDs, names, and descriptions to locate the Daymark-marked calendar. The request asks Google to return only those fields plus the next-page token. Daymark fetches event details only from that dedicated calendar and does not change other calendars.

Tokens are stored in Windows Credential Manager. They are not placed in the Daymark SQLite database or browser storage.

## Use event sync

1. Open **Settings → Google Calendar** and connect the account.
2. Open the Planner and select **Sync Google Calendar**. The first sync creates or finds the dedicated marked Daymark calendar and imports its events.
3. Use **Add event** in the Planner to create a local event with a title and start/end times; location and details are optional. When connected, creating it triggers an immediate sync that sends it to the dedicated Google Calendar and may import Google-side changes. If a request is unavailable or fails, the event stays saved locally and can be sent on a later manual sync.
4. Use the edit or delete controls on a Daymark-created event in the selected day's event list. Changes are saved locally first. If Google is offline, the pending edit or deletion is kept for retry. A deletion remains as a local tombstone until sync confirms the Google event is absent or deleted. For an event without a saved Google ID, sync checks its deterministic local ID before clearing the tombstone, so an earlier create request with a lost response cannot be recreated after deletion. If Google has a newer or equally recent event version, Daymark keeps that version and reports the conflict instead of applying the local deletion. Imported Google events remain read-only in Daymark.
5. Use **Sync Google Calendar** to import Google-side changes/removals and send pending Daymark-created events, edits, and deletions. Repeated syncs use an incremental sync token and stable event IDs to avoid duplicate creation.

All-day events use their Google start date and exclusive end date. Recurring calendar occurrences are expanded by the Calendar API when listed.

## Disconnect or switch accounts

Disconnecting or successfully connecting another account removes the imported Google-event cache, stored calendar ID, incremental sync token, and old Google event IDs from Daymark-created rows. Disconnect attempts token revocation and then removes the saved OAuth credential; if local credential removal fails, the command reports the failure. A successful account switch replaces the credential with the newly authorized account's credential. Daymark-created events remain local and can be sent to the new account. Their `last_synced_at` timestamps remain only as local reconciliation markers so the next full sync can reattach a matching event to the same local row instead of duplicating it. This timestamp is not sent to Google and is excluded from JSON backups. Local tasks and study sessions are not affected. No live account-switch test has been completed; live sync remains unverified.
