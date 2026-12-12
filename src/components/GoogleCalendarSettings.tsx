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
  const [busyAction, setBusyAction] = useState<"connect" | "disconnect" | null>(null);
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
      setStatus(await invoke<GoogleAuthStatus>("google_calendar_connect", { clientId }));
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
                ? "Your Google sign-in expired. Reconnect to sync Calendar events, timed Daymark tasks, and Google Tasks completion."
                : status?.connected
                  ? "Your Google account is connected securely. Calendar events and timed Daymark tasks sync to the dedicated calendar; Google Tasks completion changes sync back."
                  : "Connect your Google account to import calendar events and Google Tasks. Timed Daymark tasks can be sent to your dedicated calendar."}
      </p>
      <p className="google-calendar-copy">
        To find its calendar, Daymark checks IDs, names, and descriptions in your Google Calendar
        list, requesting only those fields and the page token. It reads event details only from
        Daymark and never changes your other calendars.
      </p>
      <button
        className="secondary-button"
        type="button"
        disabled={
          !clientId || busy || statusLoading || Boolean(statusError) || !status || !desktopAvailable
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
                : "Connecting…"
              : status?.needsReconnect
                ? "Reconnect Google Calendar"
                : status?.connected
                  ? "Disconnect Google Calendar"
                  : "Connect Google Calendar"}
      </button>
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
            Sync calendar events and timed Daymark tasks from the Planner. Google Tasks appear in
            the Planner and their completion status syncs; study sessions remain local.
          </>
        )}
      </small>
    </section>
  );
}
