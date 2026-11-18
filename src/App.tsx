import { CalendarDays, Check, ChevronLeft, ChevronRight, Settings, SunMoon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { habitsApi } from "./api/habits";
import { formatLocalDate } from "./domain/dates";
import { completionSummary, isHabitComplete } from "./domain/habitCompletion";
import type { Habit, HabitEntry, HabitInput } from "./types/models";

type Page = "today" | "habits" | "settings";
type Theme = "dark" | "light" | "system";
const emptyInput: HabitInput = { name: "", target: null, unit: null, color: "#EFB366" };

export default function App() {
  const [page, setPage] = useState<Page>("today");
  const [theme, setTheme] = useState<Theme>("dark");
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [habits, setHabits] = useState<Habit[]>([]);
  const [entries, setEntries] = useState<HabitEntry[]>([]);
  const [editing, setEditing] = useState<Habit | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<HabitInput>(emptyInput);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const date = formatLocalDate(selectedDate);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [nextHabits, nextEntries] = await Promise.all([
        habitsApi.list(),
        habitsApi.entries(date, date),
      ]);
      setHabits(nextHabits);
      setEntries(nextEntries);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  }, [date]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const entryFor = (habitId: string) => entries.find((entry) => entry.habitId === habitId);
  const summary = useMemo(
    () =>
      completionSummary(
        habits.map((habit) => {
          const entry = entries.find((item) => item.habitId === habit.id);
          return {
            target: habit.target,
            completed: entry?.completed ?? false,
            value: entry?.value ?? null,
          };
        }),
      ),
    [habits, entries],
  );
  function openForm(habit?: Habit) {
    setFormOpen(true);
    setEditing(habit ?? null);
    setForm(
      habit
        ? { name: habit.name, target: habit.target, unit: habit.unit, color: habit.color }
        : emptyInput,
    );
    setError("");
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    try {
      if (editing) await habitsApi.update(editing.id, form);
      else await habitsApi.create(form);
      setEditing(null);
      setFormOpen(false);
      setForm(emptyInput);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  async function save(habit: Habit, completed: boolean, value: number | null) {
    try {
      await habitsApi.saveToday(habit.id, date, completed, value);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  async function remove(habit: Habit) {
    if (!window.confirm(`Delete “${habit.name}” and its history?`)) return;
    try {
      await habitsApi.remove(habit.id);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(selectedDate);
  return (
    <div className="app" data-theme={theme}>
      <aside className="rail" aria-label="Main navigation">
        <div className="brand-mark" aria-hidden="true">
          D
        </div>
        <nav className="nav-list">
          {(
            [
              ["today", "Today", CalendarDays],
              ["habits", "Habits", Check],
              ["settings", "Settings", Settings],
            ] as const
          ).map(([key, label, icon]) => (
            <button
              key={key}
              className={`nav-button ${page === key ? "active" : ""}`}
              onClick={() => setPage(key)}
              aria-current={page === key ? "page" : undefined}
            >
              {(() => {
                const Icon = icon;
                return <Icon size={19} />;
              })()}
              <span>{label}</span>
            </button>
          ))}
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
            <h1>{page === "today" ? "Today" : page === "habits" ? "Habits" : "Settings"}</h1>
          </div>
          {page !== "settings" && (
            <div className="date-controls" aria-label="Date navigation">
              <button
                className="icon-button"
                onClick={() =>
                  setSelectedDate((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1))
                }
                aria-label="Previous day"
              >
                <ChevronLeft size={18} />
              </button>
              <span>{dateLabel}</span>
              <button
                className="icon-button"
                onClick={() =>
                  setSelectedDate((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1))
                }
                aria-label="Next day"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </header>
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {page === "settings" ? (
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
              Your habits are stored in a local SQLite database on this computer.
            </p>
          </section>
        ) : (
          <>
            {page === "today" && (
              <section className="welcome panel">
                <div>
                  <p className="eyebrow">YOUR DAILY PROGRESS</p>
                  <h2>
                    {summary.completed} of {summary.total} habits complete
                  </h2>
                  <p>
                    {summary.percentage}% completed for {dateLabel}.
                  </p>
                </div>
                <div className="day-count">
                  <strong>{summary.percentage}%</strong>
                  <span>complete</span>
                </div>
              </section>
            )}
            <section className="panel habit-panel">
              <div className="section-heading">
                <div>
                  <span className="section-icon">
                    <Check size={17} />
                  </span>
                  <h2>{page === "today" ? "Today’s habits" : "Your habits"}</h2>
                </div>
                <button className="primary-button" onClick={() => openForm()}>
                  Add habit
                </button>
              </div>
              {loading ? (
                <p className="empty-copy">Loading your local habits…</p>
              ) : habits.length === 0 ? (
                <p className="empty-copy">
                  No habits yet. Add one small thing you want to do today.
                </p>
              ) : (
                <div className="habit-list">
                  {habits.map((habit) => {
                    const entry = entryFor(habit.id);
                    const done = isHabitComplete({
                      target: habit.target,
                      completed: entry?.completed ?? false,
                      value: entry?.value ?? null,
                    });
                    return (
                      <article className="habit-row" key={habit.id}>
                        {page === "today" &&
                          (habit.target === null ? (
                            <label className="check-line">
                              <input
                                type="checkbox"
                                checked={done}
                                onChange={(event) => void save(habit, event.target.checked, null)}
                              />
                              <span className="habit-color" style={{ background: habit.color }} />
                              {habit.name}
                            </label>
                          ) : (
                            <label className="numeric-line">
                              <span className="habit-color" style={{ background: habit.color }} />
                              <span>
                                {habit.name}
                                {habit.unit ? ` (${habit.unit})` : ""}
                              </span>
                              <input
                                aria-label={`${habit.name} value`}
                                type="number"
                                min="0"
                                step="any"
                                value={entry?.value ?? ""}
                                placeholder={`Target ${habit.target}`}
                                onChange={(event) => {
                                  const value =
                                    event.target.value === "" ? null : Number(event.target.value);
                                  if (value === null || Number.isFinite(value))
                                    void save(habit, false, value);
                                }}
                              />
                            </label>
                          ))}
                        {page === "habits" && (
                          <>
                            <span className="habit-color" style={{ background: habit.color }} />
                            <div className="habit-info">
                              <strong>{habit.name}</strong>
                              <span>
                                {habit.target === null
                                  ? "Checkbox habit"
                                  : `Target: ${habit.target}${habit.unit ? ` ${habit.unit}` : ""}`}
                              </span>
                            </div>
                            <button className="secondary-button" onClick={() => openForm(habit)}>
                              Edit
                            </button>
                            <button className="secondary-button" onClick={() => void remove(habit)}>
                              Delete
                            </button>
                          </>
                        )}
                        {page === "today" && (
                          <span className={`completion-tag ${done ? "done" : ""}`}>
                            {done
                              ? "Complete"
                              : habit.target === null
                                ? "Not done"
                                : `Target ${habit.target}`}
                          </span>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
        {formOpen && (
          <div className="modal-backdrop" role="presentation">
            <form className="habit-form panel" onSubmit={(event) => void submit(event)}>
              <h2>{editing ? "Edit habit" : "Add a habit"}</h2>
              <label>
                Habit name
                <input
                  maxLength={80}
                  required
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
              </label>
              <label>
                Type
                <select
                  value={form.target === null ? "checkbox" : "numeric"}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      target: event.target.value === "checkbox" ? null : 1,
                      unit: event.target.value === "checkbox" ? null : form.unit,
                    })
                  }
                >
                  <option value="checkbox">Checkbox</option>
                  <option value="numeric">Number with target</option>
                </select>
              </label>
              {form.target !== null && (
                <>
                  <label>
                    Target
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      value={form.target}
                      onChange={(event) => setForm({ ...form, target: Number(event.target.value) })}
                    />
                  </label>
                  <label>
                    Unit (optional)
                    <input
                      maxLength={24}
                      value={form.unit ?? ""}
                      onChange={(event) => setForm({ ...form, unit: event.target.value })}
                      placeholder="glasses, pages…"
                    />
                  </label>
                </>
              )}
              <label>
                Color
                <input
                  type="color"
                  value={form.color}
                  onChange={(event) => setForm({ ...form, color: event.target.value })}
                />
              </label>
              <div className="form-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(false);
                    setForm(emptyInput);
                  }}
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit">
                  Save habit
                </button>
              </div>
            </form>
          </div>
        )}
        <footer>Take what helps. Leave the rest.</footer>
      </main>
    </div>
  );
}
