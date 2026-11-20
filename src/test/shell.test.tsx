import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Daymark shell", () => {
  it("opens on a clear empty dashboard with a collapsed, expandable sidebar", () => {
    render(<App />);
    const monthTitle = new Intl.DateTimeFormat(undefined, {
      month: "long",
      year: "numeric",
    }).format(new Date());
    expect(screen.getByRole("heading", { name: monthTitle })).toBeTruthy();
    const previousMonth = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
    const previousMonthTitle = new Intl.DateTimeFormat(undefined, {
      month: "long",
      year: "numeric",
    }).format(previousMonth);
    fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
    expect(screen.getByRole("heading", { name: previousMonthTitle })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Go to today" }));
    expect(screen.getByRole("heading", { name: monthTitle })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Dashboard" })).toBeNull();
    expect(screen.queryByText("Take what helps. Leave the rest.")).toBeNull();
    expect(screen.getByRole("heading", { name: "Start with one small habit." })).toBeTruthy();
    expect(
      screen.getByText("Your workspace is empty. Add a habit whenever you’re ready."),
    ).toBeTruthy();
    expect(screen.queryByLabelText("Month summary")).toBeNull();
    expect(document.querySelector(".quick-journal")).toBeNull();
    expect(document.querySelector(".dashboard-workspace")).toBeNull();
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expand);
    const collapse = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(collapse);
    expect(
      screen.getByRole("button", { name: "Expand sidebar" }).getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("opens Settings and changes the selected theme", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("opens the habit form from the empty dashboard", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Add your first habit" }));
    expect(screen.getByRole("heading", { name: "Add a habit" })).toBeTruthy();
  });

  it("keeps a cancelled habit form mounted long enough for its exit animation", () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Add your first habit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.querySelector(".modal-backdrop.is-closing")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Add a habit" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(160));
    expect(screen.queryByRole("heading", { name: "Add a habit" })).toBeNull();
  });
});
