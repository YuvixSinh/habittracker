import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ActivityMoodInsight } from "../components/ActivityMoodInsight";
import {
  type ActivityMoodInput,
  calculateActivityMoodInsights,
} from "../domain/activityMoodInsights";

afterEach(cleanup);

const sampleEntries: ActivityMoodInput[] = [
  { date: "2026-12-01", mood: 8, activity: "Reading" },
  { date: "2026-12-01", mood: 6, activity: null },
  { date: "2026-12-02", mood: 8, activity: "Reading" },
  { date: "2026-12-03", mood: 8, activity: "reading" },
  { date: "2026-12-04", mood: 4, activity: null },
  { date: "2026-12-05", mood: 6, activity: "Walk" },
  { date: "2026-12-06", mood: 5, activity: null },
];

describe("calculateActivityMoodInsights", () => {
  it("averages check-ins per date and counts repeated check-ins as one day", () => {
    expect(calculateActivityMoodInsights(sampleEntries)).toEqual([
      {
        activity: "Reading",
        loggedAverageMood: 7.7,
        unloggedAverageMood: 5,
        loggedDays: 3,
        unloggedDays: 3,
      },
    ]);
  });

  it("omits comparisons unless both groups have at least three distinct days", () => {
    const tooFewLoggedDays: ActivityMoodInput[] = [
      { date: "2026-12-01", mood: 8, activity: "Reading" },
      { date: "2026-12-01", mood: 7, activity: "Reading" },
      { date: "2026-12-02", mood: 8, activity: "Reading" },
      { date: "2026-12-02", mood: 7, activity: "Reading" },
      { date: "2026-12-03", mood: 5, activity: null },
      { date: "2026-12-04", mood: 5, activity: null },
      { date: "2026-12-05", mood: 5, activity: null },
    ];

    expect(calculateActivityMoodInsights(tooFewLoggedDays)).toEqual([]);
  });

  it("ignores invalid dates, non-finite scores, and empty activity labels", () => {
    const invalidEntries: ActivityMoodInput[] = [
      ...sampleEntries,
      { date: "2026-02-30", mood: 8, activity: "Reading" },
      { date: "2026-12-07", mood: Number.NaN, activity: "Reading" },
      { date: "2026-12-08", mood: 9, activity: "   " },
      { date: "2026-12-09", mood: 0, activity: "Reading" },
      { date: "2026-12-10", mood: 11, activity: "Reading" },
    ];

    const result = calculateActivityMoodInsights(invalidEntries);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ activity: "Reading", loggedDays: 3, unloggedDays: 4 });
  });
});

describe("ActivityMoodInsight", () => {
  it("shows the comparison, sample sizes, and non-causal description", () => {
    render(<ActivityMoodInsight moodEntries={sampleEntries} />);

    expect(screen.getByRole("heading", { name: "Activity and mood pattern" })).toBeTruthy();
    expect(screen.getByText("Reading")).toBeTruthy();
    expect(screen.getByText("7.7")).toBeTruthy();
    expect(screen.getByText("5.0")).toBeTruthy();
    expect(screen.getAllByText("3 distinct days")).toHaveLength(2);
    expect(screen.getByText(/does not show that the activity caused a mood change/)).toBeTruthy();
  });

  it("stays hidden when either group has too few days", () => {
    render(<ActivityMoodInsight moodEntries={[]} />);

    expect(screen.queryByRole("heading", { name: "Activity and mood pattern" })).toBeNull();
  });
});
