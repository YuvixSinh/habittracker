import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: () => false }));

import App from "../App";

const today = new Date();
const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

beforeEach(() => {
  window.localStorage.clear();
  invokeMock.mockImplementation(async (command: string) => {
    switch (command) {
      case "habit_archive_expired":
        return undefined;
      case "habit_list":
      case "habit_entries_list":
      case "mood_entries_list_range":
      case "todo_items_list":
      case "daily_captures_list":
      case "calendar_events_list":
        return [];
      case "mood_entries_list":
        return [
          {
            id: "mood-today-9",
            date: todayKey,
            hour: 9,
            mood: 7,
            energy: 6,
            note: null,
            activity: "Focused work",
            createdAt: `${todayKey}T09:00:00.000Z`,
            updatedAt: `${todayKey}T09:00:00.000Z`,
          },
        ];
      case "journal_entry_get":
        return null;
      default:
        return undefined;
    }
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Daymark shell accessibility", () => {
  it("exposes daily mood chart points to keyboard and assistive technology users", async () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
      target: { value: "Alex" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    act(() => vi.advanceTimersByTime(4500));
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: "Day detail" }));
    const chart = screen.getByRole("group", {
      name: `Mood and energy scores by hour for ${todayKey}`,
    });
    const point = within(chart).getByRole("button", {
      name: "09:00 · mood 7 out of 10 · energy 6 out of 10",
    });
    fireEvent.keyDown(point, { key: "Enter" });

    expect(screen.getByText("09:00 · Mood 7 · Energy 6")).toBeTruthy();
    fireEvent.click(point);
    fireEvent.mouseLeave(point);
    expect(screen.getByText("09:00 · Mood 7 · Energy 6")).toBeTruthy();
  });
});
