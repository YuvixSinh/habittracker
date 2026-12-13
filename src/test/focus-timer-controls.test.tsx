import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FocusPage } from "../components/FocusPage";
import { FocusTimerSettings } from "../components/FocusTimerSettings";
import {
  FOCUS_TIMER_PREFERENCES_KEY,
  normalizeFocusTimerPreferences,
} from "../domain/focusTimerPreferences";
import {
  normalizeStudySessions,
  STUDY_RECOVERY_STORAGE_KEY,
  STUDY_STORAGE_KEY,
  studySessionSliceForDate,
} from "../domain/studySessions";

const stored = new Map<string, string>();
const onSessionsChange = vi.fn();
const validStoredSession = {
  id: "valid-session",
  startedAt: "2026-12-01T09:00:00.000Z",
  endedAt: "2026-12-01T09:01:00.000Z",
  durationSeconds: 60,
  taskId: null,
  taskTitle: null,
  notes: "Review notes",
  subjectId: null,
  subjectName: null,
  subjectColor: null,
};
const findRecoveryCopy = (raw: string) =>
  [...stored.entries()].find(
    ([key, value]) => key.startsWith(`${STUDY_RECOVERY_STORAGE_KEY}.`) && value === raw,
  );

beforeEach(() => {
  stored.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("study timer controls and preferences", () => {
  it("starts and resumes when the clock circle is clicked", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00"));
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    act(() => vi.advanceTimersByTime(1500));
    const runningClock = screen.getByRole("button", { name: /Timer running .*elapsed/ });
    expect((runningClock as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const pausedClock = screen.getByRole("button", { name: /Resume stopwatch/ });
    expect((pausedClock as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(pausedClock);
    expect(
      (screen.getByRole("button", { name: /Timer running .*elapsed/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("lets the user increase Pomodoro intervals and saves the choice", () => {
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    expect(screen.getByRole("button", { name: "Stopwatch" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Pomodoro" }));
    expect(screen.getByRole("button", { name: "Pomodoro" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Increase focus time" }));

    expect(screen.getByRole("button", { name: "Focus · 26 min" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /26:00 remaining/ })).toBeTruthy();
    expect(JSON.parse(stored.get(FOCUS_TIMER_PREFERENCES_KEY) ?? "{}").focusMinutes).toBe(26);
  });

  it("keeps both timer styles available until a study interval has started", () => {
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    const stopwatch = screen.getByRole("button", { name: "Stopwatch" }) as HTMLButtonElement;
    const pomodoro = screen.getByRole("button", { name: "Pomodoro" }) as HTMLButtonElement;
    expect(stopwatch.disabled).toBe(false);
    expect(pomodoro.disabled).toBe(false);

    fireEvent.click(pomodoro);
    expect(screen.getByRole("button", { name: /Start focus; 25:00 remaining/ })).toBeTruthy();
    expect((screen.getByRole("button", { name: "Stopwatch" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect((screen.getByRole("button", { name: "Pomodoro" }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it("exposes the active Pomodoro interval and expanded subject form to assistive technology", () => {
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Pomodoro" }));

    const focus = screen.getByRole("button", { name: "Focus · 25 min" });
    const breakButton = screen.getByRole("button", { name: "Break · 5 min" });
    expect(focus.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(breakButton);
    expect(breakButton.getAttribute("aria-pressed")).toBe("true");
    expect(focus.getAttribute("aria-pressed")).toBe("false");

    const addSubject = screen.getByRole("button", { name: "+ Add subject" });
    expect(addSubject.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(addSubject);
    expect(addSubject.getAttribute("aria-expanded")).toBe("true");
    const subjectForm = document.getElementById(addSubject.getAttribute("aria-controls") ?? "");
    expect(subjectForm).toBe(screen.getByLabelText("Subject name").closest("form"));
    expect(document.activeElement).toBe(screen.getByLabelText("Subject name"));
  });

  it("persists the selected timer-end sound and safely previews it", () => {
    render(<FocusTimerSettings />);
    fireEvent.change(screen.getByLabelText("Timer-end sound"), { target: { value: "bell" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    expect(JSON.parse(stored.get(FOCUS_TIMER_PREFERENCES_KEY) ?? "{}").endSound).toBe("bell");
  });

  it("clamps persisted timer lengths to supported ranges", () => {
    expect(
      normalizeFocusTimerPreferences({ focusMinutes: 400, breakMinutes: 0, endSound: "unknown" }),
    ).toEqual({
      focusMinutes: 180,
      breakMinutes: 1,
      endSound: "gentle",
    });
  });

  it("restores a pending session and notes draft after the focus page is remounted", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00"));
    const firstMount = render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    act(() => vi.advanceTimersByTime(65_000));
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    const notes = screen.getByRole("textbox", { name: "Study session notes" });
    fireEvent.change(notes, { target: { value: "Reviewed chapter two" } });

    const pendingState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(pendingState.pendingSession.id).toBeTruthy();
    expect(pendingState.sessionNotes).toBe("Reviewed chapter two");
    firstMount.unmount();

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    const restoredNotes = screen.getByRole("textbox", { name: "Study session notes" });
    expect((restoredNotes as HTMLTextAreaElement).value).toBe("Reviewed chapter two");

    const form = restoredNotes.closest("form");
    expect(form).toBeTruthy();
    await act(async () => {
      fireEvent.submit(form!);
      fireEvent.submit(form!);
    });

    const finalState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(finalState.sessions).toHaveLength(1);
    expect(finalState.sessions[0].notes).toBe("Reviewed chapter two");
    expect(finalState.pendingSession).toBeNull();
    expect(finalState.sessionNotes).toBe("");
  });

  it("saves study-session notes when Ctrl+Enter is pressed", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    act(() => vi.advanceTimersByTime(60_000));
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    const notes = screen.getByRole("textbox", { name: "Study session notes" });
    fireEvent.change(notes, { target: { value: "Reviewed the lecture slides" } });
    fireEvent.keyDown(notes, { key: "Enter", ctrlKey: true });

    const finalState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(finalState.sessions).toHaveLength(1);
    expect(finalState.sessions[0].notes).toBe("Reviewed the lecture slides");
    expect(finalState.pendingSession).toBeNull();
    expect(finalState.sessionNotes).toBe("");
  });

  it("keeps all previous study sessions when saving beyond 250", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
    const existingSessions = Array.from({ length: 250 }, (_, index) => {
      const endedAt = new Date(Date.UTC(2026, 0, 1, 0, index + 1)).toISOString();
      return {
        id: `previous-session-${index}`,
        startedAt: new Date(Date.parse(endedAt) - 60_000).toISOString(),
        endedAt,
        durationSeconds: 60,
        taskId: null,
        taskTitle: null,
        notes: `Previous notes ${index}`,
        subjectId: null,
        subjectName: null,
        subjectColor: null,
      };
    });
    stored.set(STUDY_STORAGE_KEY, JSON.stringify({ sessions: existingSessions }));

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    act(() => vi.advanceTimersByTime(60_000));
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    await act(async () => {
      fireEvent.submit(
        screen.getByRole("textbox", { name: "Study session notes" }).closest("form")!,
      );
    });

    const savedSessions = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions;
    expect(savedSessions).toHaveLength(251);
    const savedIds = new Set(savedSessions.map((session: { id: string }) => session.id));
    expect(existingSessions.every((session) => savedIds.has(session.id))).toBe(true);
    expect(savedIds.size).toBe(251);
    const previousIds = new Set(existingSessions.map((session) => session.id));
    const newlySaved = savedSessions.filter(
      (session: { id: string }) => !previousIds.has(session.id),
    );
    expect(newlySaved).toHaveLength(1);
    expect(newlySaved[0].durationSeconds).toBe(60);
    expect(
      savedSessions.find((session: { id: string }) => session.id === "previous-session-0")?.notes,
    ).toBe("Previous notes 0");
  });

  it("shows a warning when a study session cannot be saved and clears it after a successful retry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
    let shouldFail = false;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (shouldFail) throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        stored.set(key, value);
      },
    });

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    act(() => vi.advanceTimersByTime(60_000));
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    shouldFail = true;
    await act(async () => {
      fireEvent.submit(
        screen.getByRole("textbox", { name: "Study session notes" }).closest("form")!,
      );
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "Timer changes couldn’t be saved on this device.",
    );
    expect(screen.getByRole("button", { name: "Retry save" })).toBeTruthy();
    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions).toHaveLength(0);

    shouldFail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry save" }));

    expect(screen.queryByRole("alert")).toBeNull();
    const savedState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(savedState.sessions).toHaveLength(1);
    expect(savedState.sessions[0].notes).toBe("");
  });

  it.each([
    ["malformed session rows", JSON.stringify({ sessions: [{ id: "broken-session" }] })],
    [
      "malformed subject rows",
      JSON.stringify({ sessions: [], subjects: [{ id: "broken-subject" }] }),
    ],
    [
      "truncated subject name",
      JSON.stringify({ subjects: [{ id: "subject-1", name: "B".repeat(37), color: "#aabbcc" }] }),
    ],
    [
      "invalid subject colour",
      JSON.stringify({ subjects: [{ id: "subject-1", name: "Biology", color: "yellow" }] }),
    ],
    [
      "malformed closed session segments",
      JSON.stringify({ closedSegments: [{ startedAt: "broken", endedAt: "broken" }] }),
    ],
    [
      "non-string session notes",
      JSON.stringify({ sessions: [{ ...validStoredSession, notes: 42 }] }),
    ],
    ["non-string session ID", JSON.stringify({ sessions: [{ ...validStoredSession, id: 42 }] })],
    ["invalid task ID", JSON.stringify({ sessions: [{ ...validStoredSession, taskId: 42 }] })],
    ["invalid task name", JSON.stringify({ sessions: [{ ...validStoredSession, taskTitle: 42 }] })],
    [
      "invalid subject ID",
      JSON.stringify({ sessions: [{ ...validStoredSession, subjectId: 42 }] }),
    ],
    [
      "invalid task name length",
      JSON.stringify({ sessions: [{ ...validStoredSession, taskTitle: "T".repeat(161) }] }),
    ],
    [
      "invalid subject name length",
      JSON.stringify({ sessions: [{ ...validStoredSession, subjectName: "S".repeat(37) }] }),
    ],
    [
      "invalid subject name",
      JSON.stringify({ sessions: [{ ...validStoredSession, subjectName: 42 }] }),
    ],
    [
      "invalid subject colour",
      JSON.stringify({ sessions: [{ ...validStoredSession, subjectColor: "yellow" }] }),
    ],
    [
      "invalid present session start",
      JSON.stringify({ sessions: [{ ...validStoredSession, startedAt: "not-a-date" }] }),
    ],
    ["invalid timer notes draft", JSON.stringify({ sessionNotes: 42 })],
    ["truncated timer notes draft", JSON.stringify({ sessionNotes: "x".repeat(1001) })],
    ["invalid timer end", JSON.stringify({ endsAt: "soon" })],
    ["negative timer remaining", JSON.stringify({ remainingMs: -1 })],
    [
      "truncated active task snapshot",
      JSON.stringify({ activeTaskSnapshot: { id: "task-1", title: "x".repeat(161) } }),
    ],
    [
      "invalid active task snapshot ID",
      JSON.stringify({ activeTaskSnapshot: { id: 42, title: "Review biology" } }),
    ],
    [
      "invalid selected subject ID",
      JSON.stringify({
        subjectId: 42,
        subjects: [{ id: "biology", name: "Biology", color: "#aabbcc" }],
      }),
    ],
    [
      "malformed session active segments",
      JSON.stringify({
        sessions: [
          {
            ...validStoredSession,
            activeSegments: [{ startedAt: "not-a-date", endedAt: "not-a-date" }],
          },
        ],
      }),
    ],
  ])("repairs %s after saving an exact local recovery copy", async (_issue, raw) => {
    stored.set(STUDY_STORAGE_KEY, raw);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(
      await screen.findByText(
        "Daymark restored the study data it could read. The untouched original is saved on this device.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(stored.get(STUDY_STORAGE_KEY)).not.toBe(raw);
    expect(findRecoveryCopy(raw)?.[1]).toBe(raw);
    expect(onSessionsChange).toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Study timer" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy original study data" })).toBeTruthy();
  });

  it("retains readable sessions beside a malformed row and preserves the exact source", async () => {
    const raw = JSON.stringify({
      sessions: [
        { ...validStoredSession, notes: 42 },
        { id: "unreadable-session", endedAt: "not-a-date", durationSeconds: 60 },
      ],
    });
    stored.set(STUDY_STORAGE_KEY, raw);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    await screen.findByText(
      "Daymark restored the study data it could read. The untouched original is saved on this device.",
    );
    const repairedState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(repairedState.sessions).toHaveLength(1);
    expect(repairedState.sessions[0]).toMatchObject({ id: "valid-session", notes: "" });
    expect(findRecoveryCopy(raw)?.[1]).toBe(raw);
    expect(onSessionsChange).toHaveBeenLastCalledWith(repairedState.sessions);
  });

  it.each([
    ["malformed pending metadata", { pendingSession: { ...validStoredSession, taskTitle: 42 } }],
    [
      "a pending session that collides with a saved session",
      {
        sessions: [validStoredSession],
        pendingSession: validStoredSession,
      },
    ],
  ])("preserves the original before repairing %s", async (_issue, data) => {
    const raw = JSON.stringify(data);
    stored.set(STUDY_STORAGE_KEY, raw);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    await screen.findByText(
      "Daymark restored the study data it could read. The untouched original is saved on this device.",
    );
    expect(findRecoveryCopy(raw)?.[1]).toBe(raw);
    expect(stored.get(STUDY_STORAGE_KEY)).not.toBe(raw);
  });

  it("does not repair parseable data until its raw recovery copy is safely saved", async () => {
    const raw = JSON.stringify({ sessions: [{ ...validStoredSession, notes: 42 }] });
    stored.set(STUDY_STORAGE_KEY, raw);
    let recoveryWriteFails = true;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (recoveryWriteFails && key.startsWith(`${STUDY_RECOVERY_STORAGE_KEY}.`)) {
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        stored.set(key, value);
      },
    });

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    expect(screen.getByRole("alert").textContent).toContain("Timer saving is paused");
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(raw);
    expect(onSessionsChange).not.toHaveBeenCalled();

    recoveryWriteFails = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry and repair study history" }));
    await screen.findByText(
      "Daymark restored the study data it could read. The untouched original is saved on this device.",
    );

    expect(findRecoveryCopy(raw)?.[1]).toBe(raw);
    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions[0].notes).toBe("");
    expect(onSessionsChange).toHaveBeenCalled();
  });

  it("keeps unreadable JSON untouched until the user chooses to start fresh", () => {
    const raw = "{unfinished";
    stored.set(STUDY_STORAGE_KEY, raw);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(screen.getByRole("alert").textContent).toContain("not valid JSON");
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(raw);
    expect(findRecoveryCopy(raw)?.[1]).toBe(raw);

    fireEvent.click(screen.getByRole("button", { name: "Start new study history" }));

    expect(screen.queryByRole("alert")).toBeNull();
    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions).toEqual([]);
    expect(findRecoveryCopy(raw)?.[1]).toBe(raw);
  });

  it("allows missing and null legacy session metadata without recovery", () => {
    stored.set(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        sessions: [
          {
            endedAt: "2026-12-01T09:01:00.000Z",
            durationMinutes: 1,
            taskId: null,
            taskTitle: null,
            notes: null,
            subjectId: null,
            subjectName: null,
            subjectColor: null,
          },
        ],
        subjects: [],
        sessionNotes: null,
        endsAt: null,
        remainingMs: null,
        activeTaskSnapshot: null,
      }),
    );

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/1 sessions$/)).toBeTruthy();
    expect(onSessionsChange).toHaveBeenCalledWith([
      expect.objectContaining({
        durationSeconds: 60,
        notes: "",
        taskId: null,
        subjectId: null,
      }),
    ]);
  });

  it("keeps an earlier recovery copy when a later corrupt value is found", () => {
    const earlierRecovery = "previous corrupt study data";
    const currentCorruptValue = "{new corruption";
    stored.set(STUDY_RECOVERY_STORAGE_KEY, earlierRecovery);
    stored.set(STUDY_STORAGE_KEY, currentCorruptValue);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(screen.getByRole("status").textContent).toContain("recovery copy");
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(currentCorruptValue);
    expect(stored.get(STUDY_RECOVERY_STORAGE_KEY)).toBe(earlierRecovery);
    expect(findRecoveryCopy(currentCorruptValue)?.[1]).toBe(currentCorruptValue);
  });

  it("keeps storage read failures blocked until the original can be backed up", () => {
    const original = "{unreadable but retained by the device}";
    stored.set(STUDY_STORAGE_KEY, original);
    const setItem = vi.fn((key: string, value: string) => stored.set(key, value));
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => {
        if (key === STUDY_STORAGE_KEY)
          throw new DOMException("Storage unavailable", "SecurityError");
        return stored.get(key) ?? null;
      },
      setItem,
    });

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(screen.getByRole("alert").textContent).toContain(
      "could not access the saved study history",
    );
    expect(screen.getByRole("status").textContent).toContain(
      "could not read the original storage value",
    );
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(original);
    expect(setItem).not.toHaveBeenCalled();
    expect(
      (screen.getByRole("button", { name: "Start new study history" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("does not overwrite recovery history when checking for a free recovery key fails", () => {
    const original = "{corrupt focus data";
    stored.set(STUDY_STORAGE_KEY, original);
    const setItem = vi.fn((key: string, value: string) => stored.set(key, value));
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => {
        if (key.startsWith(`${STUDY_RECOVERY_STORAGE_KEY}.`)) {
          throw new DOMException("Storage unavailable", "SecurityError");
        }
        return stored.get(key) ?? null;
      },
      setItem,
    });

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(screen.getByRole("status").textContent).toContain(
      "could not verify or store a recovery copy",
    );
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(original);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("reports recovery-copy write failures and preserves the original until the user resets", () => {
    const original = "{corrupt focus data";
    stored.set(STUDY_STORAGE_KEY, original);
    let recoveryWriteFails = true;
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (recoveryWriteFails && key.startsWith(STUDY_RECOVERY_STORAGE_KEY)) {
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        stored.set(key, value);
      },
    });

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(screen.getByRole("status").textContent).toContain(
      "could not verify or store a recovery copy",
    );
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(original);
    expect(findRecoveryCopy(original)).toBeUndefined();

    recoveryWriteFails = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry recovery copy" }));
    expect(screen.getByRole("status").textContent).toContain(
      "recovery copy of the original data is saved",
    );
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(original);
    expect(findRecoveryCopy(original)?.[1]).toBe(original);

    fireEvent.click(screen.getByRole("button", { name: "Start new study history" }));
    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions).toEqual([]);
    expect(findRecoveryCopy(original)?.[1]).toBe(original);
  });

  it("allows clipboard export to safeguard history when local recovery storage is full", async () => {
    const original = "{corrupt focus data with private notes}";
    stored.set(STUDY_STORAGE_KEY, original);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key.startsWith(STUDY_RECOVERY_STORAGE_KEY)) {
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        stored.set(key, value);
      },
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    const navigatorWithClipboard = Object.create(globalThis.navigator);
    Object.defineProperty(navigatorWithClipboard, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal("navigator", navigatorWithClipboard);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    await screen.findByText(/could not verify or store a recovery copy/i);
    const startFresh = screen.getByRole("button", { name: "Start new study history" });
    expect((startFresh as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Copy recovery data" }));

    expect(await screen.findByText(/copied to your clipboard.*repair or reset/i)).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(original);
    expect((startFresh as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(startFresh);

    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions).toEqual([]);
  });

  it("requires an explicit manual-copy acknowledgement before resetting when clipboard and storage fail", async () => {
    const original = "{corrupt focus data with private notes}";
    stored.set(STUDY_STORAGE_KEY, original);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key.startsWith(STUDY_RECOVERY_STORAGE_KEY)) {
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        stored.set(key, value);
      },
    });
    const writeText = vi.fn().mockRejectedValue(new Error("Clipboard permission denied"));
    const navigatorWithClipboard = Object.create(globalThis.navigator);
    Object.defineProperty(navigatorWithClipboard, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal("navigator", navigatorWithClipboard);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    await screen.findByText(/could not verify or store a recovery copy/i);
    fireEvent.click(screen.getByRole("button", { name: "Copy recovery data" }));
    const recoveryJson = (await screen.findByRole("textbox", {
      name: "Recovery JSON",
    })) as HTMLTextAreaElement;
    expect(recoveryJson.value).toBe(original);
    expect(writeText).toHaveBeenCalledWith(original);

    const startFresh = screen.getByRole("button", { name: "Start new study history" });
    const acknowledgement = screen.getByRole("checkbox", {
      name: "I saved a copy of the original study data somewhere safe.",
    });
    expect((startFresh as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(acknowledgement);
    expect((startFresh as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(startFresh);

    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions).toEqual([]);
  });

  it("repairs partially recovered history only after clipboard export when local safety-copy writing fails", async () => {
    const original = JSON.stringify({ sessions: [{ ...validStoredSession, notes: 42 }] });
    stored.set(STUDY_STORAGE_KEY, original);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key.startsWith(STUDY_RECOVERY_STORAGE_KEY)) {
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        stored.set(key, value);
      },
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    const navigatorWithClipboard = Object.create(globalThis.navigator);
    Object.defineProperty(navigatorWithClipboard, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal("navigator", navigatorWithClipboard);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    await screen.findByText(/could not verify or store a recovery copy/i);
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(original);
    expect(screen.queryByRole("button", { name: "Repair using exported copy" })).toBeNull();
    expect(screen.getByRole("button", { name: "Retry and repair study history" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy recovery data" }));
    expect(await screen.findByText(/copied to your clipboard.*repair or reset/i)).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(original);
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(original);

    fireEvent.click(screen.getByRole("button", { name: "Repair using exported copy" }));
    expect(await screen.findByText(/untouched original is saved on this device/i)).toBeTruthy();
    const repaired = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(repaired.sessions[0].notes).toBe("");
    expect(stored.get(STUDY_STORAGE_KEY)).not.toBe(original);
  });

  it("requires manual-save acknowledgement before repairing when clipboard and safety-copy writes fail", async () => {
    const original = JSON.stringify({ sessions: [{ ...validStoredSession, notes: 42 }] });
    stored.set(STUDY_STORAGE_KEY, original);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (key.startsWith(STUDY_RECOVERY_STORAGE_KEY)) {
          throw new DOMException("Storage quota exceeded", "QuotaExceededError");
        }
        stored.set(key, value);
      },
    });
    const writeText = vi.fn().mockRejectedValue(new Error("Clipboard permission denied"));
    const navigatorWithClipboard = Object.create(globalThis.navigator);
    Object.defineProperty(navigatorWithClipboard, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal("navigator", navigatorWithClipboard);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    await screen.findByText(/could not verify or store a recovery copy/i);
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(original);
    fireEvent.click(screen.getByRole("button", { name: "Copy recovery data" }));
    const recoveryJson = (await screen.findByRole("textbox", {
      name: "Recovery JSON",
    })) as HTMLTextAreaElement;
    expect(recoveryJson.value).toBe(original);
    expect(writeText).toHaveBeenCalledWith(original);
    expect(screen.queryByRole("button", { name: "Repair using exported copy" })).toBeNull();
    expect(screen.getByRole("button", { name: "Retry and repair study history" })).toBeTruthy();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "I saved a copy of the original study data somewhere safe.",
      }),
    );
    expect(stored.get(STUDY_STORAGE_KEY)).toBe(original);
    fireEvent.click(screen.getByRole("button", { name: "Repair using exported copy" }));

    expect(await screen.findByText(/untouched original is saved on this device/i)).toBeTruthy();
    const repaired = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(repaired.sessions[0].notes).toBe("");
    expect(stored.get(STUDY_STORAGE_KEY)).not.toBe(original);
  });

  it("copies exact recovery data only on request and retains the local copy", async () => {
    const original = JSON.stringify({
      sessions: [{ ...validStoredSession, notes: 42 }],
    });
    stored.set(STUDY_STORAGE_KEY, original);
    const writeText = vi.fn().mockResolvedValue(undefined);
    const navigatorWithClipboard = Object.create(globalThis.navigator);
    Object.defineProperty(navigatorWithClipboard, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal("navigator", navigatorWithClipboard);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(writeText).not.toHaveBeenCalled();
    expect(screen.getByText(/private study notes and task details/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy original study data" }));

    expect(
      await screen.findByText(
        "Original study data copied to your clipboard. The local recovery copy is still saved.",
      ),
    ).toBeTruthy();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(original);
    expect(findRecoveryCopy(original)?.[1]).toBe(original);
    expect(stored.get(STUDY_STORAGE_KEY)).not.toBe(original);
    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions[0].notes).toBe("");
  });

  it("shows a manual recovery-data fallback only after clipboard copy fails", async () => {
    const original = JSON.stringify({ sessions: [{ ...validStoredSession, notes: 42 }] });
    stored.set(STUDY_STORAGE_KEY, original);
    const writeText = vi.fn().mockRejectedValue(new Error("Clipboard permission denied"));
    const navigatorWithClipboard = Object.create(globalThis.navigator);
    Object.defineProperty(navigatorWithClipboard, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    vi.stubGlobal("navigator", navigatorWithClipboard);

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    expect(screen.queryByRole("textbox", { name: "Recovery JSON" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copy original study data" }));

    expect(
      await screen.findByText(
        "Couldn’t copy the original data. The local recovery copy is still saved.",
      ),
    ).toBeTruthy();
    const recoveryJson = (await screen.findByRole("textbox", {
      name: "Recovery JSON",
    })) as HTMLTextAreaElement;
    expect(recoveryJson.readOnly).toBe(true);
    expect(recoveryJson.value).toBe(original);
    expect(
      screen.getByText("Click the box, press Ctrl+A, then Ctrl+C to copy the original data."),
    ).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(original);
    expect(findRecoveryCopy(original)?.[1]).toBe(original);
    expect(stored.get(STUDY_STORAGE_KEY)).not.toBe(original);
    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions[0].notes).toBe("");
  });

  it("keeps the linked task on a running session when Planner changes the visible date range", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
    const task = {
      id: "task-from-december",
      date: "2026-12-01",
      title: "Review biology",
      details: null,
      completed: false,
      createdAt: "2026-12-01T09:00:00.000Z",
      updatedAt: "2026-12-01T09:00:00.000Z",
    };
    const view = render(<FocusPage tasks={[task]} onSessionsChange={onSessionsChange} />);
    fireEvent.change(screen.getByRole("combobox", { name: /Task/ }), {
      target: { value: task.id },
    });
    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    act(() => vi.advanceTimersByTime(65_000));

    view.rerender(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    expect(screen.getByRole("option", { name: "Review biology" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));

    const pending = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").pendingSession;
    expect(pending.taskId).toBe(task.id);
    expect(pending.taskTitle).toBe(task.title);
    await act(async () => {
      fireEvent.submit(
        screen.getByRole("textbox", { name: "Study session notes" }).closest("form")!,
      );
    });
    const savedSession = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").sessions[0];
    expect(savedSession.taskId).toBe(task.id);
    expect(savedSession.taskTitle).toBe(task.title);
  });

  it("clears a restored pending form when that session is already saved", () => {
    const duplicate = {
      id: "saved-session",
      startedAt: "2026-12-01T10:00:00.000Z",
      endedAt: "2026-12-01T10:05:00.000Z",
      durationSeconds: 300,
      taskId: null,
      taskTitle: null,
      notes: "Already saved",
      subjectId: null,
      subjectName: null,
      subjectColor: null,
    };
    const { notes: _notes, ...pendingSession } = duplicate;
    stored.set(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        style: "stopwatch",
        mode: "focus",
        remainingMs: 0,
        endsAt: null,
        startedAt: null,
        taskId: "",
        subjectId: "",
        subjects: [],
        sessions: [duplicate],
        pendingSession,
        sessionNotes: "Draft that should not duplicate",
      }),
    );

    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    expect(screen.queryByRole("textbox", { name: "Study session notes" })).toBeNull();
    const savedState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(savedState.sessions).toHaveLength(1);
    expect(savedState.pendingSession).toBeNull();
    expect(savedState.sessionNotes).toBe("");
  });

  it("uses the configured Pomodoro deadline when the end check runs late", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00"));
    stored.set(
      FOCUS_TIMER_PREFERENCES_KEY,
      JSON.stringify({ focusMinutes: 5, breakMinutes: 5, endSound: "none" }),
    );
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Pomodoro" }));
    fireEvent.click(screen.getByRole("button", { name: /Start focus/ }));

    const runningState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    const configuredEndAt = runningState.endsAt as number;
    vi.setSystemTime(configuredEndAt + 5000);
    act(() => vi.advanceTimersByTime(1000));

    const finishedState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(screen.getByRole("textbox", { name: "Study session notes" })).toBeTruthy();
    expect(finishedState.pendingSession.endedAt).toBe(new Date(configuredEndAt).toISOString());
    expect(finishedState.pendingSession.activeSegments).toEqual([
      {
        startedAt: runningState.startedAt,
        endedAt: new Date(configuredEndAt).toISOString(),
      },
    ]);
  });

  it("reconstructs a legacy running timer's current interval without inventing full-session tracking", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:30:00.000Z"));
    stored.set(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        style: "stopwatch",
        mode: "focus",
        remainingMs: 300_000,
        endsAt: new Date("2026-12-01T10:20:00.000Z").getTime(),
        startedAt: "2026-12-01T10:00:00.000Z",
        sessions: [],
      }),
    );
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    const migrated = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(migrated.activeSegmentStartedAt).toBe("2026-12-01T10:25:00.000Z");
    expect(migrated.segmentTrackingAvailable).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    const pending = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").pendingSession;
    expect(pending.durationSeconds).toBe(600);
    expect(pending.startedAt).toBe("2026-12-01T10:00:00.000Z");
    expect(pending).not.toHaveProperty("activeSegments");
  });

  it("derives a resumed legacy Pomodoro interval from its deadline and remaining time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:30:00.000Z"));
    stored.set(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        style: "pomodoro",
        mode: "focus",
        remainingMs: 20 * 60_000,
        endsAt: new Date("2026-12-01T10:50:00.000Z").getTime(),
        startedAt: "2026-12-01T10:00:00.000Z",
        sessions: [],
      }),
    );
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    const migrated = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(migrated.activeSegmentStartedAt).toBe("2026-12-01T10:30:00.000Z");
    expect(migrated.segmentTrackingAvailable).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    const pending = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").pendingSession;
    expect(pending.durationSeconds).toBe(300);
    expect(pending).not.toHaveProperty("activeSegments");
  });

  it("keeps exact segment tracking for an unpaused legacy running timer", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:05:00.000Z"));
    stored.set(
      STUDY_STORAGE_KEY,
      JSON.stringify({
        style: "stopwatch",
        mode: "focus",
        remainingMs: 0,
        endsAt: new Date("2026-12-01T10:00:00.000Z").getTime(),
        startedAt: "2026-12-01T10:00:00.000Z",
        sessions: [],
      }),
    );
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    const migrated = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(migrated.segmentTrackingAvailable).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));
    const pending = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").pendingSession;
    expect(pending.activeSegments).toEqual([
      {
        startedAt: "2026-12-01T10:00:00.000Z",
        endedAt: "2026-12-01T10:05:00.000Z",
      },
    ]);
  });

  it("loads a missing legacy deadline and repairs a nonnumeric stored deadline", async () => {
    for (const endsAt of [undefined, "not-a-number"]) {
      stored.clear();
      onSessionsChange.mockClear();
      const original = JSON.stringify({
        style: "stopwatch",
        mode: "focus",
        remainingMs: 0,
        ...(endsAt === undefined ? {} : { endsAt }),
        startedAt: "2026-12-01T10:00:00.000Z",
        sessions: [],
      });
      stored.set(STUDY_STORAGE_KEY, original);
      const view = render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

      if (endsAt === undefined) {
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
        expect(screen.getByRole("button", { name: /Resume stopwatch/ })).toBeTruthy();
        expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").endsAt).toBeNull();
      } else {
        expect(
          await screen.findByText(
            "Daymark restored the study data it could read. The untouched original is saved on this device.",
          ),
        ).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").endsAt).toBeNull();
        expect(findRecoveryCopy(original)?.[1]).toBe(original);
        expect(onSessionsChange).toHaveBeenCalledWith([]);
      }
      view.unmount();
    }
  });

  it("keeps pause and resume intervals separate across midnight", () => {
    vi.useFakeTimers();
    const localStart = new Date(2026, 11, 1, 23, 59, 50);
    vi.setSystemTime(localStart);
    const firstMount = render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    act(() => vi.advanceTimersByTime(20_000));
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").closedSegments).toHaveLength(1);
    firstMount.unmount();
    act(() => vi.advanceTimersByTime(30_000));
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Resume stopwatch/ }));
    act(() => vi.advanceTimersByTime(40_000));
    fireEvent.click(screen.getByRole("button", { name: "Finish session" }));

    const pending = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}").pendingSession;
    expect(pending.activeSegments).toEqual([
      {
        startedAt: localStart.toISOString(),
        endedAt: new Date(localStart.getTime() + 20_000).toISOString(),
      },
      {
        startedAt: new Date(localStart.getTime() + 50_000).toISOString(),
        endedAt: new Date(localStart.getTime() + 90_000).toISOString(),
      },
    ]);
    expect(pending.durationSeconds).toBe(60);

    const dayKey = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const nextDay = new Date(
      localStart.getFullYear(),
      localStart.getMonth(),
      localStart.getDate() + 1,
    );
    const [normalized] = normalizeStudySessions([pending]);
    expect(studySessionSliceForDate(normalized, dayKey(localStart))?.durationSeconds).toBe(10);
    expect(studySessionSliceForDate(normalized, dayKey(nextDay))?.durationSeconds).toBe(50);
  });
});
