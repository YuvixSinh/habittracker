import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  CalendarCheck2,
  Check,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  ListChecks,
  NotebookPen,
  Pencil,
  SlidersHorizontal,
  SunMoon,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "./api/backup";
import { habitsApi } from "./api/habits";
import { journalApi, validateJournalContent } from "./api/journal";
import { type MoodInput, moodApi } from "./api/mood";
import { BackupRestorePanel } from "./components/BackupRestorePanel";
import { MonthlyDashboard } from "./components/MonthlyDashboard";
import {
  formatLocalDate,
  msUntilNextLocalDay,
  parseLocalDate,
  shiftLocalDate,
} from "./domain/dates";
import { completionSummary, isHabitComplete, numericHabitProgress } from "./domain/habitCompletion";
import {
  appendJournalLine,
  flushJournalBeforeClose,
  journalWordCount,
  shouldPersistJournalContent,
} from "./domain/journal";
import { getMonthDates } from "./domain/monthlyDashboard";
import { moodAverages } from "./domain/mood";
import type { Habit, HabitEntry, HabitInput, JournalEntry, MoodEntry } from "./types/models";

type Page = "dashboard" | "today" | "habits" | "journal" | "settings";
type Theme = "dark" | "light" | "system";
type WelcomeStage = "name" | "greeting" | "main";
const THEME_STORAGE_KEY = "daymark.theme";
const USER_NAME_STORAGE_KEY = "daymark.name";
function loadWelcomeState(): { name: string; stage: WelcomeStage } {
  try {
    const name = window.localStorage.getItem(USER_NAME_STORAGE_KEY)?.trim() ?? "";
    return name ? { name, stage: "greeting" } : { name: "", stage: "name" };
  } catch {
    return { name: "", stage: "name" };
  }
}
function loadTheme(): Theme {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === "dark" || stored === "light" || stored === "system") return stored;
  } catch {
    // Fall back to the default theme when storage is unavailable.
  }
  return "dark";
}
/**
 * The current local day, updated at midnight. It also re-checks when the window
 * regains focus or becomes visible, because timers can fire late after sleep.
 * The returned Date only changes identity when the calendar date changes.
 */
