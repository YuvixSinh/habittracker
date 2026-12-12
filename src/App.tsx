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
  Search,
  SlidersHorizontal,
  SunMoon,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { errorMessage } from "./api/backup";
import { capturesApi } from "./api/captures";
import { habitsApi } from "./api/habits";
import { journalApi, validateJournalContent } from "./api/journal";
import { type MoodInput, moodApi } from "./api/mood";
import { TODO_ITEMS_CHANGED_EVENT, todosApi } from "./api/todos";
import { BackupRestorePanel } from "./components/BackupRestorePanel";
import ChartValueTooltip from "./components/ChartValueTooltip";
import { nearestChartHitTarget, nearestChartPoint } from "./components/chartHitTesting";
import { DailyStudySummary } from "./components/DailyStudySummary";
import { FocusTimerSettings } from "./components/FocusTimerSettings";
import { GoogleCalendarSettings } from "./components/GoogleCalendarSettings";
import { MonthlyDashboard } from "./components/MonthlyDashboard";
import { PlannerPage } from "./components/PlannerPage";
import { type QuickCommand, QuickCommandPalette } from "./components/QuickCommandPalette";
import { WeeklyReviewCard } from "./components/WeeklyReviewCard";
import {
  formatLocalDate,
  msUntilNextLocalDay,
  parseLocalDate,
  shiftLocalDate,
} from "./domain/dates";
import { completionSummary, isHabitComplete, numericHabitProgress } from "./domain/habitCompletion";
import {
  flushJournalBeforeClose,
  journalWordCount,
  shouldPersistJournalContent,
} from "./domain/journal";
import { getMonthDates } from "./domain/monthlyDashboard";
import { moodAverages } from "./domain/mood";
import {
  loadStudySessions,
  normalizeStudySessions,
  STUDY_SESSIONS_EVENT,
  STUDY_STORAGE_KEY,
  type StudySession,
} from "./domain/studySessions";
import { useScrollReveal } from "./hooks/useScrollReveal";
import type {
  DailyCapture,
  Habit,
  HabitEntry,
  HabitInput,
  JournalEntry,
  MoodEntry,
  TodoItem,
} from "./types/models";

