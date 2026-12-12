import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FocusPage } from "../components/FocusPage";
import { FOCUS_TIMER_PREFERENCES_KEY } from "../domain/focusTimerPreferences";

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

describe("Focus timer accessibility announcements", () => {
  it("exposes timer semantics and announces start, minute milestones, and pause without per-second chatter", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    const timer = screen.getByRole("timer", { name: "Study timer" });
    const status = screen.getByRole("status");
    expect(timer.textContent).toBe("00:00 elapsed");
    expect(status.textContent).toBe("");

    fireEvent.click(screen.getByRole("button", { name: /Start stopwatch/ }));
    expect(status.textContent).toBe("Study timer started.");

    act(() => vi.advanceTimersByTime(59_000));
    expect(status.textContent).toBe("Study timer started.");
    act(() => vi.advanceTimersByTime(1_000));
    expect(status.textContent).toBe("Study timer: 1 minute elapsed.");
    act(() => vi.advanceTimersByTime(30_000));
    expect(status.textContent).toBe("Study timer: 1 minute elapsed.");

    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(status.textContent).toBe("Study timer paused at 01:30 elapsed.");
  });

  it("announces Pomodoro minute changes and completion", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00.000Z"));
    stored.set(
      FOCUS_TIMER_PREFERENCES_KEY,
      JSON.stringify({ focusMinutes: 5, breakMinutes: 1, endSound: "none" }),
    );
    render(<FocusPage tasks={[]} onSessionsChange={onSessionsChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Pomodoro" }));
    fireEvent.click(screen.getByRole("button", { name: /Resume focus/ }));
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Focus timer started.");

    act(() => vi.advanceTimersByTime(60_000));
    expect(status.textContent).toBe("Focus timer: 4 minutes remaining.");
    act(() => vi.advanceTimersByTime(4 * 60_000));

    expect(status.textContent).toBe(
      "Focus interval complete. Your study session is ready to save.",
    );
    expect(screen.getByRole("textbox", { name: "Study session notes" })).toBeTruthy();
  });
});
