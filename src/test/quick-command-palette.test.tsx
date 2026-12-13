import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type QuickCommand, QuickCommandPalette } from "../components/QuickCommandPalette";

function PaletteHarness({ commands }: { commands: QuickCommand[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open quick actions
      </button>
      {open && <QuickCommandPalette commands={commands} onClose={() => setOpen(false)} />}
    </>
  );
}

afterEach(cleanup);

describe("quick command palette", () => {
  it("filters commands, navigates with arrows, runs the selection, and restores focus", () => {
    const openDaily = vi.fn();
    const createTask = vi.fn();
    const createMood = vi.fn();
    const commands: QuickCommand[] = [
      {
        id: "daily",
        title: "Open daily page",
        keywords: ["journal", "today"],
        onSelect: openDaily,
      },
      { id: "task", title: "Create task", keywords: ["todo", "plan"], onSelect: createTask },
      {
        id: "mood",
        title: "Add a mood check-in",
        keywords: ["energy", "feeling"],
        onSelect: createMood,
      },
    ];

    render(<PaletteHarness commands={commands} />);
    const opener = screen.getByRole("button", { name: "Open quick actions" });
    opener.focus();
    fireEvent.click(opener);

    const search = screen.getByRole("combobox", { name: "Search actions" });
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "a" } });
    const results = screen.getByRole("listbox", { name: "Available actions" });
    const options = within(results).getAllByRole("option");
    expect(options).toHaveLength(3);
    expect((options[2] as HTMLElement).style.animationDelay).toBe("48ms");

    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(
      within(results).getByRole("option", { name: "Create task" }).getAttribute("aria-selected"),
    ).toBe("true");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(
      within(results)
        .getByRole("option", { name: "Add a mood check-in" })
        .getAttribute("aria-selected"),
    ).toBe("true");
    fireEvent.keyDown(search, { key: "ArrowUp" });
    fireEvent.keyDown(search, { key: "Enter" });

    expect(createTask).toHaveBeenCalledTimes(1);
    expect(createMood).not.toHaveBeenCalled();
    expect(openDaily).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("shows an empty state and closes on Escape while keeping focus contained", () => {
    render(
      <PaletteHarness commands={[{ id: "daily", title: "Open daily page", onSelect: vi.fn() }]} />,
    );
    const opener = screen.getByRole("button", { name: "Open quick actions" });
    opener.focus();
    fireEvent.click(opener);

    const search = screen.getByRole("combobox", { name: "Search actions" });
    fireEvent.change(search, { target: { value: "not found" } });
    expect(screen.getByRole("status").textContent).toContain("No actions found");

    const closeButton = screen.getByRole("button", { name: "Close command palette" });
    closeButton.focus();
    fireEvent.keyDown(closeButton, { key: "Tab" });
    expect(document.activeElement).toBe(search);
    fireEvent.keyDown(search, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
