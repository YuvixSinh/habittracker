import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FocusPage } from "../components/FocusPage";
import { FocusTimerSettings } from "../components/FocusTimerSettings";
import {
  FOCUS_TIMER_PREFERENCES_KEY,
  normalizeFocusTimerPreferences,
} from "../domain/focusTimerPreferences";
import { STUDY_STORAGE_KEY } from "../domain/studySessions";

const stored = new Map<string, string>();
const onSessionsChange = vi.fn();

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
    fireEvent.click(screen.getByRole("button", { name: "Pomodoro" }));
    fireEvent.click(screen.getByRole("button", { name: "Increase focus time" }));

    expect(screen.getByRole("button", { name: "Focus · 26 min" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /26:00 remaining/ })).toBeTruthy();
    expect(JSON.parse(stored.get(FOCUS_TIMER_PREFERENCES_KEY) ?? "{}").focusMinutes).toBe(26);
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
    fireEvent.click(screen.getByRole("button", { name: /Resume focus/ }));

    const runningState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    const configuredEndAt = runningState.endsAt as number;
    vi.setSystemTime(configuredEndAt + 5000);
    act(() => vi.advanceTimersByTime(1000));

    const finishedState = JSON.parse(stored.get(STUDY_STORAGE_KEY) ?? "{}");
    expect(screen.getByRole("textbox", { name: "Study session notes" })).toBeTruthy();
    expect(finishedState.pendingSession.endedAt).toBe(new Date(configuredEndAt).toISOString());
  });
});
