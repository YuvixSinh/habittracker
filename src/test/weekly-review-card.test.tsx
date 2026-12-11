import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WeeklyReviewCard } from "../components/WeeklyReviewCard";

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

function inTimeZone<T>(timeZone: string, run: () => T): T {
  vi.stubEnv("TZ", timeZone);
  try {
    return run();
  } finally {
    vi.unstubAllEnvs();
  }
}

describe("WeeklyReviewCard", () => {
  it("shows concise weekly metrics and progress values", () => {
    render(
      <WeeklyReviewCard
        today={new Date(2026, 11, 9, 12)}
        habits={[
          {
            id: "read",
            name: "Read",
            target: null,
            unit: null,
            color: "#abcdef",
            startsOn: "2026-12-07",
            endsOn: "2026-12-08",
          },
        ]}
        habitEntries={[{ habitId: "read", date: "2026-12-08", completed: true, value: null }]}
        moodEntries={[{ date: "2026-12-09", mood: 8, energy: 6 }]}
        tasks={[
          { date: "2026-12-08", completed: true },
          { date: "2026-12-09", completed: false },
        ]}
        studySessions={[
          {
            id: "session-1",
            startedAt: new Date(2026, 11, 9, 10).toISOString(),
            endedAt: new Date(2026, 11, 9, 10, 30).toISOString(),
            durationSeconds: 1800,
            taskId: null,
            taskTitle: null,
            notes: "Review",
          },
        ]}
      />,
    );

    expect(screen.getByRole("heading", { name: "Weekly review" })).toBeTruthy();
    expect(screen.getByText("8.0/10")).toBeTruthy();
    expect(screen.getByText("6.0/10")).toBeTruthy();
    expect(screen.getAllByText("50%")).toHaveLength(2);
    expect(screen.getByText("1 of 2 check-ins")).toBeTruthy();
    expect(screen.getByText("1 of 2 tasks")).toBeTruthy();
    expect(screen.getByText("30:00")).toBeTruthy();

    const rhythm = screen.getByRole("table", {
      name: /Current week activity by day for habits, tasks, mood and energy check-ins, and study/,
    });
    const dayHeaders = within(rhythm).getAllByRole("columnheader").slice(1);
    expect(dayHeaders.map((header) => header.textContent)).toEqual(["Mon7", "Tue8", "Wed9"]);
    expect(dayHeaders.some((header) => header.textContent?.includes("10"))).toBe(false);

    const activityFor = (area: string) => {
      const header = within(rhythm).getByRole("rowheader", { name: area });
      const row = header.closest("tr");
      if (!row) throw new Error(`Missing activity row for ${area}`);
      return within(row)
        .getAllByRole("img")
        .map((mark) => mark.getAttribute("aria-label"));
    };
    expect(activityFor("Habits")).toEqual([
      "No activity logged",
      "Activity logged",
      "No activity logged",
    ]);
    expect(activityFor("Tasks")).toEqual([
      "No activity logged",
      "Activity logged",
      "Activity logged",
    ]);
    expect(activityFor("Mood & energy")).toEqual([
      "No activity logged",
      "No activity logged",
      "Activity logged",
    ]);
    expect(activityFor("Study")).toEqual([
      "No activity logged",
      "No activity logged",
      "Activity logged",
    ]);
  });

  it("shows a helpful empty state when the supplied week has no records", () => {
    render(
      <WeeklyReviewCard
        today={new Date(2026, 11, 9, 12)}
        habits={[]}
        habitEntries={[]}
        moodEntries={[]}
        tasks={[]}
        studySessions={[]}
      />,
    );

    expect(screen.getByText(/Your weekly picture will fill in/)).toBeTruthy();
    expect(screen.queryByText("No tasks this week")).toBeNull();
  });

  it("does not show archived habits as active after their archive date", () => {
    const { container } = render(
      <WeeklyReviewCard
        today={new Date(2026, 11, 9, 12)}
        habits={[
          {
            id: "archived",
            name: "Archived habit",
            target: null,
            unit: null,
            color: "#abcdef",
            startsOn: "2026-12-07",
            archivedAt: new Date(2026, 11, 8, 12).toISOString(),
          },
        ]}
        habitEntries={[
          { habitId: "archived", date: "2026-12-08", completed: true, value: null },
          { habitId: "archived", date: "2026-12-09", completed: true, value: null },
        ]}
        moodEntries={[]}
        tasks={[]}
        studySessions={[]}
      />,
    );

    const rhythm = within(container).getByRole("table", { name: /Current week activity by day/ });
    const header = within(rhythm).getByRole("rowheader", { name: "Habits" });
    const row = header.closest("tr");
    if (!row) throw new Error("Missing habit activity row");
    expect(
      within(row)
        .getAllByRole("img")
        .map((mark) => mark.getAttribute("aria-label")),
    ).toEqual(["No activity logged", "Activity logged", "No activity logged"]);
  });

  it.each(["America/Los_Angeles", "Asia/Tokyo"])(
    "keeps the date-only archive day in the rhythm for %s and excludes later days",
    (timeZone) =>
      inTimeZone(timeZone, () => {
        const { container } = render(
          <WeeklyReviewCard
            today={new Date(2026, 11, 9, 12)}
            habits={[
              {
                id: "archived-local-day",
                name: "Archived habit",
                target: null,
                unit: null,
                color: "#abcdef",
                startsOn: "2026-12-07",
                archivedAt: "2026-12-08",
              },
            ]}
            habitEntries={[
              { habitId: "archived-local-day", date: "2026-12-07", completed: true, value: null },
              { habitId: "archived-local-day", date: "2026-12-08", completed: true, value: null },
              { habitId: "archived-local-day", date: "2026-12-09", completed: true, value: null },
            ]}
            moodEntries={[]}
            tasks={[]}
            studySessions={[]}
          />,
        );

        expect(
          within(container)
            .getByRole("progressbar", { name: "Habits completion" })
            .getAttribute("aria-valuenow"),
        ).toBe("100");
        expect(screen.getByText("2 of 2 check-ins")).toBeTruthy();
        const rhythm = within(container).getByRole("table", {
          name: /Current week activity by day/,
        });
        const header = within(rhythm).getByRole("rowheader", { name: "Habits" });
        const row = header.closest("tr");
        if (!row) throw new Error("Missing habit activity row");
        expect(
          within(row)
            .getAllByRole("img")
            .map((mark) => mark.getAttribute("aria-label")),
        ).toEqual(["Activity logged", "Activity logged", "No activity logged"]);
      }),
  );
});
