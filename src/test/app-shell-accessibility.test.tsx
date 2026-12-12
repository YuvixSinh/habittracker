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

async function renderReadyApp() {
  vi.useFakeTimers();
  render(<App />);
  fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
    target: { value: "Alex" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  act(() => vi.advanceTimersByTime(4500));
  await act(async () => {});
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Daymark shell accessibility", () => {
  it("exposes the selected habit mode and labels a custom end date", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Habits" }));
    fireEvent.click(screen.getByRole("button", { name: "Add habit" }));

    const dialog = screen.getByRole("dialog", { name: "Add a habit" });
    const checkOff = within(dialog).getByRole("button", { name: /Check off/ });
    const countTowardTarget = within(dialog).getByRole("button", {
      name: /Count toward a target/,
    });
    expect(checkOff.getAttribute("aria-pressed")).toBe("true");
    expect(countTowardTarget.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(countTowardTarget);
    expect(checkOff.getAttribute("aria-pressed")).toBe("false");
    expect(countTowardTarget.getAttribute("aria-pressed")).toBe("true");

    fireEvent.change(within(dialog).getByLabelText("Tracking period"), {
      target: { value: "custom" },
    });
    const endDate = within(dialog).getByLabelText("Habit end date") as HTMLInputElement;
    expect(endDate.type).toBe("date");
  });

  it("announces the selected capture kind in both capture controls", async () => {
    const habit = {
      id: "habit-capture-a11y",
      name: "Read daily",
      target: null,
      unit: null,
      color: "#89A9CC",
      startsOn: todayKey,
      endsOn: null,
      archivedAt: null,
      createdAt: `${todayKey}T09:00:00.000Z`,
      updatedAt: `${todayKey}T09:00:00.000Z`,
    };
    invokeMock.mockImplementation(async (command: string) => {
      switch (command) {
        case "habit_list":
          return [habit];
        case "habit_entries_list":
        case "mood_entries_list":
        case "mood_entries_list_range":
        case "todo_items_list":
        case "daily_captures_list":
        case "calendar_events_list":
          return [];
        case "journal_entry_get":
          return null;
        default:
          return undefined;
      }
    });
    await renderReadyApp();
    fireEvent.click(screen.getByRole("tab", { name: "Habits" }));

    const dashboardCapture = screen.getAllByRole("group", { name: "Capture type" })[0];
    const dashboardMoment = within(dashboardCapture).getByRole("button", { name: "Moment" });
    expect(
      within(dashboardCapture)
        .getByRole("button", { name: "Thought" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(dashboardMoment);
    expect(dashboardMoment.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Journal" }));
    const journalCapture = screen.getByRole("group", { name: "Capture type" });
    expect(
      within(journalCapture).getByRole("button", { name: "Moment" }).getAttribute("aria-pressed"),
    ).toBe("true");
    const reminder = within(journalCapture).getByRole("button", { name: "Reminder" });
    fireEvent.click(reminder);
    expect(reminder.getAttribute("aria-pressed")).toBe("true");
  });

  it("moves focus and announces a day opened from the habits calendar", async () => {
    const habit = {
      id: "habit-calendar-focus",
      name: "Read daily",
      target: null,
      unit: null,
      color: "#89A9CC",
      startsOn: todayKey,
      endsOn: null,
      archivedAt: null,
      createdAt: `${todayKey}T09:00:00.000Z`,
      updatedAt: `${todayKey}T09:00:00.000Z`,
    };
    invokeMock.mockImplementation(async (command: string) => {
      switch (command) {
        case "habit_list":
          return [habit];
        case "habit_entries_list":
        case "mood_entries_list":
        case "mood_entries_list_range":
        case "todo_items_list":
        case "daily_captures_list":
        case "calendar_events_list":
          return [];
        case "journal_entry_get":
          return null;
        default:
          return undefined;
      }
    });
    await renderReadyApp();
    fireEvent.click(screen.getByRole("tab", { name: "Habits" }));

    const dateButton = document.querySelector<HTMLButtonElement>(".day-header-button");
    expect(dateButton).not.toBeNull();
    await act(async () => {
      fireEvent.click(dateButton as HTMLButtonElement);
      await Promise.resolve();
    });

    const pageContent = document.querySelector("main.main-content");
    expect(pageContent?.getAttribute("data-page")).toBe("today");
    expect(document.activeElement).toBe(pageContent);
    expect(screen.getByText("Page changed to Day detail.")).toBeTruthy();
  });

  it("contains keyboard focus in the habit-delete alert and restores the opener", async () => {
    const habit = {
      id: "habit-delete-a11y",
      name: "Meditate",
      target: null,
      unit: null,
      color: "#89A9CC",
      startsOn: todayKey,
      endsOn: null,
      archivedAt: null,
      createdAt: `${todayKey}T09:00:00.000Z`,
      updatedAt: `${todayKey}T09:00:00.000Z`,
    };
    invokeMock.mockImplementation(async (command: string) => {
      switch (command) {
        case "habit_list":
          return [habit];
        case "habit_entries_list":
        case "mood_entries_list_range":
        case "todo_items_list":
        case "daily_captures_list":
        case "calendar_events_list":
          return [];
        case "mood_entries_list":
          return [];
        case "journal_entry_get":
          return null;
        default:
          return undefined;
      }
    });
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Habits" }));
    const opener = screen.getByRole("button", { name: /^Delete$/ });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("alertdialog", { name: "Delete this habit?" });
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    const confirm = within(dialog).getByRole("button", { name: "Delete habit" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(confirm);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("moves focus to the page after deleting the habit that opened the alert", async () => {
    const habit = {
      id: "habit-delete-focus",
      name: "Meditate",
      target: null,
      unit: null,
      color: "#89A9CC",
      startsOn: todayKey,
      endsOn: null,
      archivedAt: null,
      createdAt: `${todayKey}T09:00:00.000Z`,
      updatedAt: `${todayKey}T09:00:00.000Z`,
    };
    let deleted = false;
    invokeMock.mockImplementation(async (command: string) => {
      switch (command) {
        case "habit_archive_expired":
          return undefined;
        case "habit_list":
          return deleted ? [] : [habit];
        case "habit_delete":
          deleted = true;
          return undefined;
        case "habit_entries_list":
        case "mood_entries_list_range":
        case "todo_items_list":
        case "daily_captures_list":
        case "calendar_events_list":
          return [];
        case "mood_entries_list":
          return [];
        case "journal_entry_get":
          return null;
        default:
          return undefined;
      }
    });
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Habits" }));
    const opener = screen.getByRole("button", { name: /^Delete$/ });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("alertdialog", { name: "Delete this habit?" });
    const confirm = within(dialog).getByRole("button", { name: "Delete habit" });
    await act(async () => {
      fireEvent.click(confirm);
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Delete$/ })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("announces a habit deletion failure inside the confirmation alert", async () => {
    const habit = {
      id: "habit-delete-failure",
      name: "Meditate",
      target: null,
      unit: null,
      color: "#89A9CC",
      startsOn: todayKey,
      endsOn: null,
      archivedAt: null,
      createdAt: `${todayKey}T09:00:00.000Z`,
      updatedAt: `${todayKey}T09:00:00.000Z`,
    };
    invokeMock.mockImplementation(async (command: string) => {
      switch (command) {
        case "habit_list":
          return [habit];
        case "habit_delete":
          throw new Error("Could not delete this habit.");
        case "habit_entries_list":
        case "mood_entries_list":
        case "mood_entries_list_range":
        case "todo_items_list":
        case "daily_captures_list":
        case "calendar_events_list":
          return [];
        case "journal_entry_get":
          return null;
        default:
          return undefined;
      }
    });
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Habits" }));
    fireEvent.click(screen.getByRole("button", { name: /^Delete$/ }));

    const dialog = screen.getByRole("alertdialog", { name: "Delete this habit?" });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete habit" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(within(dialog).getByRole("alert").textContent).toBe("Could not delete this habit.");
    expect(
      (within(dialog).getByRole("button", { name: "Delete habit" }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(screen.getByRole("alertdialog", { name: "Delete this habit?" })).toBe(dialog);
  });

  it("Escape cancels only the nested delete alert inside the habit editor", async () => {
    const habit = {
      id: "habit-nested-delete-cancel",
      name: "Meditate",
      target: null,
      unit: null,
      color: "#89A9CC",
      startsOn: todayKey,
      endsOn: null,
      archivedAt: null,
      createdAt: `${todayKey}T09:00:00.000Z`,
      updatedAt: `${todayKey}T09:00:00.000Z`,
    };
    invokeMock.mockImplementation(async (command: string) => {
      switch (command) {
        case "habit_list":
          return [habit];
        case "habit_entries_list":
        case "mood_entries_list_range":
        case "todo_items_list":
        case "daily_captures_list":
        case "calendar_events_list":
          return [];
        case "mood_entries_list":
          return [];
        case "journal_entry_get":
          return null;
        default:
          return undefined;
      }
    });
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Habits" }));
    const editOpener = screen.getByRole("button", { name: "Edit" });
    editOpener.focus();
    fireEvent.click(editOpener);
    const editor = screen.getByRole("dialog", { name: "Edit habit" });
    const deleteButton = within(editor).getByRole("button", { name: "Delete Meditate" });
    deleteButton.focus();
    fireEvent.click(deleteButton);

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("dialog", { name: "Edit habit" })).toBe(editor);
    expect(document.activeElement).toBe(deleteButton);
  });

  it("returns focus to the page when confirming deletion closes the habit editor", async () => {
    const habit = {
      id: "habit-nested-delete-confirm",
      name: "Meditate",
      target: null,
      unit: null,
      color: "#89A9CC",
      startsOn: todayKey,
      endsOn: null,
      archivedAt: null,
      createdAt: `${todayKey}T09:00:00.000Z`,
      updatedAt: `${todayKey}T09:00:00.000Z`,
    };
    let deleted = false;
    invokeMock.mockImplementation(async (command: string) => {
      switch (command) {
        case "habit_list":
          return deleted ? [] : [habit];
        case "habit_delete":
          deleted = true;
          return undefined;
        case "habit_archive_expired":
          return undefined;
        case "habit_entries_list":
        case "mood_entries_list_range":
        case "todo_items_list":
        case "daily_captures_list":
        case "calendar_events_list":
          return [];
        case "mood_entries_list":
          return [];
        case "journal_entry_get":
          return null;
        default:
          return undefined;
      }
    });
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Habits" }));
    const editOpener = screen.getByRole("button", { name: "Edit" });
    editOpener.focus();
    fireEvent.click(editOpener);
    const editor = screen.getByRole("dialog", { name: "Edit habit" });
    const deleteButton = within(editor).getByRole("button", { name: "Delete Meditate" });
    deleteButton.focus();
    fireEvent.click(deleteButton);
    const deleteDialog = screen.getByRole("alertdialog", { name: "Delete this habit?" });

    await act(async () => {
      fireEvent.click(within(deleteDialog).getByRole("button", { name: "Delete habit" }));
      for (let index = 0; index < 10; index += 1) await Promise.resolve();
    });
    act(() => vi.advanceTimersByTime(160));
    await act(async () => {});

    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Edit habit" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("contains keyboard focus in the habit editor and restores its opener", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Habits" }));
    const opener = screen.getByRole("button", { name: "Add habit" });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Add a habit" });
    const nameInput = within(dialog).getByLabelText("Habit name");
    const save = within(dialog).getByRole("button", { name: "Save habit" });
    expect(document.activeElement).toBe(nameInput);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(save);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(nameInput);
    fireEvent.keyDown(document, { key: "Escape" });
    act(() => vi.advanceTimersByTime(160));
    await act(async () => {});

    expect(screen.queryByRole("dialog", { name: "Add a habit" })).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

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

  it("uses roving focus and arrow-key selection in mood, energy, and activity groups", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Day detail" }));
    fireEvent.click(screen.getByRole("button", { name: "09:00, mood 7, energy 6" }));

    const moodGroup = screen.getByRole("radiogroup", { name: "Mood score" });
    const moodSeven = within(moodGroup).getByRole("radio", { name: /7.*Bright/ });
    expect(moodSeven.tabIndex).toBe(0);
    fireEvent.keyDown(moodSeven, { key: "ArrowRight" });
    const moodEight = within(moodGroup).getByRole("radio", { name: /8.*Great/ });
    expect(document.activeElement).toBe(moodEight);
    expect(moodEight.getAttribute("aria-checked")).toBe("true");
    expect(moodSeven.tabIndex).toBe(-1);

    const energyGroup = screen.getByRole("radiogroup", { name: "Energy score" });
    const energySix = within(energyGroup).getByRole("radio", { name: /6.*Good/ });
    fireEvent.keyDown(energySix, { key: "ArrowUp" });
    const energyFive = within(energyGroup).getByRole("radio", { name: /5.*Steady/ });
    expect(document.activeElement).toBe(energyFive);
    expect(energyFive.getAttribute("aria-checked")).toBe("true");

    const activityGroup = screen.getByRole("radiogroup", { name: "Activity" });
    const focusedWork = within(activityGroup).getByRole("radio", { name: "Focused work" });
    expect(focusedWork.tabIndex).toBe(0);
    fireEvent.keyDown(focusedWork, { key: "ArrowDown" });
    const moving = within(activityGroup).getByRole("radio", { name: "Moving" });
    expect(document.activeElement).toBe(moving);
    expect(moving.getAttribute("aria-checked")).toBe("true");
  });

  it("treats mood check-in as a keyboard modal and restores the hour opener", async () => {
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Day detail" }));
    const opener = screen.getByRole("button", { name: "09:00, mood 7, energy 6" });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("dialog", { name: "09:00 check-in" });
    const selectedMood = within(dialog).getByRole("radio", { name: /7.*Bright/ });
    expect(document.activeElement).toBe(selectedMood);
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(
      within(dialog).getByRole("button", { name: "Save check-in" }),
    );
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(selectedMood);

    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(screen.queryByRole("dialog", { name: "What would you like to do?" })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    act(() => vi.advanceTimersByTime(160));
    await act(async () => {});

    expect(screen.queryByRole("dialog", { name: "09:00 check-in" })).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
