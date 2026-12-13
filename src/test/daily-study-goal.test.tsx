import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DailyStudySummary } from "../components/DailyStudySummary";
import { DAILY_STUDY_GOAL_STORAGE_KEY } from "../domain/studyGoal";
import { STUDY_SESSIONS_EVENT, type StudySession } from "../domain/studySessions";

const date = "2026-12-13";
const session: StudySession = {
  id: "daily-goal-session",
  startedAt: "2026-12-13T09:00:00.000Z",
  endedAt: "2026-12-13T09:30:00.000Z",
  durationSeconds: 1800,
  taskId: null,
  taskTitle: null,
  notes: "Reviewed notes",
  subjectId: null,
  subjectName: "Biology",
  subjectColor: "#a6a071",
};

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe("DailyStudySummary daily goal", () => {
  it("sets a target and shows a visual progress amount that updates with study sessions", () => {
    render(<DailyStudySummary date={date} />);
    expect(screen.queryByRole("progressbar", { name: "Daily study time" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Set daily target" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Hours per day" }), {
      target: { value: "1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save target" }));
    expect(localStorage.getItem(DAILY_STUDY_GOAL_STORAGE_KEY)).toBe("60");
    expect(
      screen.getByRole("progressbar", { name: "Daily study time" }).getAttribute("aria-valuenow"),
    ).toBe("0");

    act(() => {
      window.dispatchEvent(new CustomEvent(STUDY_SESSIONS_EVENT, { detail: [session] }));
    });
    expect(
      screen.getByRole("progressbar", { name: "Daily study time" }).getAttribute("aria-valuenow"),
    ).toBe("1800");
    expect(screen.getByText("30:00 left to reach today’s target")).toBeTruthy();
  });

  it("stores the daily target independently from the weekly target and supports clearing it", () => {
    localStorage.setItem(DAILY_STUDY_GOAL_STORAGE_KEY, "45");
    render(<DailyStudySummary date={date} />);
    expect(screen.getByText("00:00 of 45:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(localStorage.getItem(DAILY_STUDY_GOAL_STORAGE_KEY)).toBeNull();
    expect(screen.getByRole("button", { name: "Set daily target" })).toBeTruthy();
  });
});
