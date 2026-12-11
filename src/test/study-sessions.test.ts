import { describe, expect, it } from "vitest";
import { studyBlockHeightPercent } from "../domain/studySessions";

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
