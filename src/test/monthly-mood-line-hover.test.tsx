import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MonthlyDashboard } from "../components/MonthlyDashboard";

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

function pointNearEndOfLine(line: SVGPolylineElement) {
  const values = line
    .getAttribute("points")
    ?.match(/-?\d+(?:\.\d+)?/g)
    ?.map(Number);
  if (!values || values.length < 4) throw new Error("The graph needs two plotted values.");
  const [startX, startY, endX, endY] = values;
  return {
    clientX: startX + (endX - startX) * 0.75,
    clientY: startY + (endY - startY) * 0.75,
  };
}

const moodEntries = [
  {
    id: "mood-1",
    date: "2026-11-01",
    hour: 9,
    mood: 8,
    energy: 3,
    note: null,
    activity: null,
    createdAt: "2026-11-01T09:00:00.000Z",
    updatedAt: "2026-11-01T09:00:00.000Z",
  },
  {
    id: "mood-2",
    date: "2026-11-02",
    hour: 9,
    mood: 4,
    energy: 8,
    note: null,
    activity: null,
    createdAt: "2026-11-02T09:00:00.000Z",
    updatedAt: "2026-11-02T09:00:00.000Z",
  },
];

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("monthly mood chart line hover", () => {
  it.each(["mood", "energy"] as const)(
    "selects the nearest daily values when hovering the %s line",
    (series) => {
      render(
        createElement(MonthlyDashboard, {
          month: new Date(2026, 10, 1),
          today: new Date(2026, 10, 2),
          habits: [],
          entries: [],
          moodEntries,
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

      const graph = screen.getByRole("group", {
        name: "Daily average mood and energy for this month",
      });
      const line = graph.querySelector<SVGPolylineElement>(
        `[data-testid="monthly-${series}-line-hit-target"]`,
      );
      expect(line).not.toBeNull();
      const pinnedDay = within(graph).getByRole("button", {
        name: "2026-11-01: mood 8.0, energy 3.0",
      });
      fireEvent.click(pinnedDay);
      expect(screen.getByText("01 · Mood 8.0 · Energy 3.0")).toBeTruthy();

      installSvgCoordinates(line!.ownerSVGElement!);
      fireEvent.mouseMove(line!, pointNearEndOfLine(line!));

      expect(screen.getByText("02 · Mood 4.0 · Energy 8.0")).toBeTruthy();
      expect(
        within(graph)
          .getByRole("button", { name: "2026-11-02: mood 4.0, energy 8.0" })
          .classList.contains("is-active"),
      ).toBe(true);

      fireEvent.mouseLeave(line!);

      expect(screen.getByText("01 · Mood 8.0 · Energy 3.0")).toBeTruthy();
      expect(pinnedDay.classList.contains("is-active")).toBe(true);
      expect(
        within(graph)
          .getByRole("button", { name: "2026-11-02: mood 4.0, energy 8.0" })
          .classList.contains("is-active"),
      ).toBe(false);
    },
  );
});
