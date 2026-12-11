import { describe, expect, it } from "vitest";
import {
  normalizeStudySessions,
  studyBlockHeightPercent,
  studySessionSliceForDate,
} from "../domain/studySessions";

describe("study session normalization", () => {
  it("preserves valid legacy minute-based sessions and reconstructs the missing start", () => {
    const endedAt = "2026-12-01T10:30:00.000Z";
    const [session] = normalizeStudySessions([
      { endedAt, durationMinutes: 25, taskTitle: "Read notes" },
    ]);

    expect(session).toMatchObject({
      id: `${endedAt}-1500`,
      startedAt: "2026-12-01T10:05:00.000Z",
      endedAt,
      durationSeconds: 1500,
      taskTitle: "Read notes",
    });
  });

  it("preserves the original text of an ordered valid start timestamp", () => {
    const startedAt = "2026-12-01T12:00:00+02:00";
    const [session] = normalizeStudySessions([
      {
        id: "offset-start",
        startedAt,
        endedAt: "2026-12-01T10:30:00Z",
        durationSeconds: 1500,
      },
    ]);

    expect(session.startedAt).toBe(startedAt);
  });

  it("rejects malformed, negative, non-finite, and unrepresentable durations", () => {
    const endedAt = "2026-12-01T10:30:00.000Z";
    const invalidDurations = ["invalid", -1, Number.NaN, Number.POSITIVE_INFINITY, 1e308];

    for (const durationSeconds of invalidDurations) {
      expect(
        normalizeStudySessions([
          {
            id: "invalid",
            startedAt: "2026-12-01T10:00:00.000Z",
            endedAt,
            durationSeconds,
          },
        ]),
      ).toEqual([]);
    }
    expect(normalizeStudySessions([{ endedAt, durationMinutes: "invalid" }])).toEqual([]);
  });

  it("rejects invalid end timestamps and repairs invalid or reversed starts safely", () => {
    expect(
      normalizeStudySessions([
        { startedAt: "2026-12-01T10:00:00.000Z", endedAt: "yesterday", durationSeconds: 600 },
      ]),
    ).toEqual([]);

    const repaired = normalizeStudySessions([
      {
        id: "invalid-start",
        startedAt: "not a timestamp",
        endedAt: "2026-12-01T10:30:00.000Z",
        durationSeconds: 900,
      },
      {
        id: "reversed-start",
        startedAt: "2026-12-01T11:00:00.000Z",
        endedAt: "2026-12-01T10:30:00.000Z",
        durationSeconds: 900,
      },
    ]);

    expect(repaired).toHaveLength(2);
    expect(repaired[0].startedAt).toBe("2026-12-01T10:15:00.000Z");
    expect(repaired[1].startedAt).toBe("2026-12-01T10:15:00.000Z");
    expect(studySessionSliceForDate(repaired[0], "2026-12-01")?.durationSeconds).toBe(900);
  });

  it("rejects focused duration that exceeds the valid session's wall-clock span", () => {
    expect(
      normalizeStudySessions([
        {
          startedAt: "2026-12-01T10:00:00.000Z",
          endedAt: "2026-12-01T10:10:00.000Z",
          durationSeconds: 601,
        },
      ]),
    ).toEqual([]);
  });
});

describe("study calendar block sizing", () => {
  it("keeps a 30-second session near its true duration with only a small click target", () => {
    const start = "2026-12-01T10:00:00.000Z";
    const end = "2026-12-01T10:00:30.000Z";

    expect(studyBlockHeightPercent(start, end, 41)).toBeCloseTo(0.36);
    expect(studyBlockHeightPercent(start, end, 41)).toBeLessThan(0.5);
  });

  it("scales longer blocks to their actual wall-clock span", () => {
    const start = "2026-12-01T10:00:00.000Z";

    expect(studyBlockHeightPercent(start, "2026-12-01T10:25:00.000Z", 41)).toBeCloseTo(1.7361, 3);
    expect(studyBlockHeightPercent(start, "2026-12-01T10:30:00.000Z", 41)).toBeCloseTo(2.0833, 3);
    expect(studyBlockHeightPercent(start, "2026-12-01T12:00:00.000Z", 41)).toBeCloseTo(8.3333, 3);
  });

  it("does not let a block extend past the end of the day", () => {
    expect(
      studyBlockHeightPercent("2026-12-01T23:00:00.000Z", "2026-12-02T01:00:00.000Z", 99),
    ).toBeCloseTo(1);
  });
});
