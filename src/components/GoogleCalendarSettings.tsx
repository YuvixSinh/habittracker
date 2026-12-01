import "../styles/googleCalendarSettings.css";

/** Honest setup state until Daymark has an owner-configured Google OAuth client. */
export function GoogleCalendarSettings() {
  return (
    <section className="panel google-calendar-settings" aria-labelledby="google-calendar-title">
      <div className="google-calendar-heading">
        <div>
          <p className="eyebrow">CALENDAR CONNECTION</p>
          <h2 id="google-calendar-title">Google Calendar</h2>
        </div>
        <span className="google-calendar-status" role="status">Not connected</span>
      </div>
      <p className="google-calendar-copy">
        Two-way sync for Daymark tasks and study sessions needs a Google OAuth desktop client ID.
        Daymark does not have one configured yet. Secure sign-in and token storage also need to be
        completed before syncing can be enabled.
      </p>
      <button className="secondary-button" type="button" disabled aria-describedby="google-calendar-requirement">
        Connect Google Calendar
      </button>
      <small id="google-calendar-requirement" className="google-calendar-requirement">
        Setup required: enable the Google Calendar API and create a Desktop app OAuth client in Google Cloud.
        Configure its public ID as <code>VITE_GOOGLE_CALENDAR_CLIENT_ID</code>. The app must never include a client secret.
      </small>
    </section>
  );
}
