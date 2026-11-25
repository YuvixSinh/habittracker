import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Daymark shell", () => {
  function renderReadyApp() {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
      target: { value: "Yuvraj" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    act(() => vi.advanceTimersByTime(4500));
  }

  it("shows the name onboarding before the dashboard", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "What’s your name?" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Your name" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
  });

  it("opens on a clear empty dashboard with a collapsed, expandable sidebar", () => {
    renderReadyApp();
    expect(screen.queryByRole("button", { name: "Previous month" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Go to today" })).toBeNull();
    expect(screen.queryByRole("heading", { name: /\d{4}/ })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Dashboard" })).toBeNull();
    expect(screen.queryByText("Take what helps. Leave the rest.")).toBeNull();
    expect(screen.getByRole("heading", { name: "Start with one small habit." })).toBeTruthy();
    expect(
      screen.getByText("Your workspace is ready. Add a habit whenever you’re ready."),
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
    renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("opens the habit form from the empty dashboard", () => {
    renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Add your first habit" }));
    expect(screen.getByRole("heading", { name: "Add a habit" })).toBeTruthy();
  });

  it("keeps a cancelled habit form mounted long enough for its exit animation", () => {
    renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Add your first habit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.querySelector(".modal-backdrop.is-closing")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Add a habit" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(160));
    expect(screen.queryByRole("heading", { name: "Add a habit" })).toBeNull();
  });
});