type Page = "dashboard" | "today" | "habits" | "journal" | "settings";
type DashboardSection = "focus" | "habits";
type Theme = "dark" | "light" | "system";
type WelcomeStage = "name" | "greeting" | "main";
const PAGE_LABELS: Record<Page, string> = {
  dashboard: "Dashboard",
  today: "Day detail",
  habits: "Habits",
  journal: "Journal",
  settings: "Settings",
};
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
const emptyInput: HabitInput = {
  name: "",
  target: null,
  unit: null,
  color: "#89A9CC",
  startsOn: formatLocalDate(new Date()),
  endsOn: null,
};
function habitIsActiveOnDate(habit: Habit, date: string): boolean {
  return !habit.archivedAt && date >= habit.startsOn && (!habit.endsOn || date <= habit.endsOn);
}
const MOOD_SCORE_OPTIONS = [
  [1, "😣", "Rough"],
  [2, "😕", "Low"],
  [3, "😟", "Uneasy"],
  [4, "😐", "Flat"],
  [5, "🙂", "Okay"],
  [6, "😊", "Good"],
  [7, "😄", "Bright"],
  [8, "😁", "Great"],
  [9, "🤩", "Brilliant"],
  [10, "🌟", "Amazing"],
] as const;
const ENERGY_SCORE_OPTIONS = [
  [1, "🪫", "Drained"],
  [2, "😴", "Very low"],
  [3, "🐢", "Low"],
  [4, "🌥️", "Gentle"],
  [5, "🔋", "Steady"],
  [6, "⚡", "Good"],
  [7, "🏃", "Active"],
  [8, "🚀", "Energised"],
  [9, "🔥", "Charged"],
  [10, "✨", "Full"],
] as const;
const MOOD_ACTIVITIES = ["Focused work", "Moving", "Social", "Resting", "Outside", "Meal", "Other"];
function handleRadioGroupArrowKey<T extends string | number>(
  event: React.KeyboardEvent<HTMLButtonElement>,
  values: readonly T[],
  currentValue: T,
  onSelect: (value: T) => void,
) {
  const currentIndex = values.indexOf(currentValue);
  let nextIndex: number;
  switch (event.key) {
    case "ArrowRight":
    case "ArrowDown":
      nextIndex = (currentIndex + 1) % values.length;
      break;
    case "ArrowLeft":
    case "ArrowUp":
      nextIndex = (currentIndex - 1 + values.length) % values.length;
      break;
    case "Home":
      nextIndex = 0;
      break;
    case "End":
      nextIndex = values.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  onSelect(values[nextIndex]);
  const radio = event.currentTarget
    .closest('[role="radiogroup"]')
    ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex];
  radio?.focus();
}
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
  const [pageNavigationAnnouncement, setPageNavigationAnnouncement] = useState("");
  const pageNavigationPendingRef = useRef(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [dashboardSection, setDashboardSection] = useState<DashboardSection>("focus");
  const dashboardTabRefs = useRef<Record<DashboardSection, HTMLButtonElement | null>>({
    focus: null,
    habits: null,
  });
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [habits, setHabits] = useState<Habit[]>([]);
  const [entries, setEntries] = useState<HabitEntry[]>([]);
  const [monthEntries, setMonthEntries] = useState<HabitEntry[]>([]);
  const [monthMoodEntries, setMonthMoodEntries] = useState<MoodEntry[]>([]);
  const [weeklyHabitEntries, setWeeklyHabitEntries] = useState<HabitEntry[]>([]);
  const [weeklyMoodEntries, setWeeklyMoodEntries] = useState<MoodEntry[]>([]);
  const [weeklyTasks, setWeeklyTasks] = useState<TodoItem[]>([]);
  const [weeklyRefreshVersion, setWeeklyRefreshVersion] = useState(0);
  const [studySessions, setStudySessions] = useState<StudySession[]>(loadStudySessions);
  const [moodEntries, setMoodEntries] = useState<MoodEntry[]>([]);
  const [homeMoodEntries, setHomeMoodEntries] = useState<MoodEntry[]>([]);
  const [todoItems, setTodoItems] = useState<TodoItem[]>([]);
  const [todoDraft, setTodoDraft] = useState("");
  const [captures, setCaptures] = useState<DailyCapture[]>([]);
  const [captureKind, setCaptureKind] = useState<DailyCapture["kind"]>("thought");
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
  const habitDialogRef = useRef<HTMLFormElement>(null);
  const previousHabitFocusRef = useRef<HTMLElement | null>(null);
  const closeHabitFormRef = useRef<() => void>(() => {});
  const [deleteConfirmation, setDeleteConfirmation] = useState<Habit | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deletingHabit, setDeletingHabit] = useState(false);
  const mainContentRef = useRef<HTMLElement>(null);
  const deleteDialogRef = useRef<HTMLElement>(null);
  const deleteCancelButtonRef = useRef<HTMLButtonElement>(null);
  const previousDeleteFocusRef = useRef<HTMLElement | null>(null);
  const moodDialogRef = useRef<HTMLFormElement>(null);
  const previousMoodFocusRef = useRef<HTMLElement | null>(null);
  const closeMoodFormRef = useRef<() => void>(() => {});
  const [formOpen, setFormOpen] = useState(false);
  const [closingModal, setClosingModal] = useState<"habit" | "mood" | null>(null);
  const closingModalRef = useRef(closingModal);
  closingModalRef.current = closingModal;
  const [form, setForm] = useState<HabitInput>(emptyInput);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const modalCloseTimer = useRef<number | null>(null);
  const date = formatLocalDate(selectedDate);
  const monthYear = selectedDate.getFullYear();
  const monthIndex = selectedDate.getMonth();
  const today = useToday();
  const todayDate = formatLocalDate(today);
  const weeklyStart = useMemo(() => {
    const localToday = parseLocalDate(todayDate) ?? new Date();
    return shiftLocalDate(localToday, -((localToday.getDay() + 6) % 7));
  }, [todayDate]);
  const weeklyStartDate = formatLocalDate(weeklyStart);
  function handleDashboardTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const order: DashboardSection[] = ["focus", "habits"];
    const currentIndex = order.indexOf(event.currentTarget.dataset.section as DashboardSection);
    const nextIndex =
      event.key === "ArrowRight"
        ? (currentIndex + 1) % order.length
        : event.key === "ArrowLeft"
          ? (currentIndex + order.length - 1) % order.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? order.length - 1
              : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextSection = order[nextIndex];
    dashboardTabRefs.current[nextSection]?.focus();
    setDashboardSection(nextSection);
  }
  useScrollReveal();
  useEffect(() => {
    if (!pageNavigationPendingRef.current) return;
    pageNavigationPendingRef.current = false;
    mainContentRef.current?.focus({ preventScroll: true });
    setPageNavigationAnnouncement(`Page changed to ${PAGE_LABELS[page]}.`);
  }, [page]);
  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      if (
        welcome.stage !== "main" ||
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== "k"
      )
        return;
      event.preventDefault();
      if (formOpen || moodHour !== null || deleteConfirmation !== null) return;
      setCommandPaletteOpen((open) => !open);
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [welcome.stage, formOpen, moodHour, deleteConfirmation]);
  const reloadMonth = useCallback(async () => {
    const firstDate = `${String(monthYear).padStart(4, "0")}-${String(monthIndex + 1).padStart(2, "0")}-01`;
    const monthDates = getMonthDates(monthYear, monthIndex);
    const lastDate = monthDates[monthDates.length - 1];
    if (!lastDate) return;
    try {
      const [nextEntries, nextMoodEntries] = await Promise.all([
        habitsApi.entries(firstDate, lastDate),
        moodApi.listRange(firstDate, lastDate),
      ]);
      setMonthEntries(nextEntries);
      setMonthMoodEntries(nextMoodEntries);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [monthYear, monthIndex]);
  const reload = useCallback(async () => {
    setLoading(true);
    try {
      await habitsApi.archiveExpired(todayDate);
      const [
        nextHabits,
        nextEntries,
        nextMoodEntries,
        nextJournalEntry,
        nextTodoItems,
        nextCaptures,
      ] = await Promise.all([
        habitsApi.list(),
        habitsApi.entries(date, date),
        moodApi.list(date),
        journalApi.get(date),
        todosApi.list(date),
        capturesApi.list(date),
      ]);
      setHabits(nextHabits);
      setEntries(nextEntries);
      setMoodEntries(nextMoodEntries);
      setTodoItems(nextTodoItems);
      setCaptures(nextCaptures);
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
  }, [date, todayDate]);
  // Refresh habits and the selected day's entries without touching the journal
  // draft, so habit changes never discard unsaved journal text.
  const reloadHabits = useCallback(async () => {
    try {
      await habitsApi.archiveExpired(todayDate);
      const [nextHabits, nextEntries] = await Promise.all([
        habitsApi.list(),
        habitsApi.entries(date, date),
      ]);
      setHabits(nextHabits);
      setEntries(nextEntries);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [date, todayDate]);
  async function reloadTodos(targetDate = date) {
    try {
      const next = await todosApi.list(targetDate);
      if (targetDate === date) setTodoItems(next);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function addTodo(event: React.FormEvent) {
    event.preventDefault();
    const title = todoDraft.trim();
    if (!title) return;
    try {
      await todosApi.create(date, title);
      setTodoDraft("");
      await reloadTodos();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function toggleTodo(item: TodoItem) {
    try {
      await todosApi.update(item.id, { completed: !item.completed });
      await reloadTodos();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function removeTodo(item: TodoItem) {
    try {
      await todosApi.remove(item.id);
      await reloadTodos();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function reloadCaptures(targetDate = date) {
    try {
      const next = await capturesApi.list(targetDate);
      if (targetDate === date) setCaptures(next);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function addCapture(event: React.FormEvent, targetDate = date) {
    event.preventDefault();
    const content = quickJournalText.trim();
    if (!content || journalClosePending || quickJournalWrite.current) return;
    setQuickJournalStatus("Saving…");
    const write = capturesApi
      .create(targetDate, captureKind, content)
      .then(async () => {
        setQuickJournalText("");
        setQuickJournalStatus("Saved locally");
        if (targetDate === date) await reloadCaptures(targetDate);
        return true;
      })
      .catch((reason) => {
        setQuickJournalStatus("Couldn't save");
        setError(errorMessage(reason));
        return false;
      });
    quickJournalWrite.current = write;
    await write;
    if (quickJournalWrite.current === write) quickJournalWrite.current = null;
  }
  async function toggleCapture(capture: DailyCapture) {
    try {
      await capturesApi.update(capture.id, { completed: !capture.completed });
      await reloadCaptures();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function removeCapture(capture: DailyCapture) {
    try {
      await capturesApi.remove(capture.id);
      await reloadCaptures();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    void reloadMonth();
  }, [reloadMonth]);
  useEffect(() => {
    // This version is an explicit refresh trigger for external task/restore changes.
    void weeklyRefreshVersion;
    let active = true;
    const days: string[] = [];
    for (
      let cursor = weeklyStart;
      formatLocalDate(cursor) <= todayDate;
      cursor = shiftLocalDate(cursor, 1)
    ) {
      days.push(formatLocalDate(cursor));
    }
    void Promise.all([
      habitsApi.entries(weeklyStartDate, todayDate),
      moodApi.listRange(weeklyStartDate, todayDate),
      Promise.all(days.map((day) => todosApi.list(day))),
    ])
      .then(([nextHabitEntries, nextMoodEntries, nextTasks]) => {
        if (!active) return;
        setWeeklyHabitEntries(nextHabitEntries);
        setWeeklyMoodEntries(nextMoodEntries);
        setWeeklyTasks(nextTasks.flat());
      })
      .catch((reason) => {
        if (active) setError(errorMessage(reason));
      });
    return () => {
      active = false;
    };
  }, [todayDate, weeklyRefreshVersion, weeklyStart, weeklyStartDate]);
  useEffect(() => {
    const refreshFromEvent = (event: Event) => {
      const detail = event instanceof CustomEvent ? event.detail : null;
      setStudySessions(normalizeStudySessions(detail ?? loadStudySessions()));
    };
    const refreshFromStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STUDY_STORAGE_KEY) {
        setStudySessions(loadStudySessions());
      }
    };
    const refreshWeeklyData = () => setWeeklyRefreshVersion((version) => version + 1);
    window.addEventListener(STUDY_SESSIONS_EVENT, refreshFromEvent);
    window.addEventListener("storage", refreshFromStorage);
    window.addEventListener(TODO_ITEMS_CHANGED_EVENT, refreshWeeklyData);
    return () => {
      window.removeEventListener(STUDY_SESSIONS_EVENT, refreshFromEvent);
      window.removeEventListener("storage", refreshFromStorage);
      window.removeEventListener(TODO_ITEMS_CHANGED_EVENT, refreshWeeklyData);
    };
  }, []);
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
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setWelcome((current) =>
        current.stage === "greeting" ? { ...current, stage: "main" } : current,
      );
      return;
    }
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
  useEffect(() => {
    if (!formOpen) return;
    const dialog = habitDialogRef.current;
    if (!dialog) return;
    previousHabitFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (dialog.querySelector<HTMLElement>("input") ?? dialog).focus();
    const handleDialogKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (deleteDialogRef.current) return;
        event.preventDefault();
        closeHabitFormRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
        ),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleDialogKeys);
    return () => {
      document.removeEventListener("keydown", handleDialogKeys);
      if (previousHabitFocusRef.current?.isConnected) previousHabitFocusRef.current.focus();
      else mainContentRef.current?.focus();
      previousHabitFocusRef.current = null;
    };
  }, [formOpen]);
  useEffect(() => {
    if (!deleteConfirmation) return;
    previousDeleteFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    deleteCancelButtonRef.current?.focus();
    const containFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const dialog = deleteDialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLButtonElement>("button:not([disabled])"),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", containFocus);
    return () => {
      document.removeEventListener("keydown", containFocus);
      if (previousDeleteFocusRef.current?.isConnected) previousDeleteFocusRef.current.focus();
      else mainContentRef.current?.focus();
      previousDeleteFocusRef.current = null;
    };
  }, [deleteConfirmation]);
  useEffect(() => {
    if (moodHour === null) return;
    const dialog = moodDialogRef.current;
    if (!dialog) return;
    previousMoodFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const selectedMood = dialog.querySelector<HTMLElement>(
      '[role="radiogroup"][aria-label="Mood score"] [role="radio"][aria-checked="true"]',
    );
    (selectedMood ?? dialog.querySelector<HTMLElement>("textarea"))?.focus();
    const handleDialogKeys = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMoodFormRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
        ),
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (
        event.shiftKey &&
        (document.activeElement === first || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleDialogKeys);
    return () => {
      document.removeEventListener("keydown", handleDialogKeys);
      if (previousMoodFocusRef.current?.isConnected) previousMoodFocusRef.current.focus();
      previousMoodFocusRef.current = null;
    };
  }, [moodHour]);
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
  const activeDateHabits = useMemo(
    () => habits.filter((habit) => habitIsActiveOnDate(habit, date)),
    [habits, date],
  );
  const pageHabits =
    page === "today"
      ? activeDateHabits
      : page === "habits"
        ? habits.filter((habit) => !habit.archivedAt)
        : habits;
  const archivedHabits =
    page === "habits" ? habits.filter((habit) => Boolean(habit.archivedAt)) : [];
  const summary = useMemo(
    () =>
      completionSummary(
        activeDateHabits.map((habit) => {
          const entry = entries.find((item) => item.habitId === habit.id);
          return {
            target: habit.target,
            completed: entry?.completed ?? false,
            value: entry?.value ?? null,
          };
        }),
      ),
    [activeDateHabits, entries],
  );
  function openForm(habit?: Habit) {
    if (modalCloseTimer.current !== null) window.clearTimeout(modalCloseTimer.current);
    setClosingModal(null);
    setFormOpen(true);
    setEditing(habit ?? null);
    setForm(
      habit
        ? {
            name: habit.name,
            target: habit.target,
            unit: habit.unit,
            color: habit.color,
            startsOn: habit.startsOn,
            endsOn: habit.endsOn,
          }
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
  const afterModalExit = useCallback((action: () => void) => {
    const finish = () => {
      modalCloseTimer.current = null;
      action();
    };
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    modalCloseTimer.current = window.setTimeout(finish, 160);
  }, []);
  const closeHabitForm = useCallback(() => {
    if (closingModalRef.current === "habit") return;
    setClosingModal("habit");
    afterModalExit(() => {
      setFormOpen(false);
      setEditing(null);
      setForm(emptyInput);
      setClosingModal(null);
    });
  }, [afterModalExit]);
  const closeMoodForm = useCallback(() => {
    if (closingModalRef.current === "mood") return;
    setClosingModal("mood");
    afterModalExit(() => {
      setMoodHour(null);
      setMoodDraft(null);
      setClosingModal(null);
    });
  }, [afterModalExit]);
  closeHabitFormRef.current = closeHabitForm;
  closeMoodFormRef.current = closeMoodForm;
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
      setWeeklyRefreshVersion((version) => version + 1);
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }
  async function save(habit: Habit, completed: boolean, value: number | null) {
    await saveForDate(habit, date, completed, value);
  }
  async function remove(habit: Habit) {
    setDeleteError("");
    setDeleteConfirmation(habit);
  }
  async function confirmRemove() {
    if (!deleteConfirmation || deletingHabit) return;
    const habit = deleteConfirmation;
    setDeleteError("");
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
      setDeleteError(errorMessage(reason));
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
      activity: entry?.activity ?? null,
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
      await reloadMonth();
      setWeeklyRefreshVersion((version) => version + 1);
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
      await reloadMonth();
      setWeeklyRefreshVersion((version) => version + 1);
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
    pageNavigationPendingRef.current = true;
    setPage(nextPage);
  }
  const quickCommands: QuickCommand[] = [
    {
      id: "dashboard-focus",
      title: "Open focus, tasks, and study timer",
      keywords: ["dashboard", "planner", "calendar", "study"],
      onSelect: () => {
        setDashboardSection("focus");
        void changePage("dashboard");
      },
    },
    {
      id: "dashboard-habits",
      title: "Open dashboard habits",
      keywords: ["progress", "month", "tracking"],
      onSelect: () => {
        setDashboardSection("habits");
        void changePage("dashboard");
      },
    },
    {
      id: "today",
      title: "Open day detail",
      keywords: ["daily", "check in", "journal"],
      onSelect: () => void changePage("today"),
    },
    {
      id: "habits",
      title: "Open habits",
      keywords: ["routines", "tracking"],
      onSelect: () => void changePage("habits"),
    },
    {
      id: "journal",
      title: "Open journal",
      keywords: ["notes", "writing"],
      onSelect: () => void changePage("journal"),
    },
    {
      id: "settings",
      title: "Open settings",
      keywords: ["preferences", "backup", "calendar", "appearance"],
      onSelect: () => void changePage("settings"),
    },
  ];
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
          <span className="welcome-wave" aria-hidden="true">
            <span className="welcome-hand-art">
              <span className="welcome-hand-glyph">🖐️</span>
            </span>
          </span>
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
        <button
          className="brand-mark"
          type="button"
          onClick={() => void changePage("dashboard")}
          aria-label="Go to homepage"
          title="Homepage"
        >
          <svg className="brand-mark-icon" viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <circle cx="14" cy="8" r="2.4" fill="currentColor" />
            <path
              d="M7 18a7 7 0 0 1 14 0M4.5 19.5h19M14 3.2v1.5M6.6 8l1.3.7M21.4 8l-1.3.7"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button
          className="sidebar-toggle"
          onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!sidebarCollapsed}
          title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
        <button
          className="command-palette-trigger"
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open quick actions"
          aria-keyshortcuts="Control+K Meta+K"
          title="Quick actions · Ctrl+K"
        >
          <Search size={18} aria-hidden="true" />
          <span className="nav-label">Quick actions</span>
          <kbd className="command-palette-shortcut">Ctrl K</kbd>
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
          <span>Stored here · optional Google Calendar sync</span>
        </div>
      </aside>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {pageNavigationAnnouncement}
      </p>
      <main ref={mainContentRef} className="main-content" data-page={page} key={page} tabIndex={-1}>
        {page === "dashboard" && (
          <div className="dashboard-greeting" data-scroll-reveal>
            <p>
              Hi,{" "}
              <button className="dashboard-name-button" type="button" onClick={changeUserName}>
                {welcome.name}
              </button>
              !
            </p>
            <small>Small steps add up.</small>
          </div>
        )}
        {page !== "dashboard" && (
          <header className="topbar" data-scroll-reveal>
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
            <FocusTimerSettings />
            <GoogleCalendarSettings />
            <BackupRestorePanel
              onRestored={async () => {
                await reload();
                await reloadMonth();
                await reloadMoodForDate(todayDate);
                setWeeklyRefreshVersion((version) => version + 1);
              }}
            />
          </>
        ) : page === "dashboard" ? (
          <>
            <div
              className="dashboard-section-switcher"
              data-scroll-reveal
              role="tablist"
              aria-label="Dashboard sections"
            >
              <button
                ref={(node) => {
                  dashboardTabRefs.current.focus = node;
                }}
                id="dashboard-focus-tab"
                data-section="focus"
                role="tab"
                aria-controls="dashboard-section-panel"
                aria-selected={dashboardSection === "focus"}
                tabIndex={dashboardSection === "focus" ? 0 : -1}
                className={dashboardSection === "focus" ? "selected" : ""}
                onKeyDown={handleDashboardTabKeyDown}
                onClick={() => setDashboardSection("focus")}
              >
                Focus
              </button>
              <button
                ref={(node) => {
                  dashboardTabRefs.current.habits = node;
                }}
                id="dashboard-habits-tab"
                data-section="habits"
                role="tab"
                aria-controls="dashboard-section-panel"
                aria-selected={dashboardSection === "habits"}
                tabIndex={dashboardSection === "habits" ? 0 : -1}
                className={dashboardSection === "habits" ? "selected" : ""}
                onKeyDown={handleDashboardTabKeyDown}
                onClick={() => setDashboardSection("habits")}
              >
                Habits
              </button>
            </div>
            <div
              id="dashboard-section-panel"
              className="dashboard-section-view"
              key={dashboardSection}
              role="tabpanel"
              aria-labelledby={
                dashboardSection === "focus" ? "dashboard-focus-tab" : "dashboard-habits-tab"
              }
            >
              {dashboardSection === "focus" ? (
                <PlannerPage />
              ) : habits.length === 0 ? (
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
                    moodEntries={monthMoodEntries}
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
                        if (mainContentRef.current?.dataset.page !== "today") {
                          pageNavigationPendingRef.current = true;
                        }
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
                        onSubmit={(event) => void addCapture(event, todayDate)}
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
                        <div className="capture-kind-switch" role="group" aria-label="Capture type">
                          {(["thought", "moment", "reminder"] as const).map((kind) => (
                            <button
                              key={kind}
                              type="button"
                              className={captureKind === kind ? "active" : ""}
                              aria-pressed={captureKind === kind}
                              onClick={() => setCaptureKind(kind)}
                            >
                              {kind[0].toUpperCase() + kind.slice(1)}
                            </button>
                          ))}
                        </div>
                        <span className="quick-journal-status" aria-live="polite">
                          {quickJournalStatus}
                        </span>
                        <button
                          className="primary-button"
                          type="submit"
                          disabled={journalClosePending || !quickJournalText.trim()}
                        >
                          Add capture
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
              )}
            </div>
            <WeeklyReviewCard
              today={today}
              habits={habits}
              habitEntries={weeklyHabitEntries}
              moodEntries={weeklyMoodEntries}
              tasks={weeklyTasks}
              studySessions={studySessions}
            />
          </>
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
            {(page === "journal" || page === "today") && (
              <section className="journal-capture-grid" aria-label="Daily captures">
                <div className="panel capture-panel">
                  <div className="section-heading">
                    <div>
                      <span className="section-icon journal">✦</span>
                      <h2>Capture the day</h2>
                    </div>
                    <span className="journal-meta">{captures.length} saved</span>
                  </div>
                  <div className="capture-kind-switch" role="group" aria-label="Capture type">
                    {(["thought", "moment", "reminder"] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        className={captureKind === kind ? "active" : ""}
                        aria-pressed={captureKind === kind}
                        onClick={() => setCaptureKind(kind)}
                      >
                        {kind[0].toUpperCase() + kind.slice(1)}
                      </button>
                    ))}
                  </div>
                  <form className="capture-compose" onSubmit={(event) => void addCapture(event)}>
                    <input
                      maxLength={500}
                      value={quickJournalText}
                      onChange={(event) => setQuickJournalText(event.target.value)}
                      placeholder={`Add a ${captureKind}…`}
                      aria-label={`Add a ${captureKind}`}
                    />
                    <button
                      className="secondary-button"
                      type="submit"
                      disabled={!quickJournalText.trim()}
                    >
                      Add
                    </button>
                  </form>
                  <ul className="capture-list">
                    {captures.map((capture) => (
                      <li
                        className={`capture-card ${capture.completed ? "completed" : ""}`}
                        key={capture.id}
                      >
                        {capture.kind === "reminder" ? (
                          <input
                            type="checkbox"
                            checked={capture.completed}
                            onChange={() => void toggleCapture(capture)}
                            aria-label={`Complete ${capture.content}`}
                          />
                        ) : (
                          <span className="capture-kind-dot" aria-hidden="true" />
                        )}
                        <div>
                          <small>{capture.kind}</small>
                          <p>{capture.content}</p>
                        </div>
                        <button
                          type="button"
                          className="todo-delete"
                          onClick={() => void removeCapture(capture)}
                          aria-label={`Delete ${capture.content}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
                {page === "journal" && (
                  <div className="panel journal-prompt-card">
                    <p className="eyebrow">A SMALL SPARK</p>
                    <h2>What felt worth keeping from today?</h2>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() =>
                        changeJournalContent(
                          `${journalContent}${journalContent.trim() ? "\n\n" : ""}What felt worth keeping from today?\n`,
                        )
                      }
                    >
                      Use prompt
                    </button>
                  </div>
                )}
              </section>
            )}
            {page === "today" && <DailyStudySummary date={date} />}
            {page === "today" && (
              <section className="panel todo-panel" aria-labelledby="todo-title">
                <div className="section-heading todo-heading">
                  <div>
                    <span className="section-icon">
                      <ListChecks size={17} />
                    </span>
                    <h2 id="todo-title">
                      {date === todayDate
                        ? "Today’s list"
                        : `Tasks for ${new Intl.DateTimeFormat(undefined, {
                            month: "short",
                            day: "numeric",
                          }).format(selectedDate)}`}
                    </h2>
                  </div>
                  <span className="todo-count">
                    {todoItems.filter((item) => !item.completed).length} open
                  </span>
                </div>
                <form className="todo-add-form" onSubmit={(event) => void addTodo(event)}>
                  <input
                    aria-label="Add a task"
                    maxLength={160}
                    value={todoDraft}
                    onChange={(event) => setTodoDraft(event.target.value)}
                    placeholder="Add a task…"
                  />
                  <button className="secondary-button" type="submit" disabled={!todoDraft.trim()}>
                    Add
                  </button>
                </form>
                {todoItems.length > 0 && (
                  <ul className="todo-list">
                    {todoItems.map((item) => (
                      <li
                        className={`todo-item ${item.completed ? "completed" : ""}`}
                        key={item.id}
                      >
                        <label>
                          <input
                            type="checkbox"
                            checked={item.completed}
                            onChange={() => void toggleTodo(item)}
                            aria-label={`Mark ${item.title} ${item.completed ? "open" : "complete"}`}
                          />
                          <span className="daily-todo-copy">
                            <span>{item.title}</span>
                            {item.details && <small>{item.details}</small>}
                          </span>
                        </label>
                        <button
                          type="button"
                          className="todo-delete"
                          onClick={() => void removeTodo(item)}
                          aria-label={`Delete ${item.title}`}
                          title="Delete task"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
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
                ) : pageHabits.length === 0 ? (
                  <p className="empty-copy">
                    No habits yet. Add one small thing you want to do today.
                  </p>
                ) : (
                  <div className="habit-list">
                    {pageHabits.map((habit) => {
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
                            <button
                              className="habit-edit-button"
                              type="button"
                              onClick={() => openForm(habit)}
                              aria-label={`Edit ${habit.name}`}
                              title={`Edit ${habit.name}`}
                            >
                              <Pencil size={15} aria-hidden="true" />
                            </button>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
                {page === "habits" && archivedHabits.length > 0 && (
                  <details className="archived-habits">
                    <summary>Archived habits ({archivedHabits.length})</summary>
                    <div className="habit-list">
                      {archivedHabits.map((habit) => (
                        <article className="habit-row archived" key={habit.id}>
                          <span className="habit-color" style={{ background: habit.color }} />
                          <div className="habit-info">
                            <strong>{habit.name}</strong>
                            <span>Archived {habit.archivedAt}</span>
                          </div>
                          <button
                            className="secondary-button"
                            onClick={async () => {
                              try {
                                await habitsApi.restore(habit.id);
                                await reloadHabits();
                                await reloadMonth();
                              } catch (reason) {
                                setError(errorMessage(reason));
                              }
                            }}
                          >
                            Restore
                          </button>
                        </article>
                      ))}
                    </div>
                  </details>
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
              <form
                ref={habitDialogRef}
                className="habit-form panel"
                role="dialog"
                aria-modal="true"
                aria-labelledby="habit-form-title"
                tabIndex={-1}
                onSubmit={(event) => void submit(event)}
              >
                <div className="habit-form-header">
                  <h2 id="habit-form-title">{editing ? "Edit habit" : "Add a habit"}</h2>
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
                <div className="habit-form-field">
                  <span>How do you want to track it?</span>
                  <span className="habit-type-switch" role="group" aria-label="Habit tracking type">
                    <button
                      type="button"
                      className={form.target === null ? "active" : ""}
                      aria-pressed={form.target === null}
                      onClick={() => setForm({ ...form, target: null, unit: null })}
                    >
                      ✓ Check off
                    </button>
                    <button
                      type="button"
                      className={form.target !== null ? "active" : ""}
                      aria-pressed={form.target !== null}
                      onClick={() => setForm({ ...form, target: form.target ?? 1 })}
                    >
                      # Count toward a target
                    </button>
                  </span>
                </div>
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
                <div className="habit-form-field">
                  <label htmlFor="habit-tracking-period">Tracking period</label>
                  <select
                    id="habit-tracking-period"
                    value={form.endsOn ? "custom" : "ongoing"}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (value === "ongoing") setForm({ ...form, endsOn: null });
                      else if (value === "7" || value === "30" || value === "90") {
                        const start = parseLocalDate(form.startsOn ?? date) ?? selectedDate;
                        const end = new Date(start);
                        end.setDate(end.getDate() + Number(value) - 1);
                        setForm({ ...form, endsOn: formatLocalDate(end) });
                      } else setForm({ ...form, endsOn: form.endsOn ?? date });
                    }}
                  >
                    <option value="ongoing">Keep going</option>
                    <option value="7">7 days</option>
                    <option value="30">30 days</option>
                    <option value="90">90 days</option>
                    <option value="custom">Choose an end date</option>
                  </select>
                  {form.endsOn && (
                    <>
                      <label className="sr-only" htmlFor="habit-end-date">
                        Habit end date
                      </label>
                      <input
                        id="habit-end-date"
                        type="date"
                        value={form.endsOn}
                        min={form.startsOn ?? date}
                        onChange={(event) =>
                          setForm({ ...form, endsOn: event.target.value || null })
                        }
                      />
                    </>
                  )}
                  <small className="form-helper">
                    {form.endsOn
                      ? `Tracks through ${new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(new Date(`${form.endsOn}T12:00:00`))}.`
                      : "No end date — this habit stays active until you archive it."}
                  </small>
                </div>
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
                ref={deleteDialogRef}
                className="delete-confirm-dialog panel"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="delete-confirm-title"
                aria-describedby="delete-confirm-description"
                tabIndex={-1}
              >
                <div className="delete-confirm-icon" aria-hidden="true">
                  <Trash2 size={18} />
                </div>
                <h2 id="delete-confirm-title">Delete this habit?</h2>
                <p id="delete-confirm-description">
                  <strong>{deleteConfirmation.name}</strong> and its completion history will be
                  permanently removed.
                </p>
                {deleteError && (
                  <p className="error-message delete-confirm-error" role="alert">
                    {deleteError}
                  </p>
                )}
                <div className="delete-confirm-actions">
                  <button
                    ref={deleteCancelButtonRef}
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
              <form
                ref={moodDialogRef}
                className="mood-form panel"
                role="dialog"
                aria-modal="true"
                aria-labelledby="mood-checkin-title"
                tabIndex={-1}
                onSubmit={(event) => void saveMood(event)}
              >
                <h2 id="mood-checkin-title">{String(moodHour).padStart(2, "0")}:00 check-in</h2>
                <p className="mood-form-helper">Choose how you felt at this specific time.</p>
                {(["mood", "energy"] as const).map((key) => (
                  <fieldset key={key}>
                    <legend>
                      {key === "mood" ? "Mood" : "Energy"}: {moodDraft[key]}/10
                    </legend>
                    <div
                      className="mood-score-grid"
                      role="radiogroup"
                      aria-label={key === "mood" ? "Mood score" : "Energy score"}
                    >
                      {(key === "mood" ? MOOD_SCORE_OPTIONS : ENERGY_SCORE_OPTIONS).map(
                        ([score, emoji, label]) => (
                          <button
                            key={score}
                            type="button"
                            className={`mood-score-chip ${moodDraft[key] === score ? "selected" : ""}`}
                            role="radio"
                            aria-checked={moodDraft[key] === score}
                            tabIndex={moodDraft[key] === score ? 0 : -1}
                            onClick={() => setMoodDraft({ ...moodDraft, [key]: score })}
                            onKeyDown={(event) =>
                              handleRadioGroupArrowKey(
                                event,
                                (key === "mood" ? MOOD_SCORE_OPTIONS : ENERGY_SCORE_OPTIONS).map(
                                  ([option]) => option,
                                ),
                                score,
                                (next) =>
                                  setMoodDraft((current) =>
                                    current ? { ...current, [key]: next } : current,
                                  ),
                              )
                            }
                          >
                            <span aria-hidden="true">{emoji}</span>
                            <strong>{score}</strong>
                            <small>{label}</small>
                          </button>
                        ),
                      )}
                    </div>
                  </fieldset>
                ))}
                <fieldset className="mood-activity-fieldset">
                  <legend>What were you doing?</legend>
                  <div className="mood-activity-chips" role="radiogroup" aria-label="Activity">
                    {MOOD_ACTIVITIES.map((activity, index) => (
                      <button
                        type="button"
                        key={activity}
                        className={`mood-activity-chip ${moodDraft.activity === activity ? "selected" : ""}`}
                        role="radio"
                        aria-checked={moodDraft.activity === activity}
                        tabIndex={
                          moodDraft.activity === activity ||
                          (moodDraft.activity === null && index === 0)
                            ? 0
                            : -1
                        }
                        onClick={() =>
                          setMoodDraft({
                            ...moodDraft,
                            activity: moodDraft.activity === activity ? null : activity,
                          })
                        }
                        onKeyDown={(event) =>
                          handleRadioGroupArrowKey(
                            event,
                            MOOD_ACTIVITIES,
                            moodDraft.activity ?? MOOD_ACTIVITIES[0],
                            (next) =>
                              setMoodDraft((current) =>
                                current ? { ...current, activity: next } : current,
                              ),
                          )
                        }
                      >
                        {activity}
                      </button>
                    ))}
                  </div>
                </fieldset>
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
      {commandPaletteOpen && (
        <QuickCommandPalette
          commands={quickCommands}
          onClose={() => setCommandPaletteOpen(false)}
        />
      )}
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
            <p className="mood-time-helper">Each check-in is tied to a specific hour.</p>
          </div>
        </div>
        <div className="mood-card-meta">
          {home && <span className="mood-date-label">{label}</span>}
          <span className="mood-total">{entries.length} logged</span>
        </div>
      </div>
      <div className="mood-hours" aria-label={`Mood and energy check-in times for ${date}`}>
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
              <span>{String(hour).padStart(2, "0")}:00</span>
              <i style={entry ? { opacity: 0.35 + entry.mood * 0.065 } : undefined} />
            </button>
          );
        })}
      </div>
      {!home && <MoodTrendChart entries={entries} date={date} />}
    </section>
  );
}

function MoodTrendChart({ entries, date }: { entries: MoodEntry[]; date: string }) {
  const [activeHour, setActiveHour] = useState<number | null>(null);
  const [pinnedHour, setPinnedHour] = useState<number | null>(null);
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
  const seriesPoints = (key: "mood" | "energy") =>
    ordered.map((entry) => ({ hour: entry.hour, x: xFor(entry.hour), y: yFor(entry[key]) }));
  const points = (key: "mood" | "energy") =>
    seriesPoints(key)
      .map((point) => `${point.x},${point.y}`)
      .join(" ");
  const activateNearestHour = (
    event: React.MouseEvent<SVGPolylineElement>,
    key: "mood" | "energy",
  ) => {
    const nearest = nearestChartPoint(
      event.currentTarget.ownerSVGElement,
      event,
      seriesPoints(key),
    );
    if (nearest) setActiveHour(nearest.hour);
  };
  const activeEntry = ordered.find((entry) => entry.hour === activeHour);
  const activeX = activeEntry ? xFor(activeEntry.hour) : 0;
  const activeY = activeEntry ? Math.min(yFor(activeEntry.mood), yFor(activeEntry.energy)) : 0;
  const tooltipWidth = 182;
  const tooltipY = activeY > top + 46 ? activeY - 40 : activeY + 10;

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
      <div className="chart-plot mood-chart-plot">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="group"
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
              <polyline
                points={points("mood")}
                className={`mood-series-line mood-series-mood ${activeEntry ? "is-active" : ""}`}
              />
              <polyline
                points={points("energy")}
                className={`mood-series-line mood-series-energy ${activeEntry ? "is-active" : ""}`}
              />
              {/* biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only chart hit area; accessible hour points remain keyboard-focusable. */}
              <polyline
                points={points("mood")}
                data-testid="mood-trend-line-hit-target"
                focusable="false"
                fill="none"
                stroke="transparent"
                strokeWidth="24"
                pointerEvents="stroke"
                cursor="pointer"
                onMouseEnter={(event) => activateNearestHour(event, "mood")}
                onMouseMove={(event) => activateNearestHour(event, "mood")}
                onMouseLeave={() => setActiveHour(pinnedHour)}
              />
              {/* biome-ignore lint/a11y/noStaticElementInteractions: Pointer-only chart hit area; accessible hour points remain keyboard-focusable. */}
              <polyline
                points={points("energy")}
                data-testid="energy-trend-line-hit-target"
                focusable="false"
                fill="none"
                stroke="transparent"
                strokeWidth="24"
                pointerEvents="stroke"
                cursor="pointer"
                onMouseEnter={(event) => activateNearestHour(event, "energy")}
                onMouseMove={(event) => activateNearestHour(event, "energy")}
                onMouseLeave={() => setActiveHour(pinnedHour)}
              />
            </>
          )}
          {activeEntry && (
            <line x1={activeX} x2={activeX} y1={top} y2={bottom} className="chart-hover-guide" />
          )}
          {ordered.map((entry) => (
            <g
              key={`${date}:${entry.hour}`}
              className={`mood-chart-hour ${activeHour === entry.hour ? "is-active" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={`${String(entry.hour).padStart(2, "0")}:00 · mood ${entry.mood} out of 10 · energy ${entry.energy} out of 10`}
              onMouseEnter={() => setActiveHour(entry.hour)}
              onMouseLeave={() => setActiveHour(pinnedHour)}
              onClick={(event) => {
                const hitTarget = nearestChartHitTarget(event.currentTarget.ownerSVGElement, event);
                const hour = Number(hitTarget?.dataset.chartHour ?? entry.hour);
                setPinnedHour(hour);
                setActiveHour(hour);
              }}
              onFocus={() => setActiveHour(entry.hour)}
              onBlur={() => setActiveHour(pinnedHour)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setPinnedHour(entry.hour);
                  setActiveHour(entry.hour);
                }
              }}
            >
              <circle
                cx={xFor(entry.hour)}
                cy={yFor(entry.mood)}
                r="4"
                className="chart-hit-target"
                data-chart-hour={entry.hour}
                data-chart-x={xFor(entry.hour)}
                data-chart-y={yFor(entry.mood)}
                focusable="false"
              />
              {entry.energy !== entry.mood && (
                <circle
                  cx={xFor(entry.hour)}
                  cy={yFor(entry.energy)}
                  r="4"
                  className="chart-hit-target"
                  data-chart-hour={entry.hour}
                  data-chart-x={xFor(entry.hour)}
                  data-chart-y={yFor(entry.energy)}
                  focusable="false"
                />
              )}
              {entry.mood === entry.energy ? (
                <g className="mood-point-overlap">
                  <circle
                    cx={xFor(entry.hour)}
                    cy={yFor(entry.mood)}
                    r="6"
                    className="mood-point mood-point-overlap-ring"
                  />
                  <rect
                    x={xFor(entry.hour) - 3}
                    y={yFor(entry.mood) - 3}
                    width="6"
                    height="6"
                    rx="1"
                    transform={`rotate(45 ${xFor(entry.hour)} ${yFor(entry.mood)})`}
                    className="mood-point-overlap-core"
                  />
                  <title>{`Mood and energy: ${entry.mood}/10 at ${String(entry.hour).padStart(2, "0")}:00`}</title>
                </g>
              ) : (
                <>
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
                </>
              )}
            </g>
          ))}
        </svg>
        {activeEntry && (
          <ChartValueTooltip
            centerPercent={(activeX / width) * 100}
            topPercent={(tooltipY / height) * 100}
            width={tooltipWidth}
            lines={[
              `${String(activeEntry.hour).padStart(2, "0")}:00 · Mood ${activeEntry.mood} · Energy ${activeEntry.energy}`,
            ]}
          />
        )}
      </div>
    </div>
  );
}
