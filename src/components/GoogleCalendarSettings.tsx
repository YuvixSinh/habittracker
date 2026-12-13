import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import "../styles/googleCalendarSettings.css";

type GoogleAuthStatus = {
  connected: boolean;
  expiresAt: number | null;
  needsReconnect: boolean;
  notice?: string;
};
const clientId = import.meta.env.VITE_GOOGLE_CALENDAR_CLIENT_ID?.trim() ?? "";

/** Connects Google Calendar for the Planner's manual event sync. */
export function GoogleCalendarSettings() {
  const desktopAvailable = isTauri();
  const [status, setStatus] = useState<GoogleAuthStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState("");
  const [busyAction, setBusyAction] = useState<"connect" | "disconnect" | "reconnect" | null>(null);
  const busy = busyAction !== null;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError("");
    if (!desktopAvailable) {
      setStatus(null);
      setStatusError("Google Calendar connection status is available in the Windows desktop app.");
      setStatusLoading(false);
      return;
    }
    try {
      const next = await invoke<GoogleAuthStatus>("google_calendar_auth_status");
      setStatus(next);
      setNotice(next.notice ?? "");
    } catch {
      setStatus(null);
      setStatusError("Could not check Google Calendar sign-in status. Retry the status check.");
    } finally {
      setStatusLoading(false);
    }
  }, [desktopAvailable]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  async function connect() {
    if (!clientId || busy || statusLoading || statusError || !status || !desktopAvailable) return;
    setBusyAction("connect");
    setError("");
    setNotice("");
    try {
      const next = await invoke<GoogleAuthStatus>("google_calendar_connect", { clientId });
      setStatus(next);
      setNotice(next.notice ?? "");
    } catch (cause) {
      setError(typeof cause === "string" ? cause : "Could not connect to Google Calendar.");
    } finally {
      setBusyAction(null);
    }
  }

  async function disconnect() {
    if (busy || statusLoading || statusError || !status || !desktopAvailable) return;
    setBusyAction("disconnect");
    setError("");
    setNotice("");
    try {
      const result = await invoke<GoogleAuthStatus>("google_calendar_disconnect");
      setStatus(result);
      setNotice(result.notice ?? "");
    } catch (cause) {
      setError(typeof cause === "string" ? cause : "Could not disconnect Google Calendar.");
    } finally {
      setBusyAction(null);
    }
  }

  async function reconnect() {
    if (!clientId || busy || statusLoading || statusError || !status || !desktopAvailable) return;
    setBusyAction("reconnect");
    setError("");
    setNotice("");
    try {
      const next = await invoke<GoogleAuthStatus>("google_calendar_connect", { clientId });
      setStatus(next);
      setNotice(next.notice ?? "Google Calendar permissions updated.");
    } catch (cause) {
      setError(
        typeof cause === "string" ? cause : "Could not refresh Google Calendar permissions.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section className="panel google-calendar-settings" aria-labelledby="google-calendar-title">
      <div className="google-calendar-heading">
        <div>
          <p className="eyebrow">CALENDAR CONNECTION</p>
          <h2 id="google-calendar-title">Google Calendar</h2>
        </div>
        <span
          className={`google-calendar-status ${status?.connected && !status.needsReconnect ? "is-connected" : ""}`}
          role="status"
        >
          {statusLoading
            ? "Checking…"
            : statusError
              ? "Status unavailable"
              : status?.needsReconnect
                ? "Reconnect required"
                : status?.connected
                  ? "Connected"
                  : "Not connected"}
        </span>
      </div>
      <p className="google-calendar-copy">
        {!clientId
          ? "Google sign-in is not configured for this build. Add a Google Desktop OAuth client ID to enable Calendar and Google Tasks sync. Study sessions remain local."
          : statusLoading
            ? "Checking your Google account sign-in status…"
            : statusError
              ? desktopAvailable
                ? "We couldn’t confirm whether Google is connected. Retry the status check below."
                : statusError
              : status?.needsReconnect
                ? "Your Google sign-in expired. Reconnect to resume calendar and task sync."
                : status?.connected
                  ? "Primary calendar events appear read-only in Planner. Events you create and timed task blocks sync to the dedicated Daymark calendar. Google task groups, details, due dates, and completion sync with Google Tasks. Study sessions stay local."
                  : "Connect your Google account to show primary calendar events in Planner and manage task groups and tasks in sync with Google Tasks."}
      </p>
      <p className="google-calendar-copy">
        Daymark reads events from your primary calendar and keeps app-created events on a separate
        Daymark calendar. It never edits events in your primary calendar.
      </p>
      <div className="google-calendar-actions">
        <button
          className="secondary-button"
          type="button"
          disabled={
            !clientId ||
            busy ||
            statusLoading ||
            Boolean(statusError) ||
            !status ||
            !desktopAvailable
          }
          onClick={() =>
            void (status?.connected && !status.needsReconnect ? disconnect() : connect())
          }
          aria-describedby="google-calendar-requirement"
        >
          {statusLoading
            ? "Checking status…"
            : statusError
              ? "Status unavailable"
              : busyAction
                ? busyAction === "disconnect"
                  ? "Disconnecting…"
                  : busyAction === "reconnect"
                    ? "Refreshing permissions…"
                    : "Connecting…"
                : status?.needsReconnect
                  ? "Reconnect Google Calendar"
                  : status?.connected
                    ? "Disconnect Google Calendar"
                    : "Connect Google Calendar"}
        </button>
        {status?.connected && !status.needsReconnect && (
          <button
            className="secondary-button"
            type="button"
            disabled={
              busy || statusLoading || Boolean(statusError) || !clientId || !desktopAvailable
            }
            onClick={() => void reconnect()}
          >
            {busyAction === "reconnect" ? "Refreshing permissions…" : "Refresh permissions"}
          </button>
        )}
      </div>
      {statusError && desktopAvailable && (
        <div className="google-calendar-status-error">
          <p className="error-message" role="alert">
            {statusError}
          </p>
          <button
            className="secondary-button"
            type="button"
            disabled={statusLoading || busy}
            onClick={() => void refreshStatus()}
          >
            {statusLoading ? "Checking…" : "Retry status check"}
          </button>
        </div>
      )}
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {(notice || status?.notice) && (
        <p className="google-calendar-notice" role="status">
          {notice || status?.notice}
        </p>
      )}
      <small id="google-calendar-requirement" className="google-calendar-requirement">
        {!clientId ? (
          <>
            Setup required: enable the Google Calendar API and Google Tasks API, then create a
            Desktop app OAuth client in Google Cloud. Configure its public ID as{" "}
            <code>VITE_GOOGLE_CALENDAR_CLIENT_ID</code>. A Desktop-client secret is optional; if
            Google requires it, Daymark can read a local compatibility value during the native
            build. It is embedded in the executable and is not confidential.
          </>
        ) : (
          <>
            Sign-in opens in your system browser. Tokens are stored in Windows Credential Manager.
            Use “Refresh permissions” once to allow Daymark to read events from your primary
            calendar. New task groups and tasks are saved to Google Tasks; dated tasks appear on the
            Planner calendar. Optional start and end times add a matching event to the Daymark
            calendar. Study sessions remain local.
          </>
        )}
      </small>
    </section>
  );
}
