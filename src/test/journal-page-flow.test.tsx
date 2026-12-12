import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: () => false }));

import App from "../App";
import { formatLocalDate } from "../domain/dates";

type MockArgs = {
  date?: string;
  input?: { date?: string; content?: string };
};

let savedEntry: { id: string; date: string; content: string } | null;
let rejectJournalSave: boolean;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 12, 12, 0, 0));
  window.localStorage.clear();
  window.localStorage.setItem("daymark.name", "Alex");
  savedEntry = null;
  rejectJournalSave = false;
  invokeMock.mockImplementation(async (command: string, args?: MockArgs) => {
    switch (command) {
      case "habit_archive_expired":
      case "daily_capture_create":
      case "daily_capture_update":
      case "daily_capture_delete":
      case "todo_item_create":
      case "todo_item_update":
      case "todo_item_delete":
        return undefined;
      case "habit_list":
      case "habit_entries_list":
      case "mood_entries_list":
      case "mood_entries_list_range":
      case "todo_items_list":
      case "daily_captures_list":
      case "calendar_events_list":
        return [];
      case "journal_entry_get":
        return savedEntry?.date === args?.date ? savedEntry : null;
      case "journal_entry_upsert":
        if (rejectJournalSave) throw new Error("Journal storage is unavailable.");
        savedEntry = {
          id: "journal-entry",
          date: String(args?.input?.date),
          content: String(args?.input?.content),
        };
        return savedEntry;
      case "journal_entry_delete":
        savedEntry = null;
        return undefined;
      default:
        return undefined;
    }
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

async function renderReadyApp() {
  render(<App />);
  await act(async () => {
    vi.advanceTimersByTime(4500);
  });
  await act(async () => {});
}

async function openJournalEditor() {
  fireEvent.click(screen.getByRole("button", { name: "Journal" }));
  await act(async () => {});
  const editor = screen.getByRole("textbox", {
    name: "Daily journal entry",
  }) as HTMLTextAreaElement;
  expect(editor.disabled).toBe(false);
  return editor;
}

describe("journal page save and restore flow", () => {
  it("saves only on request and restores the entry after navigating away and back", async () => {
    await renderReadyApp();
    const editor = await openJournalEditor();
    editor.focus();
    fireEvent.change(editor, { target: { value: "A note to remember" } });

    // Journal drafts stay in the editor while the user pauses; idle time must
    // neither blur the textarea nor silently persist the draft.
    expect(document.activeElement).toBe(editor);
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(document.activeElement).toBe(editor);
    expect(savedEntry).toBeNull();
    expect(invokeMock.mock.calls.some(([command]) => command === "journal_entry_upsert")).toBe(
      false,
    );
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await act(async () => {});
    expect(savedEntry?.content).toBe("A note to remember");

    cleanup();
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Journal" }));
    await act(async () => {});
    const restoredEditor = screen.getByRole("textbox", {
      name: "Daily journal entry",
    }) as HTMLTextAreaElement;
    expect(restoredEditor.value).toBe("A note to remember");
    expect(
      invokeMock.mock.calls.filter(([command]) => command === "journal_entry_get").length,
    ).toBe(2);
    expect(savedEntry?.date).toBe(formatLocalDate(new Date()));
  });

  it("saves a dirty draft before leaving the journal page", async () => {
    await renderReadyApp();
    const editor = await openJournalEditor();
    fireEvent.change(editor, { target: { value: "Saved while changing pages" } });
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await act(async () => {});

    expect(savedEntry?.content).toBe("Saved while changing pages");
    expect(screen.getByRole("main").getAttribute("data-page")).toBe("dashboard");

    fireEvent.click(screen.getByRole("button", { name: "Journal" }));
    await act(async () => {});
    expect(
      (screen.getByRole("textbox", { name: "Daily journal entry" }) as HTMLTextAreaElement).value,
    ).toBe("Saved while changing pages");
  });

  it("keeps the journal open with the draft when saving before navigation fails", async () => {
    rejectJournalSave = true;
    await renderReadyApp();
    const editor = await openJournalEditor();
    fireEvent.change(editor, { target: { value: "Keep this unsaved draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Dashboard" }));
    await act(async () => {});

    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Journal" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(
      (screen.getByRole("textbox", { name: "Daily journal entry" }) as HTMLTextAreaElement).value,
    ).toBe("Keep this unsaved draft");
  });
});
