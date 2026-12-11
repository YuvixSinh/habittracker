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
  const [status, setStatus] = useState<GoogleAuthStatus>({
    connected: false,
    expiresAt: null,
    needsReconnect: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refreshStatus = useCallback(async () => {
    if (!isTauri()) return;
    try {
      const next = await invoke<GoogleAuthStatus>("google_calendar_auth_status");
      setStatus(next);
      setNotice(next.notice ?? "");
    } catch {
      setStatus({ connected: false, expiresAt: null, needsReconnect: false });
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  async function connect() {
    if (!clientId || busy || !isTauri()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setStatus(await invoke<GoogleAuthStatus>("google_calendar_connect", { clientId }));
    } catch (cause) {
      setError(typeof cause === "string" ? cause : "Could not connect to Google Calendar.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (busy || !isTauri()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await invoke<GoogleAuthStatus>("google_calendar_disconnect");
      setStatus(result);
      setNotice(result.notice ?? "");
    } catch (cause) {
      setError(typeof cause === "string" ? cause : "Could not disconnect Google Calendar.");
    } finally {
      setBusy(false);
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
          className={`google-calendar-status ${status.connected && !status.needsReconnect ? "is-connected" : ""}`}
          role="status"
        >
          {status.needsReconnect
            ? "Reconnect required"
            : status.connected
              ? "Connected"
              : "Not connected"}
        </span>
      </div>
      <p className="google-calendar-copy">
        {!clientId
          ? "Google sign-in is not configured for this build. Add a Google OAuth desktop client ID to enable event sync from the Planner. Tasks and study sessions stay local."
          : status.needsReconnect
            ? "Your Google sign-in expired. Reconnect to sync events from the Planner. Tasks and study sessions stay local."
            : status.connected
              ? "Your Google account is connected securely. Import events and send events you create from the Planner. Tasks and study sessions stay local."
              : "Connect your Google account to import events and send events you create from the Planner. Tasks and study sessions stay local."}
      </p>
      <button
        className="secondary-button"
        type="button"
        disabled={!clientId || busy || !isTauri()}
        onClick={() => void (status.connected && !status.needsReconnect ? disconnect() : connect())}
        aria-describedby="google-calendar-requirement"
      >
        {busy
          ? "Connecting…"
          : status.needsReconnect
            ? "Reconnect Google Calendar"
            : status.connected
              ? "Disconnect Google Calendar"
              : "Connect Google Calendar"}
      </button>
      {error && (
        <p className="error-message" role="alert">
          {error}
        </p>
      )}
      {(notice || status.notice) && (
        <p className="google-calendar-notice" role="status">
          {notice || status.notice}
        </p>
      )}
      <small id="google-calendar-requirement" className="google-calendar-requirement">
        {!clientId ? (
          <>
            Setup required: enable the Google Calendar API and create a Desktop app OAuth client in
            Google Cloud. Configure its public ID as <code>VITE_GOOGLE_CALENDAR_CLIENT_ID</code>.
            The app must never include a client secret.
          </>
        ) : (
          <>
            Sign-in opens in your system browser. Tokens are stored in Windows Credential Manager.
            Sync calendar events from the Planner; tasks and study sessions remain local.
          </>
        )}
      </small>
    </section>
  );
}
