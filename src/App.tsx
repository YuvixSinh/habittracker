import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Settings,
  SunMoon,
} from "lucide-react";
import { useEffect, useState } from "react";

type Page = "today" | "settings";
type Theme = "dark" | "light" | "system";

export default function App() {
  const [page, setPage] = useState<Page>("today");
  const [theme, setTheme] = useState<Theme>("dark");
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const now = new Date();
  const today = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(selectedDate);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const shiftDate = (amount: number) => {
    setSelectedDate((date) => {
      const next = new Date(date);
      next.setDate(next.getDate() + amount);
      return next;
    });
  };

  return (
    <div className="app" data-theme={theme}>
      <aside className="rail" aria-label="Main navigation">
        <div className="brand-mark" aria-hidden="true">
          D
        </div>
        <nav className="nav-list">
          <button
            className={`nav-button ${page === "today" ? "active" : ""}`}
            onClick={() => setPage("today")}
            aria-current={page === "today" ? "page" : undefined}
          >
            <CalendarDays size={19} />
            <span>Today</span>
          </button>
          <button
            className={`nav-button ${page === "settings" ? "active" : ""}`}
            onClick={() => setPage("settings")}
            aria-current={page === "settings" ? "page" : undefined}
          >
            <Settings size={19} />
            <span>Settings</span>
          </button>
        </nav>
        <div className="rail-bottom">
          <SunMoon size={18} aria-hidden="true" />
          <span>Private on this device</span>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <p className="eyebrow">DAYMARK</p>
            <h1>{page === "today" ? "Today" : "Settings"}</h1>
          </div>
          <div className="date-controls" aria-label="Date navigation">
            <button className="icon-button" onClick={() => shiftDate(-1)} aria-label="Previous day">
              <ChevronLeft size={18} />
            </button>
            <span>{today}</span>
            <button className="icon-button" onClick={() => shiftDate(1)} aria-label="Next day">
              <ChevronRight size={18} />
            </button>
          </div>
        </header>

        {page === "today" ? (
          <div className="content-grid">
            <section className="welcome panel">
              <div>
                <p className="eyebrow">A GENTLE CHECK-IN</p>
                <h2>Make today count, in your own way.</h2>
                <p>Small steps are still progress. Your notes stay on this computer.</p>
              </div>
              <div className="day-count">
                <strong>{now.getDate()}</strong>
                <span>{new Intl.DateTimeFormat(undefined, { month: "short" }).format(now)}</span>
              </div>
            </section>
            <section className="panel feature-card">
              <div className="section-heading">
                <div>
                  <span className="section-icon">
                    <Check size={17} />
                  </span>
                  <h2>Today’s habits</h2>
                </div>
                <button className="text-button">View habits</button>
              </div>
              <p className="empty-copy">
                Your habit list will appear here. Start with one small thing you want to do today.
              </p>
              <button className="primary-button" disabled>
                Add your first habit
              </button>
            </section>
            <section className="panel feature-card">
              <div className="section-heading">
                <div>
                  <span className="section-icon mood">
                    <Heart size={17} />
                  </span>
                  <h2>Mood and energy</h2>
                </div>
                <button className="text-button">See trends</button>
              </div>
              <p className="empty-copy">
                Check in whenever it feels useful. There’s no need to fill every hour.
              </p>
              <button className="secondary-button" disabled>
                Log a check-in
              </button>
            </section>
            <section className="panel feature-card journal-card">
              <div className="section-heading">
                <div>
                  <span className="section-icon journal">✎</span>
                  <h2>Journal</h2>
                </div>
                <button className="text-button">Open journal</button>
              </div>
              <p className="empty-copy">A few words can help you notice what mattered today.</p>
              <button className="secondary-button" disabled>
                Write today’s entry
              </button>
            </section>
          </div>
        ) : (
          <section className="panel settings-panel">
            <p className="eyebrow">PERSONALISE YOUR SPACE</p>
            <h2>Appearance</h2>
            <p>Choose how Daymark looks on this device.</p>
            <div className="theme-options" role="group" aria-label="Choose appearance">
              {(["dark", "light", "system"] as const).map((option) => (
                <button
                  key={option}
                  className={`theme-option ${theme === option ? "selected" : ""}`}
                  onClick={() => setTheme(option)}
                  aria-pressed={theme === option}
                >
                  {option[0].toUpperCase() + option.slice(1)}
                </button>
              ))}
            </div>
            <p className="settings-note">
              Your data is stored locally in this app. Settings persistence will be connected in a
              later phase.
            </p>
          </section>
        )}
        <footer>Take what helps. Leave the rest.</footer>
      </main>
    </div>
  );
}
