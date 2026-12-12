import { describe, expect, it, vi } from "vitest";
import {
  normalizeStudySessions,
  normalizeStudySubjects,
  studyBlockHeightPercent,
  studySessionBlocksForDate,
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

  it("uses JavaScript's compatible DST-gap interpretation for legacy local timestamps", () => {
    vi.stubEnv("TZ", "Europe/London");
    try {
      const [session] = normalizeStudySessions([
        {
          id: "legacy-local-gap",
          startedAt: "2026-03-29T01:10:00",
          endedAt: "2026-03-29T01:30:00",
          durationSeconds: 1200,
        },
      ]);

      expect(session).toMatchObject({
        id: "legacy-local-gap",
        startedAt: "2026-03-29T01:10:00",
        endedAt: "2026-03-29T01:30:00",
        durationSeconds: 1200,
      });
      expect(Date.parse(session.startedAt)).toBe(Date.parse("2026-03-29T01:10:00Z"));
      expect(Date.parse(session.endedAt)).toBe(Date.parse("2026-03-29T01:30:00Z"));
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("repairs malformed session metadata without discarding a valid session", () => {
    const endedAt = "2026-12-01T10:30:00.000Z";
    const [session] = normalizeStudySessions([
      {
        id: " ",
        startedAt: "not a timestamp",
        endedAt,
        durationSeconds: 60,
        taskId: " ",
        taskTitle: "T".repeat(161),
        notes: 42,
        subjectId: " ",
        subjectName: " ",
        subjectColor: "yellow",
      },
    ]);

    expect(session).toMatchObject({
      id: `${endedAt}-60`,
      startedAt: "2026-12-01T10:29:00.000Z",
      endedAt,
      durationSeconds: 60,
      taskId: null,
      taskTitle: "T".repeat(160),
      notes: "",
      subjectId: null,
      subjectName: null,
      subjectColor: null,
    });
  });

  it("assigns usable unique IDs to subjects with blank or duplicate IDs", () => {
    expect(
      normalizeStudySubjects([
        { id: " ", name: "Biology", color: "#aabbcc" },
        { id: " ", name: "Chemistry", color: "#ddeeff" },
      ]),
    ).toEqual([
      { id: "recovered-subject-1", name: "Biology", color: "#aabbcc" },
      { id: "recovered-subject-2", name: "Chemistry", color: "#ddeeff" },
    ]);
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

  it("rejects impossible calendar, clock, and timezone-offset fields before parsing", () => {
    const invalidEndTimestamps = [
      "2026-02-30T10:00:00Z",
      "2026-02-29T10:00:00Z",
      "2026-12-01T24:00:00Z",
      "2026-12-01T10:60:00Z",
      "2026-12-01T10:00:00+24:00",
      "2026-12-01T10:00:00+00:60",
    ];

    for (const endedAt of invalidEndTimestamps) {
      expect(normalizeStudySessions([{ endedAt, durationSeconds: 60 }])).toEqual([]);
    }

    const [repairedStart] = normalizeStudySessions([
      {
        startedAt: "2026-02-30T10:00:00Z",
        endedAt: "2026-12-01T10:30:00Z",
        durationSeconds: 900,
      },
    ]);
    expect(repairedStart.startedAt).toBe("2026-12-01T10:15:00.000Z");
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

  it("attributes paused overnight time only to the active intervals", () => {
    const [session] = normalizeStudySessions([
      {
        id: "paused-overnight",
        startedAt: "2026-12-01T23:50:00.000Z",
        endedAt: "2026-12-02T00:20:00.000Z",
        durationSeconds: 900,
        activeSegments: [
          { startedAt: "2026-12-01T23:50:00.000Z", endedAt: "2026-12-01T23:55:00.000Z" },
          { startedAt: "2026-12-02T00:10:00.000Z", endedAt: "2026-12-02T00:20:00.000Z" },
        ],
      },
    ]);

    expect(session.activeSegments).toHaveLength(2);
    expect(studySessionSliceForDate(session, "2026-12-01")?.durationSeconds).toBe(300);
    expect(studySessionSliceForDate(session, "2026-12-02")?.durationSeconds).toBe(600);
  });

  it("keeps daily total time summed while exposing separate same-day clock blocks", () => {
    const [session] = normalizeStudySessions([
      {
        id: "paused-same-day",
        startedAt: "2026-12-01T10:00:00.000Z",
        endedAt: "2026-12-01T11:00:00.000Z",
        durationSeconds: 1200,
        activeSegments: [
          { startedAt: "2026-12-01T10:00:00.000Z", endedAt: "2026-12-01T10:10:00.000Z" },
          { startedAt: "2026-12-01T10:50:00.000Z", endedAt: "2026-12-01T11:00:00.000Z" },
        ],
      },
    ]);

    expect(studySessionSliceForDate(session, "2026-12-01")?.durationSeconds).toBe(1200);
    expect(
      studySessionBlocksForDate(session, "2026-12-01").map((block) => block.durationSeconds),
    ).toEqual([600, 600]);
  });

  it("keeps the proportional split for legacy sessions without active intervals", () => {
    const [session] = normalizeStudySessions([
      {
        id: "legacy-overnight",
        startedAt: "2026-12-01T23:50:00.000Z",
        endedAt: "2026-12-02T00:10:00.000Z",
        durationSeconds: 1200,
      },
    ]);

    expect(session).not.toHaveProperty("activeSegments");
    expect(studySessionSliceForDate(session, "2026-12-01")?.durationSeconds).toBe(600);
    expect(studySessionSliceForDate(session, "2026-12-02")?.durationSeconds).toBe(600);
    expect(studySessionBlocksForDate(session, "2026-12-01")).toHaveLength(1);
  });

  it("rejects corrupt, overlapping, unordered, or out-of-bounds active intervals", () => {
    const envelope = {
      startedAt: "2026-12-01T23:00:00.000Z",
      endedAt: "2026-12-02T01:00:00.000Z",
      durationSeconds: 600,
    };
    const corruptIntervals = [
      [{ startedAt: "bad", endedAt: "2026-12-01T23:10:00.000Z" }],
      [{ startedAt: "2026-12-01T23:10:00.000Z", endedAt: "2026-12-01T23:10:00.000Z" }],
      [
        { startedAt: "2026-12-01T23:30:00.000Z", endedAt: "2026-12-01T23:40:00.000Z" },
        { startedAt: "2026-12-01T23:20:00.000Z", endedAt: "2026-12-01T23:25:00.000Z" },
      ],
      [
        { startedAt: "2026-12-01T23:30:00.000Z", endedAt: "2026-12-01T23:40:00.000Z" },
        { startedAt: "2026-12-01T23:39:00.000Z", endedAt: "2026-12-01T23:45:00.000Z" },
      ],
      [{ startedAt: "2026-12-02T00:00:00.000Z", endedAt: "2026-12-02T01:01:00.000Z" }],
    ];

    for (const activeSegments of corruptIntervals) {
      expect(normalizeStudySessions([{ ...envelope, activeSegments }])).toEqual([]);
    }
    expect(normalizeStudySessions([{ ...envelope, activeSegments: null }])).toEqual([]);
  });

  it("allows at most one second of active-time rounding and rejects larger mismatches", () => {
    const base = {
      startedAt: "2026-12-01T10:00:00.000Z",
      endedAt: "2026-12-01T10:10:00.500Z",
      activeSegments: [
        { startedAt: "2026-12-01T10:00:00.000Z", endedAt: "2026-12-01T10:10:00.500Z" },
      ],
    };

    expect(normalizeStudySessions([{ ...base, durationSeconds: 601 }])).toHaveLength(1);
    expect(normalizeStudySessions([{ ...base, durationSeconds: 602 }])).toEqual([]);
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