function useToday(): Date {
  const [today, setToday] = useState(() => new Date());
  const todayKey = formatLocalDate(today);
  useEffect(() => {
    let timer: number | undefined;
    const refresh = () => {
      const now = new Date();
      if (formatLocalDate(now) !== todayKey) {
        setToday(now);
        return;
      }
      // Still the same day (e.g. the timer fired early): schedule the next check.
      // A small buffer keeps the timer from firing just before midnight.
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, msUntilNextLocalDay(now) + 1000);
    };
    timer = window.setTimeout(refresh, msUntilNextLocalDay(new Date()) + 1000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [todayKey]);
  return today;
}
const emptyInput: HabitInput = { name: "", target: null, unit: null, color: "#89A9CC" };
const HOURS = [
  "00",
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "21",
  "22",
  "23",
] as const;

export default function App() {
  const [welcome, setWelcome] = useState(loadWelcomeState);
  const [nameDraft, setNameDraft] = useState("");
  const [page, setPage] = useState<Page>("dashboard");
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [habits, setHabits] = useState<Habit[]>([]);
  const [entries, setEntries] = useState<HabitEntry[]>([]);
  const [monthEntries, setMonthEntries] = useState<HabitEntry[]>([]);
  const [moodEntries, setMoodEntries] = useState<MoodEntry[]>([]);
  const [homeMoodEntries, setHomeMoodEntries] = useState<MoodEntry[]>([]);
  const [moodHour, setMoodHour] = useState<number | null>(null);
  const [moodDraft, setMoodDraft] = useState<MoodInput | null>(null);
  const [quickJournalText, setQuickJournalText] = useState("");
  const [quickJournalStatus, setQuickJournalStatus] = useState("");
  const [journalEntry, setJournalEntry] = useState<JournalEntry | null>(null);
  const [journalContent, setJournalContent] = useState("");
  const [journalLoadedDate, setJournalLoadedDate] = useState("");
  const [journalDirty, setJournalDirty] = useState(false);
  const [journalStatus, setJournalStatus] = useState<"saved" | "saving" | "unsaved">("saved");
  const [journalClosePending, setJournalClosePending] = useState(false);
  const journalRevision = useRef(0);
  const journalWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const quickJournalWrite = useRef<Promise<boolean> | null>(null);
  const journalCloseAttempt = useRef(false);
  const journalDraftForClose = useRef({
    content: "",
    date: "",
    revision: 0,
    dirty: false,
    saving: false,
  });
  const persistJournalRef = useRef<
    ((content: string, targetDate: string, revision?: number) => Promise<boolean>) | null
  >(null);
  const [editing, setEditing] = useState<Habit | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<Habit | null>(null);
  const [deletingHabit, setDeletingHabit] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [closingModal, setClosingModal] = useState<"habit" | "mood" | null>(null);
  const [form, setForm] = useState<HabitInput>(emptyInput);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const modalCloseTimer = useRef<number | null>(null);
  const date = formatLocalDate(selectedDate);
  const monthYear = selectedDate.getFullYear();
  const monthIndex = selectedDate.getMonth();
  const today = useToday();
  const todayDate = formatLocalDate(today);
  const reloadMonth = useCallback(async () => {
    const firstDate = `${String(monthYear).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-01`;
    const monthDates = getMonthDates(monthYear, monthIndex);
    const lastDate = monthDates[monthDates.length - 1];
    if (!lastDate) return;
    try {
      setMonthEntries(await habitsApi.entries(firstDate, lastDate));
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [monthYear, monthIndex]);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const [nextHabits, nextEntries, nextMoodEntries, nextJournalEntry] = await Promise.all([
        habitsApi.list(),
        habitsApi.entries(date, date),
        moodApi.list(date),
        journalApi.get(date),
      ]);
      setHabits(nextHabits);
      setEntries(nextEntries);
      setMoodEntries(nextMoodEntries);
      setJournalEntry(nextJournalEntry);
      journalRevision.current += 1;
      setJournalContent(nextJournalEntry?.content ?? "");
      setJournalLoadedDate(date);
      setJournalDirty(false);
      setJournalStatus("saved");
      setError("");
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }, [date]);
  // Refresh habits and the selected day's entries without touching the journal
  // draft, so habit changes never discard unsaved journal text.
  const reloadHabits = useCallback(async () => {
    try {
      const [nextHabits, nextEntries] = await Promise.all([
        habitsApi.list(),
        habitsApi.entries(date, date),
      ]);
      setHabits(nextHabits);
      setEntries(nextEntries);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [date]);
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    void reloadMonth();
  }, [reloadMonth]);
  useEffect(() => {
    void moodApi
      .list(todayDate)
      .then(setHomeMoodEntries)
      .catch((reason) => setError(errorMessage(reason)));
  }, [todayDate]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Storage can be unavailable; the theme still applies for this session.
    }
  }, [theme]);
  useEffect(() => {
    if (welcome.stage !== "greeting") return;
    const timer = window.setTimeout(() => {
      setWelcome((current) =>
        current.stage === "greeting" ? { ...current, stage: "main" } : current,
      );
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [welcome.stage]);
  useEffect(() => {
    if (!deleteConfirmation || deletingHabit) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDeleteConfirmation(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [deleteConfirmation, deletingHabit]);
  useEffect(
    () => () => {
      if (modalCloseTimer.current !== null) window.clearTimeout(modalCloseTimer.current);
    },
    [],
  );
  const persistJournal = useCallback(
    (content: string, targetDate: string, revision = journalRevision.current): Promise<boolean> => {
      const write = journalWriteQueue.current.then(async () => {
        if (revision !== journalRevision.current) return false;
        validateJournalContent(content);
        if (targetDate === date) setJournalStatus("saving");
        let savedEntry: JournalEntry | null = null;
        if (shouldPersistJournalContent(content)) {
          savedEntry = await journalApi.save(targetDate, content);
        } else {
          await journalApi.remove(targetDate);
        }
        if (targetDate === date) {
          setJournalEntry(savedEntry);
          if (revision !== journalRevision.current) {
            setJournalStatus("unsaved");
            return false;
          }
          setJournalDirty(false);
          setJournalStatus("saved");
        }
        return true;
      });
      journalWriteQueue.current = write.then(
        () => undefined,
        () => undefined,
      );
      return write.catch((reason) => {
        setError(errorMessage(reason));
        if (targetDate === date && revision === journalRevision.current)
          setJournalStatus("unsaved");
        return false;
      });
    },
    [date],
  );
  persistJournalRef.current = persistJournal;
  journalDraftForClose.current = {
    content: journalContent,
    date: journalLoadedDate,
    revision: journalRevision.current,
    dirty: journalDirty,
    saving: journalStatus === "saving",
  };
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    const appWindow = getCurrentWindow();
    void appWindow
      .onCloseRequested(async (event) => {
        const currentDraft = journalDraftForClose.current;
        const pendingQuickWrite = quickJournalWrite.current;
        if (!currentDraft.dirty && !currentDraft.saving && !pendingQuickWrite) return;

        event.preventDefault();
        if (journalCloseAttempt.current) return;
        journalCloseAttempt.current = true;
        setJournalClosePending(true);

        const quickSaved = pendingQuickWrite ? await pendingQuickWrite : true;
        const saved =
          quickSaved &&
          (await flushJournalBeforeClose(
            async () => journalWriteQueue.current,
            () => journalDraftForClose.current,
            async (draft) => {
              const persist = persistJournalRef.current;
              return persist ? persist(draft.content, draft.date, draft.revision) : false;
            },
          ));

        if (!saved) {
          setJournalClosePending(false);
          setJournalStatus("unsaved");
          setError(
            "Daymark is still open because your journal changes could not be saved. Try Save again.",
          );
          journalCloseAttempt.current = false;
          return;
        }

        try {
          // `destroy` closes without emitting another close-request event. The
          // current close request is already prevented while its journal writes
          // are flushed, so this is the final close after persistence succeeds.
          await appWindow.destroy();
        } catch (reason) {
          setJournalClosePending(false);
          setError(errorMessage(reason));
          journalCloseAttempt.current = false;
        }
      })
      .then((removeListener) => {
        if (disposed) removeListener();
        else unlisten = removeListener;
      })
      .catch((reason: unknown) => {
        setError(errorMessage(reason));
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);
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
    if (modalCloseTimer.current !== null) window.clearTimeout(modalCloseTimer.current);
    setClosingModal(null);
    setFormOpen(true);
    setEditing(habit ?? null);
    setForm(
      habit
        ? { name: habit.name, target: habit.target, unit: habit.unit, color: habit.color }
        : emptyInput,
    );
    setError("");
  }
  function saveUserName(event: React.FormEvent) {
    event.preventDefault();
    const name = nameDraft.trim();
    if (!name) return;
    try {
      window.localStorage.setItem(USER_NAME_STORAGE_KEY, name);
    } catch {
      // Keep the name for this session even if browser storage is unavailable.
    }
    setWelcome({ name, stage: "greeting" });
  }
  function changeUserName() {
    setNameDraft(welcome.name);
    setWelcome({ name: welcome.name, stage: "name" });
  }
  function afterModalExit(action: () => void) {
    const finish = () => {
      modalCloseTimer.current = null;
      action();
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    modalCloseTimer.current = window.setTimeout(finish, 160);
  }
  function closeHabitForm() {
    if (closingModal === "habit") return;
    setClosingModal("habit");
    afterModalExit(() => {
      setFormOpen(false);
      setEditing(null);
      setForm(emptyInput);
      setClosingModal(null);
    });
  }
  function closeMoodForm() {
    if (closingModal === "mood") return;
    setClosingModal("mood");
    afterModalExit(() => {
      setMoodHour(null);
      setMoodDraft(null);
      setClosingModal(null);
    });
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    try {
      if (editing) await habitsApi.update(editing.id, form);
      else await habitsApi.create(form);
      closeHabitForm();
      await reloadHabits();
      await reloadMonth();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function saveForDate(
    habit: Pick<Habit, "id" | "target">,
    targetDate: string,
    completed: boolean,
    value: number | null,
  ) {
    try {
      if (habit.target !== null && value === null)
        await habitsApi.deleteEntry(habit.id, targetDate);
      else await habitsApi.saveToday(habit.id, targetDate, completed, value);
      await reloadMonth();
      if (targetDate === date) await reloadHabits();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function save(habit: Habit, completed: boolean, value: number | null) {
    await saveForDate(habit, date, completed, value);
  }
  async function remove(habit: Habit) {
    setDeleteConfirmation(habit);
  }
  async function confirmRemove() {
    if (!deleteConfirmation || deletingHabit) return;
    const habit = deleteConfirmation;
    setDeletingHabit(true);
    try {
      await habitsApi.remove(habit.id);
      setDeleteConfirmation(null);
      if (editing?.id === habit.id) {
        closeHabitForm();
      }
      await reloadHabits();
      await reloadMonth();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setDeletingHabit(false);
    }
  }
  async function reloadMoodForDate(targetDate: string) {
    const nextEntries = await moodApi.list(targetDate);
    if (targetDate === date) setMoodEntries(nextEntries);
    if (targetDate === todayDate) setHomeMoodEntries(nextEntries);
  }
  function openMoodHour(targetDate: string, hour: number, sourceEntries: MoodEntry[]) {
    if (modalCloseTimer.current !== null) window.clearTimeout(modalCloseTimer.current);
    setClosingModal(null);
    const entry = sourceEntries.find((item) => item.hour === hour);
    setMoodHour(hour);
    setMoodDraft({
      date: targetDate,
      hour,
      mood: entry?.mood ?? 5,
      energy: entry?.energy ?? 5,
      note: entry?.note ?? null,
    });
  }
  async function saveMood(event: React.FormEvent) {
    event.preventDefault();
    if (!moodDraft) return;
    try {
      const targetDate = moodDraft.date;
      await moodApi.save(moodDraft);
      closeMoodForm();
      await reloadMoodForDate(targetDate);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function clearMood() {
    if (moodHour === null || !moodDraft) return;
    try {
      const targetDate = moodDraft.date;
      await moodApi.remove(targetDate, moodHour);
      closeMoodForm();
      await reloadMoodForDate(targetDate);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  function changeJournalContent(content: string) {
    try {
      validateJournalContent(content);
    } catch (reason) {
      setError(errorMessage(reason));
      return;
    }
    journalRevision.current += 1;
    setJournalContent(content);
    setJournalDirty(true);
    setJournalStatus("unsaved");
  }
  async function saveQuickJournal(event: React.FormEvent) {
    event.preventDefault();
    const addition = quickJournalText.trim();
    if (!addition || journalClosePending || quickJournalWrite.current) return;
    setQuickJournalStatus("Saving…");
    const revision = ++journalRevision.current;
    const write = (async () => {
      try {
        const existingContent =
          journalDirty && journalLoadedDate === todayDate
            ? journalContent
            : ((await journalApi.get(todayDate))?.content ?? "");
        const nextContent = appendJournalLine(existingContent, addition);
        validateJournalContent(nextContent);
        const save = journalWriteQueue.current.then(() => journalApi.save(todayDate, nextContent));
        journalWriteQueue.current = save.then(
          () => undefined,
          () => undefined,
        );
        const saved = await save;
        if (date === todayDate) {
          setJournalEntry(saved);
          setJournalContent(saved.content);
          journalRevision.current = revision;
          setJournalLoadedDate(todayDate);
          setJournalDirty(false);
          setJournalStatus("saved");
        }
        setQuickJournalText("");
        setQuickJournalStatus("Saved locally");
        return true;
      } catch (reason) {
        setQuickJournalStatus("Couldn't save");
        setError(errorMessage(reason));
        return false;
      }
    })();
    quickJournalWrite.current = write;
    await write;
    if (quickJournalWrite.current === write) quickJournalWrite.current = null;
  }
  /** Save a dirty journal draft before its page or selected date changes. */
  async function flushJournalForDateChange(): Promise<boolean> {
    if (journalDirty && journalLoadedDate === date) {
      return persistJournal(journalContent, date);
    }
    return true;
  }
  async function changePage(nextPage: Page) {
    if (nextPage === page) return;
    if ((page === "today" || page === "journal") && !(await flushJournalForDateChange())) return;
    setPage(nextPage);
  }
  async function changeDateBy(days: number) {
    if (!(await flushJournalForDateChange())) return;
    setSelectedDate((current) => shiftLocalDate(current, days));
  }
  async function goToDate(next: Date) {
    if (formatLocalDate(next) === date) {
      setSelectedDate(next);
      return;
    }
    if (!(await flushJournalForDateChange())) return;
    setSelectedDate(next);
  }
  const averages = moodAverages(moodEntries);
  const homeMoodAverages = moodAverages(homeMoodEntries);
  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(selectedDate);
  if (welcome.stage !== "main") {
    const greeting = welcome.stage === "greeting";
    return (
      <main className={`welcome-screen ${greeting ? "is-greeting" : "is-name"}`} data-theme={theme}>
        {greeting && (
          <>
            <svg className="welcome-wave" viewBox="0 0 600 620" preserveAspectRatio="xMaxYMax meet" aria-hidden="true">
              <defs>
                <linearGradient id="welcome-hand-fill" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#e4ca7a" />
                  <stop offset="1" stopColor="#c9a457" />
                </linearGradient>
              </defs>
              <g className="welcome-hand-art">
                <path
                  className="welcome-hand-shape"
                  d="M600 620 L405 530 C382 514 361 493 345 468 C374 444 365 416 351 389 C338 364 321 345 296 331 C279 321 262 310 245 296 L58 171 C43 160 42 140 55 128 C68 116 87 120 101 132 L225 237 C235 245 245 254 255 263 L79 115 C65 102 68 82 82 70 C96 58 115 63 128 75 L263 205 C273 214 282 223 291 231 L143 82 C131 68 135 49 150 38 C165 27 184 32 196 45 L305 185 C314 195 324 205 334 214 L232 100 C221 85 224 65 240 54 C255 43 275 49 286 65 L375 173 C390 190 407 207 423 220 C441 232 458 228 472 212 L519 163 C534 148 556 148 569 163 C582 178 578 197 564 212 L525 255 C501 279 474 296 443 307 C430 312 419 322 414 338 C405 369 407 411 416 448 C425 484 448 517 481 540 C520 560 564 550 600 510 L600 620 Z"
                />
                <path
                  className="welcome-hand-detail"
                  d="M91 146 C101 139 112 145 121 154 M111 93 C122 86 135 92 145 102 M173 61 C185 55 198 62 207 73 M267 78 C279 72 291 80 299 91 M283 365 C310 350 341 357 362 381 M312 405 C341 390 371 399 390 420 M438 277 C453 266 470 271 482 285"
                />
              </g>
            </svg>
          </>
        )}
        {greeting ? (
          <section className="welcome-card welcome-greeting-card" role="status" aria-live="polite">
            <p className="eyebrow">DAYMARK</p>
            <h1>
              Hey, <span>{welcome.name}</span>!
            </h1>
            <p>Good to see you.</p>
          </section>
        ) : (
          <form className="welcome-card welcome-name-card" onSubmit={saveUserName}>
            <p className="eyebrow">DAYMARK</p>
            <h1>What’s your name?</h1>
            <input
              autoComplete="given-name"
              autoFocus
              id="welcome-name"
              aria-label="Your name"
              maxLength={40}
              required
              value={nameDraft}
              onChange={(event) => setNameDraft(event.target.value)}
              placeholder="Your name"
            />
            <button className="primary-button" type="submit">
              Continue
            </button>
          </form>
        )}
      </main>
    );
  }
  return (
    <div
      className={`app app-entering ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}
      data-theme={theme}
    >
      <aside className="rail" aria-label="Main navigation">
        <div className="brand-mark" aria-hidden="true">
          D
        </div>
        <button
          className="sidebar-toggle"
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
        <nav className="nav-list" id="daymark-navigation">
          {(
            [
              ["dashboard", "Dashboard", "Your month and progress at a glance", LayoutDashboard],
              ["today", "Day detail", "Check in on today’s habits", CalendarCheck2],
              ["habits", "Habits", "Build and manage your routines", ListChecks],
              ["journal", "Journal", "Write and revisit daily notes", NotebookPen],
              ["settings", "Settings", "Personalise your Daymark workspace", SlidersHorizontal],
            ] as const
          ).map(([key, label, description, Icon]) => (
            <button
              key={key}
              className={`nav-button ${page === key ? "active" : ""}`}
              onClick={() => void changePage(key)}
              aria-current={page === key ? "page" : undefined}
              aria-label={label}
            >
              <Icon size={19} />
              <span className="nav-label">{label}</span>
              <span className="nav-preview" aria-hidden="true">
                <span className="nav-preview-mark">
                  <Icon size={17} />
                </span>
                <strong>{label}</strong>
                <small>{description}</small>
                <span className={`nav-preview-art nav-preview-art-${key}`}>
                  <i />
                  <i />
                  <i />
                </span>
              </span>
            </button>
          ))}
        </nav>
        <div className="rail-bottom">
          <SunMoon size={18} aria-hidden="true" />
          <span>Private on this device</span>
        </div>
      </aside>
      <main className="main-content" data-page={page} key={page}>
        {page === "dashboard" && (
          <div className="dashboard-greeting">
            <p>
              Hi, {" "}
              <button
                className="dashboard-name-button"
                type="button"
                onClick={changeUserName}
              >
                {welcome.name}
              </button>
              !
            </p>
            <small>Small steps add up.</small>
          </div>
        )}
        {page !== "dashboard" && (
          <header className="topbar">
            <div>
              <p className="eyebrow">DAYMARK</p>
              <h1>
                {page === "today"
                  ? "Day detail"
                  : page === "habits"
                    ? "Habits"
                    : page === "journal"
                      ? "Journal"
                      : "Settings"}
              </h1>
            </div>
            {(page === "today" || page === "journal") && (
              <div className="date-controls" aria-label="Date navigation">
                <button
                  className="icon-button"
                  onClick={() => void changeDateBy(-1)}
                  aria-label="Previous day"
                  disabled={journalStatus === "saving" || journalClosePending}
                >
                  <ChevronLeft size={18} />
                </button>
                <span>{dateLabel}</span>
                <button
                  className="icon-button"
                  onClick={() => void changeDateBy(1)}
                  aria-label="Next day"
                  disabled={journalStatus === "saving" || journalClosePending}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
          </header>
        )}
        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}
        {page === "settings" ? (
          <>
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
                Your habits, mood and energy check-ins, and journal entries are stored in a local
                SQLite database on this computer.
              </p>
            </section>
            <BackupRestorePanel
              onRestored={async () => {
                await reload();
                await reloadMonth();
                await reloadMoodForDate(todayDate);
              }}
            />
          </>
        ) : page === "dashboard" ? (
          habits.length === 0 ? (
            <section className="dashboard-welcome" aria-labelledby="dashboard-empty-title">
              <div className="setup-copy">
                <p className="eyebrow">YOUR WORKSPACE</p>
                <h1 id="dashboard-empty-title">Start with one small habit.</h1>
                <p>Your workspace is ready. Add a habit whenever you’re ready.</p>
                <button className="primary-button" onClick={() => openForm()}>
                  Add your first habit
                </button>
              </div>
            </section>
          ) : (
            <div className="dashboard-page-stack">
              <MonthlyDashboard
                month={selectedDate}
                today={today}
                habits={habits}
                entries={monthEntries}
                onMonthChange={(next) => void goToDate(next)}
                onToday={() => void goToDate(new Date())}
                onAddHabit={() => openForm()}
                onEditHabit={(monthHabit) => {
                  const habit = habits.find((item) => item.id === monthHabit.id);
                  if (habit) openForm(habit);
                }}
                onSelectDate={(targetDate) => {
                  const parsedDate = parseLocalDate(targetDate);
                  void (async () => {
                    if (parsedDate && !(await flushJournalForDateChange())) return;
                    if (parsedDate) setSelectedDate(parsedDate);
                    setPage("today");
                  })();
                }}
                onSave={(habit, targetDate, completed, value) => {
                  void saveForDate(habit, targetDate, completed, value);
                }}
                onClearNumeric={(habit, targetDate) => {
                  // saveForDate deletes a numeric entry when its value is null and
                  // also refreshes the Day detail entries when the date is selected.
                  void saveForDate(habit, targetDate, false, null);
                }}
                journalSlot={
                  <form
                    className="quick-journal"
                    onSubmit={(event) => void saveQuickJournal(event)}
                  >
                    <div>
                      <p className="eyebrow">A QUICK NOTE FOR TODAY</p>
                      <h2>Start journalling</h2>
                    </div>
                    <label className="quick-journal-entry">
                      <span className="sr-only">Add a line to today’s journal</span>
                      <input
                        maxLength={500}
                        value={quickJournalText}
                        disabled={journalClosePending}
                        onChange={(event) => {
                          setQuickJournalText(event.target.value);
                          if (quickJournalStatus) setQuickJournalStatus("");
                        }}
                        placeholder="Write a thought, moment, or reminder…"
                      />
                    </label>
                    <span className="quick-journal-status" aria-live="polite">
                      {quickJournalStatus}
                    </span>
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={journalClosePending || !quickJournalText.trim()}
                    >
                      Add to journal
                    </button>
                  </form>
                }
              />
              <MoodHoursCard
                date={todayDate}
                entries={homeMoodEntries}
                averages={homeMoodAverages}
                onSelectHour={(hour) => openMoodHour(todayDate, hour, homeMoodEntries)}
                home
              />
            </div>
          )
        ) : (
          <>
            {(page === "today" || page === "journal") && (
              <section className="panel journal-panel" aria-labelledby="journal-title">
                <div className="section-heading">
                  <div>
                    <span className="section-icon journal">✎</span>
                    <div>
                      <h2 id="journal-title">Daily journal</h2>
                      <p className="journal-meta">
                        {journalWordCount(journalContent)} words{" "}
                        <span aria-live="polite">
                          ·{" "}
                          {journalStatus === "saved"
                            ? "Saved locally"
                            : journalStatus === "saving"
                              ? "Saving…"
                              : "Unsaved changes"}
                        </span>
                      </p>
                    </div>
                  </div>
                  <button
                    className="primary-button"
                    onClick={() => void persistJournal(journalContent, date)}
                    disabled={
                      journalClosePending ||
                      journalStatus === "saving" ||
                      (!journalDirty && !journalEntry)
                    }
                  >
                    {journalStatus === "saving" ? "Saving…" : "Save"}
                  </button>
                </div>
                <textarea
                  className="journal-editor"
                  maxLength={200_000}
                  aria-label="Daily journal entry"
                  disabled={journalClosePending || journalLoadedDate !== date}
                  value={journalContent}
                  onChange={(event) => changeJournalContent(event.target.value)}
                  placeholder="What would you like to remember about today?"
                />
              </section>
            )}
            {page === "today" && (
              <div className="daily-progress-strip" aria-label="Daily habit progress">
                <span>
                  {summary.completed} of {summary.total} habits complete
                </span>
                <div
                  className="daily-progress-track"
                  role="progressbar"
                  aria-label="Daily habit completion"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={summary.percentage}
                >
                  <span style={{ width: `${summary.percentage}%` }} />
                </div>
                <strong>{summary.percentage}%</strong>
              </div>
            )}
            {(page === "today" || page === "habits") && (
              <section className="panel habit-panel">
                <div className="section-heading">
                  <div>
                    <span className="section-icon">
                      <Check size={17} />
                    </span>
                    <h2>{page === "today" ? `Habits for ${dateLabel}` : "Your habits"}</h2>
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
                      const progress = numericHabitProgress(entry?.value ?? null, habit.target);
                      return (
                        <article className="habit-row" key={habit.id}>
                          {page === "today" &&
                            (habit.target === null ? (
                              <label className="check-line">
                                <span className="habit-color" style={{ background: habit.color }} />
                                <span className="daily-habit-name">{habit.name}</span>
                                <input
                                  type="checkbox"
                                  checked={done}
                                  onChange={(event) => void save(habit, event.target.checked, null)}
                                />
                              </label>
                            ) : (
                              <div className="numeric-line">
                                <span className="daily-habit-title">
                                  <span
                                    className="habit-color"
                                    style={{ background: habit.color }}
                                  />
                                  <span className="daily-habit-name">
                                    {habit.name}
                                    {habit.unit ? ` (${habit.unit})` : ""}
                                  </span>
                                </span>
                                <div className="numeric-controls">
                                  <button
                                    type="button"
                                    className="numeric-progress-check"
                                    role="checkbox"
                                    aria-checked={done}
                                    aria-label={`Complete ${habit.name} target`}
                                    aria-valuetext={`${progress}% of target`}
                                    title={`${progress}% of target`}
                                    onClick={() =>
                                      void save(habit, !done, done ? null : habit.target)
                                    }
                                  >
                                    <span
                                      className="numeric-progress-fill"
                                      style={{ height: `${progress}%` }}
                                    />
                                    {done && <Check size={12} aria-hidden="true" />}
                                  </button>
                                  <span className="numeric-progress-label">{progress}%</span>
                                  <input
                                    key={`${habit.id}:${date}:${entry?.value ?? ""}`}
                                    aria-label={`${habit.name} value`}
                                    type="number"
                                    min="0"
                                    step="any"
                                    defaultValue={entry?.value ?? ""}
                                    placeholder={`Target ${habit.target}`}
                                    onBlur={(event) => {
                                      const text = event.currentTarget.value;
                                      const value = text === "" ? null : Number(text);
                                      if (value === null || (Number.isFinite(value) && value >= 0))
                                        void save(habit, false, value);
                                    }}
                                  />
                                </div>
                              </div>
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
                              <button
                                className="secondary-button"
                                onClick={() => void remove(habit)}
                              >
                                Delete
                              </button>
                            </>
                          )}
                          {page === "today" && (
                            <>
                              <button
                                className="habit-edit-button"
                                type="button"
                                onClick={() => openForm(habit)}
                                aria-label={`Edit ${habit.name}`}
                                title={`Edit ${habit.name}`}
                              >
                                <Pencil size={15} aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
            {page === "today" && (
              <MoodHoursCard
                date={date}
                entries={moodEntries}
                averages={averages}
                onSelectHour={(hour) => openMoodHour(date, hour, moodEntries)}
              />
            )}
          </>
        )}
        {formOpen &&
          createPortal(
            <div
              className={`modal-backdrop ${closingModal === "habit" ? "is-closing" : ""}`}
              role="presentation"
            >
              <form className="habit-form panel" onSubmit={(event) => void submit(event)}>
                <div className="habit-form-header">
                  <h2>{editing ? "Edit habit" : "Add a habit"}</h2>
                  {editing && (
                    <button
                      className="delete-habit-button"
                      type="button"
                      onClick={() => void remove(editing)}
                      aria-label={`Delete ${editing.name}`}
                      title={`Delete ${editing.name}`}
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  )}
                </div>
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
                        onChange={(event) =>
                          setForm({ ...form, target: Number(event.target.value) })
                        }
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
                  <button type="button" className="secondary-button" onClick={closeHabitForm}>
                    Cancel
                  </button>
                  <button className="primary-button" type="submit">
                    Save habit
                  </button>
                </div>
              </form>
            </div>,
            document.body,
          )}
        {deleteConfirmation &&
          createPortal(
            <div className="modal-backdrop delete-confirm-backdrop" role="presentation">
              <section
                className="delete-confirm-dialog panel"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="delete-confirm-title"
                aria-describedby="delete-confirm-description"
              >
                <div className="delete-confirm-icon" aria-hidden="true">
                  <Trash2 size={18} />
                </div>
                <h2 id="delete-confirm-title">Delete this habit?</h2>
                <p id="delete-confirm-description">
                  <strong>{deleteConfirmation.name}</strong> and its completion history will be
                  permanently removed.
                </p>
                <div className="delete-confirm-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={deletingHabit}
                    onClick={() => setDeleteConfirmation(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="delete-confirm-button"
                    disabled={deletingHabit}
                    onClick={() => void confirmRemove()}
                  >
                    {deletingHabit ? "Deleting…" : "Delete habit"}
                  </button>
                </div>
              </section>
            </div>,
            document.body,
          )}
        {moodHour !== null &&
          moodDraft &&
          createPortal(
            <div
              className={`modal-backdrop ${closingModal === "mood" ? "is-closing" : ""}`}
              role="presentation"
            >
              <form className="mood-form panel" onSubmit={(event) => void saveMood(event)}>
                <h2>{String(moodHour).padStart(2, "0")}:00 check-in</h2>
                {(["mood", "energy"] as const).map((key) => (
                  <fieldset key={key}>
                    <legend>
                      {key === "mood" ? "Mood" : "Energy"}: {moodDraft[key]}/10
                    </legend>
                    <input
                      aria-label={key === "mood" ? "Mood score" : "Energy score"}
                      type="range"
                      min="1"
                      max="10"
                      step="1"
                      value={moodDraft[key]}
                      onChange={(event) =>
                        setMoodDraft({ ...moodDraft, [key]: Number(event.target.value) })
                      }
                    />
                  </fieldset>
                ))}
                <label>
                  Note (optional)
                  <textarea
                    maxLength={500}
                    value={moodDraft.note ?? ""}
                    onChange={(event) => setMoodDraft({ ...moodDraft, note: event.target.value })}
                  />
                </label>
                <div className="form-actions">
                  {(moodDraft.date === todayDate ? homeMoodEntries : moodEntries).some(
                    (entry) => entry.hour === moodHour,
                  ) && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void clearMood()}
                    >
                      Clear hour
                    </button>
                  )}
                  <button type="button" className="secondary-button" onClick={closeMoodForm}>
                    Cancel
                  </button>
                  <button className="primary-button" type="submit">
                    Save check-in
                  </button>
                </div>
              </form>
            </div>,
            document.body,
          )}
      </main>
    </div>
  );
}

function MoodHoursCard({
  date,
  entries,
  averages,
  onSelectHour,
  home = false,
}: {
  date: string;
  entries: MoodEntry[];
  averages: ReturnType<typeof moodAverages>;
  onSelectHour: (hour: number) => void;
  home?: boolean;
}) {
  const label = home
    ? `Today · ${new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(new Date(`${date}T12:00:00`))}`
    : date;
  return (
    <section
      className={`panel mood-panel ${home ? "home-mood-panel" : ""}`}
      aria-labelledby="mood-title"
    >
      <div className="section-heading">
        <div>
          <span className="section-icon mood">♥</span>
          <div>
            <h2 id="mood-title">Mood &amp; energy</h2>
            <p className="mood-summary">
              {averages.mood === null
                ? "No check-ins yet"
                : `Mood ${averages.mood.toFixed(1)} / 10 · Energy ${averages.energy?.toFixed(1)} / 10`}
            </p>
          </div>
        </div>
        <div className="mood-card-meta">
          {home && <span className="mood-date-label">{label}</span>}
          <span className="mood-total">{entries.length} logged</span>
        </div>
      </div>
      {!home && <MoodTrendChart entries={entries} date={date} />}
      <div className="mood-hours" aria-label={`Hourly mood and energy logs for ${date}`}>
        {HOURS.map((hourLabel) => {
          const hour = Number(hourLabel);
          const entry = entries.find((item) => item.hour === hour);
          return (
            <button
              key={`${date}-${hourLabel}`}
              className={`mood-hour ${entry ? "logged" : ""}`}
              aria-label={`${String(hour).padStart(2, "0")}:00${entry ? `, mood ${entry.mood}, energy ${entry.energy}` : ", not logged"}`}
              onClick={() => onSelectHour(hour)}
            >
              <span>{String(hour).padStart(2, "0")}</span>
              <i style={entry ? { opacity: 0.35 + entry.mood * 0.065 } : undefined} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

function MoodTrendChart({ entries, date }: { entries: MoodEntry[]; date: string }) {
  if (entries.length === 0) {
    return <p className="mood-chart-empty">Log an hour to see your mood and energy trend.</p>;
  }
  const width = 720;
  const height = 150;
  const left = 32;
  const right = width - 12;
  const top = 12;
  const bottom = height - 30;
  const xFor = (hour: number) => left + (hour / 23) * (right - left);
  const yFor = (score: number) => bottom - ((score - 1) / 9) * (bottom - top);
  const ordered = [...entries].sort((a, b) => a.hour - b.hour);
  const points = (key: "mood" | "energy") =>
    ordered.map((entry) => `${xFor(entry.hour)},${yFor(entry[key])}`).join(" ");

  return (
    <div className="mood-trend-chart">
      <div className="mood-chart-legend" aria-hidden="true">
        <span>
          <i className="mood-series-mood" /> Mood
        </span>
        <span>
          <i className="mood-series-energy" /> Energy
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Mood and energy scores by hour for ${date}`}
      >
        {[1, 5, 10].map((score) => (
          <g key={score}>
            <line
              x1={left}
              x2={right}
              y1={yFor(score)}
              y2={yFor(score)}
              className="chart-grid-line"
            />
            <text x={left - 8} y={yFor(score) + 4} textAnchor="end" className="chart-axis-label">
              {score}
            </text>
          </g>
        ))}
        {[0, 6, 12, 18, 23].map((hour) => (
          <text
            key={hour}
            x={xFor(hour)}
            y={height - 6}
            textAnchor="middle"
            className="chart-axis-label"
          >
            {String(hour).padStart(2, "0")}
          </text>
        ))}
        {ordered.length > 1 && (
          <>
            <polyline points={points("mood")} className="mood-series-line mood-series-mood" />
            <polyline points={points("energy")} className="mood-series-line mood-series-energy" />
          </>
        )}
        {ordered.map((entry) => (
          <g key={`${date}:${entry.hour}`}>
            <circle
              cx={xFor(entry.hour)}
              cy={yFor(entry.mood)}
              r="4"
              className="mood-point mood-point-mood"
            />
            <circle
              cx={xFor(entry.hour)}
              cy={yFor(entry.energy)}
              r="4"
              className="mood-point mood-point-energy"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
