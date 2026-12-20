import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PlannerHourlyCalendar } from "../components/PlannerHourlyCalendar";
import type { TodoItem } from "../types/models";

const dates = ["2028-02-20", "2028-02-21", "2028-02-22", "2028-02-23", "2028-02-24"];

function task(id: string, date: string, title: string): TodoItem {
  return {
    id,
    date,
    title,
    details: null,
    completed: false,
    createdAt: "2026-12-20T12:00:00Z",
    updatedAt: "2026-12-20T12:00:00Z",
  };
}

describe("all-day task placement", () => {
  it("places each task in only its own date column, even with long titles", () => {
    const monday = [
      task("1", dates[1], "Example task A"),
      task("2", dates[1], "Example task B"),
      task("3", dates[1], "Example task C"),
      task("4", dates[1], "Example task D"),
    ];
    const tuesday = task("5", dates[2], "Tuesday task");
    const onSelectTask = vi.fn();
    render(
      <PlannerHourlyCalendar
        dates={dates}
        selectedDate={dates[1]}
        tasksByDate={{ [dates[1]]: monday, [dates[2]]: [tuesday] }}
        events={[]}
        sessionsByDate={() => []}
        onSelectDate={vi.fn()}
        onSelectTask={onSelectTask}
        onSelectEvent={vi.fn()}
        onSelectSession={vi.fn()}
      />,
    );
    const calendar = screen.getByRole("region", { name: "Weekly hourly calendar" });
    for (const item of monday) {
      const block = within(calendar).getByRole("button", {
        name: `Task: ${item.title}, all day, ${dates[1]}`,
      });
      expect(block.style.gridColumn).toBe("3 / 4");
      fireEvent.click(block);
      expect(onSelectTask).toHaveBeenLastCalledWith(item, dates[1]);
    }
    expect(
      within(calendar).getByRole("button", { name: `Task: ${tuesday.title}, all day, ${dates[2]}` })
        .style.gridColumn,
    ).toBe("4 / 5");
  });
});
