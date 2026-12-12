import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Daymark shell", () => {
  beforeEach(() => window.localStorage.clear());

  function renderReadyApp() {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
      target: { value: "Alex" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    act(() => vi.advanceTimersByTime(4500));
  }

  it("shows the name onboarding before the dashboard", () => {
    render(<App />);
    expect(screen.getByRole("heading", { name: "What’s your name?" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Your name" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continue" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the original welcome hand for the greeting hold", () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
      target: { value: "Alex" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(document.querySelector(".welcome-hand-glyph")?.textContent).toBe("🖐️");

    act(() => vi.advanceTimersByTime(4500));
    expect(document.querySelector(".welcome-hand-glyph")).toBeNull();
    expect(screen.getByRole("heading", { name: "Plan & study" })).toBeTruthy();
  });

  it("shows the saved-name greeting on a returning launch before the dashboard", () => {
    vi.useFakeTimers();
    window.localStorage.setItem("daymark.name", "Maya");

    render(<App />);

    expect(screen.getByRole("heading", { name: /Hey, Maya/ })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Plan & study" })).toBeNull();
    expect(document.querySelector(".welcome-hand-glyph")?.textContent).toBe("🖐️");

    act(() => vi.advanceTimersByTime(4499));
    expect(screen.queryByRole("heading", { name: "Plan & study" })).toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(document.querySelector(".welcome-hand-glyph")).toBeNull();
    expect(screen.getByRole("heading", { name: "Plan & study" })).toBeTruthy();
  });

  it("skips the welcome hold when reduced motion is enabled", () => {
    vi.useFakeTimers();
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    render(<App />);
    fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
      target: { value: "Alex" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(screen.getByRole("heading", { name: "Plan & study" })).toBeTruthy();
  });

  it("opens on the Focus dashboard with a collapsed, expandable sidebar", () => {
    renderReadyApp();
    expect(screen.getByRole("heading", { name: "Plan & study" })).toBeTruthy();
    expect(screen.getByText("Stored here · optional Google Calendar sync")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Focus" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: "Previous week" })).toBeTruthy();
    const expand = screen.getByRole("button", { name: "Expand sidebar" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expand);
    const collapse = screen.getByRole("button", { name: "Collapse sidebar" });
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(collapse);
    expect(
      screen.getByRole("button", { name: "Expand sidebar" }).getAttribute("aria-expanded"),
    ).toBe("false");
    fireEvent.click(screen.getByRole("tab", { name: "Habits" }));
    expect(screen.getByRole("heading", { name: "Start with one small habit." })).toBeTruthy();
  });

  it("moves focus into and announces the selected page after sidebar navigation", () => {
    renderReadyApp();
    const settingsNavigation = screen.getByRole("button", { name: "Settings" });
    settingsNavigation.focus();
    fireEvent.click(settingsNavigation);

    const pageContent = document.querySelector("main.main-content");
    expect(document.activeElement).toBe(pageContent);
    const announcement = screen.getByText("Page changed to Settings.");
    expect(announcement.getAttribute("role")).toBe("status");
    expect(announcement.getAttribute("aria-live")).toBe("polite");
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
  });

  it("marks dashboard sections and a secondary-page header for scroll reveal", () => {
    renderReadyApp();

    expect(document.querySelector(".dashboard-greeting")?.hasAttribute("data-scroll-reveal")).toBe(
      true,
    );
    expect(
      screen
        .getByRole("tablist", { name: "Dashboard sections" })
        .hasAttribute("data-scroll-reveal"),
    ).toBe(true);
    expect(document.querySelector(".weekly-study-goal")?.hasAttribute("data-scroll-reveal")).toBe(
      true,
    );

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(document.querySelector("header.topbar")?.hasAttribute("data-scroll-reveal")).toBe(true);
  });

  it("opens Settings and changes the selected theme", () => {
    renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Light" }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("uses the brand mark to return home and lets the user edit their name", () => {
    renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Go to homepage" }));
    expect(screen.getByRole("heading", { name: "Plan & study" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Alex" }));
    const nameInput = screen.getByRole("textbox", { name: "Your name" }) as HTMLInputElement;
    expect(nameInput.value).toBe("Alex");
  });

  it("opens quick actions with the keyboard shortcut and navigates from a result", () => {
    renderReadyApp();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByRole("dialog", { name: "What would you like to do?" })).toBeTruthy();

    const search = screen.getByRole("combobox", { name: "Search actions" });
    fireEvent.change(search, { target: { value: "settings" } });
    fireEvent.keyDown(search, { key: "Enter" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
  });

  it("opens quick actions from the sidebar trigger and closes on Escape", () => {
    renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Open quick actions" }));
    expect(screen.getByRole("dialog", { name: "What would you like to do?" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("combobox", { name: "Search actions" }), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the habit form from the empty dashboard", () => {
    renderReadyApp();
    fireEvent.click(screen.getByRole("tab", { name: "Habits" }));
    fireEvent.click(screen.getByRole("button", { name: "Add your first habit" }));
    expect(screen.getByRole("heading", { name: "Add a habit" })).toBeTruthy();
  });

  it("keeps a cancelled habit form mounted long enough for its exit animation", () => {
    renderReadyApp();
    fireEvent.click(screen.getByRole("tab", { name: "Habits" }));
    fireEvent.click(screen.getByRole("button", { name: "Add your first habit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.querySelector(".modal-backdrop.is-closing")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Add a habit" })).toBeTruthy();
    act(() => vi.advanceTimersByTime(160));
    expect(screen.queryByRole("heading", { name: "Add a habit" })).toBeNull();
  });
});
