import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WeeklyStudyGoal } from "../components/WeeklyStudyGoal";
import { calculateWeeklyStudySeconds, WEEKLY_STUDY_GOAL_STORAGE_KEY } from "../domain/studyGoal";
import type { StudySession } from "../domain/studySessions";

function session(id: string, startedAt: Date, endedAt: Date): StudySession {
  return {
    id,
    startedAt: startedAt.toISOString(),
    endedAt: endedAt.toISOString(),
    durationSeconds: Math.round((endedAt.getTime() - startedAt.getTime()) / 1000),
    taskId: null,
    taskTitle: null,
    notes: "",
  };
}

const today = new Date(2026, 11, 8, 12);
const sessions = [
  session("prior-week", new Date(2026, 11, 6, 23, 30), new Date(2026, 11, 7, 0, 30)),
  session("overnight", new Date(2026, 11, 7, 23, 30), new Date(2026, 11, 8, 0, 30)),
];

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("WeeklyStudyGoal", () => {
  it("counts only Monday through today and splits overnight sessions by local day", () => {
    expect(calculateWeeklyStudySeconds(today, sessions)).toBe(5_400);
  });

  it("starts without a default target, then allows setting, editing, and clearing one", () => {
    const { rerender } = render(<WeeklyStudyGoal studySessions={sessions} today={today} />);

    expect(localStorage.getItem(WEEKLY_STUDY_GOAL_STORAGE_KEY)).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Set target" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Hours per week" }), {
      target: { value: "2.5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save target" }));

    expect(localStorage.getItem(WEEKLY_STUDY_GOAL_STORAGE_KEY)).toBe("150");
    expect(
      screen.getByRole("progressbar", { name: "Weekly study time" }).getAttribute("aria-valuenow"),
    ).toBe("5400");
    expect(screen.getByText("1h 30m of 2h 30m · 1h remaining")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Hours per week" }), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save target" }));
    expect(localStorage.getItem(WEEKLY_STUDY_GOAL_STORAGE_KEY)).toBe("180");

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(localStorage.getItem(WEEKLY_STUDY_GOAL_STORAGE_KEY)).toBeNull();
    rerender(<WeeklyStudyGoal studySessions={sessions} today={today} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("button", { name: "Set target" })).toBeTruthy();
  });
});
