import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock, isTauri: () => false }));

import App from "../App";
import { MonthlyDashboard } from "../components/MonthlyDashboard";

const today = new Date();
const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

function installSvgCoordinates(svg: SVGSVGElement) {
  Object.defineProperty(svg, "getScreenCTM", {
    configurable: true,
    value: () => ({ inverse: () => ({}) }),
  });
  Object.defineProperty(svg, "createSVGPoint", {
    configurable: true,
    value: () => ({
      x: 0,
      y: 0,
      matrixTransform() {
        return this;
      },
    }),
  });
}

function pointNearEndOfLine(line: SVGPathElement | SVGPolylineElement) {
  const values = (line.getAttribute("d") ?? line.getAttribute("points") ?? "")
    .match(/-?\d+(?:\.\d+)?/g)
    ?.map(Number);
  if (!values || values.length < 4) throw new Error("The graph needs two plotted values.");
  const [startX, startY, endX, endY] = values;
  return {
    clientX: startX + (endX - startX) * 0.75,
    clientY: startY + (endY - startY) * 0.75,
  };
}

function installAppBridge(moods: Array<Record<string, unknown>>) {
  invokeMock.mockImplementation(async (command: string) => {
    switch (command) {
      case "habit_archive_expired":
        return undefined;
      case "habit_list":
      case "habit_entries_list":
      case "todo_items_list":
      case "daily_captures_list":
      case "calendar_events_list":
        return [];
      case "mood_entries_list":
      case "mood_entries_list_range":
        return moods;
      case "journal_entry_get":
        return null;
      default:
        return undefined;
    }
  });
}

async function renderReadyApp() {
  vi.useFakeTimers();
  render(createElement(App));
  fireEvent.change(screen.getByRole("textbox", { name: "Your name" }), {
    target: { value: "Alex" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  act(() => vi.advanceTimersByTime(4500));
  await act(async () => {});
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("chart line hover", () => {
  it("snaps habit progress line hover to the nearest plotted date and value", () => {
    render(
      createElement(MonthlyDashboard, {
        month: new Date(2026, 10, 1),
        today: new Date(2026, 10, 2),
        habits: [{ id: "read", name: "Read", target: null, unit: null, color: "#89a9cc" }],
        entries: [
          { habitId: "read", date: "2026-11-01", completed: true, value: null },
          { habitId: "read", date: "2026-11-02", completed: false, value: null },
        ],
        onMonthChange: vi.fn(),
        onToday: vi.fn(),
        onAddHabit: vi.fn(),
        onEditHabit: vi.fn(),
        onSelectDate: vi.fn(),
        onSave: vi.fn(),
        onClearNumeric: vi.fn(),
        journalSlot: null,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    const graph = screen.getByRole("group", { name: /Daily completion graph for 1 habits/ });
    const line = graph.querySelector<SVGPathElement>(
      '[data-testid="habit-progress-line-hit-target"]',
    )!;
    installSvgCoordinates(line.ownerSVGElement!);
    fireEvent.mouseMove(line, pointNearEndOfLine(line));

    expect(screen.getByText("Read · 0%")).toBeTruthy();
    expect(screen.getByText("2026-11-02")).toBeTruthy();
    expect(
      within(graph)
        .getByRole("button", { name: "Read: 0% on 2026-11-02" })
        .classList.contains("is-active"),
    ).toBe(true);
  });

  it("snaps mood trend line hover to the nearest hour and keeps the paired values", async () => {
    installAppBridge([
      {
        id: "mood-9",
        date: todayKey,
        hour: 9,
        mood: 8,
        energy: 3,
        note: null,
        activity: null,
        createdAt: `${todayKey}T09:00:00.000Z`,
        updatedAt: `${todayKey}T09:00:00.000Z`,
      },
      {
        id: "mood-12",
        date: todayKey,
        hour: 12,
        mood: 4,
        energy: 8,
        note: null,
        activity: null,
        createdAt: `${todayKey}T12:00:00.000Z`,
        updatedAt: `${todayKey}T12:00:00.000Z`,
      },
    ]);
    await renderReadyApp();
    fireEvent.click(screen.getByRole("button", { name: "Day detail" }));

    const graph = screen.getByRole("group", {
      name: `Mood and energy scores by hour for ${todayKey}`,
    });
    const line = graph.querySelector<SVGPolylineElement>(
      '[data-testid="mood-trend-line-hit-target"]',
    )!;
    installSvgCoordinates(line.ownerSVGElement!);
    fireEvent.mouseMove(line, pointNearEndOfLine(line));

    expect(screen.getByText("12:00 · Mood 4 · Energy 8")).toBeTruthy();
    expect(
      within(graph)
        .getByRole("button", { name: /12:00 · mood 4 out of 10/ })
        .classList.contains("is-active"),
    ).toBe(true);
  });
});
