import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FocusPage } from "../components/FocusPage";
import { FocusTimerSettings } from "../components/FocusTimerSettings";
import {
  FOCUS_TIMER_PREFERENCES_KEY,
  normalizeFocusTimerPreferences,
} from "../domain/focusTimerPreferences";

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
});
