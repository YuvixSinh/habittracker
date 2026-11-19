import { describe, expect, it } from "vitest";
import { validateJournalContent, validateJournalDate } from "../api/journal";
import {
  appendJournalLine,
  journalWordCount,
  shouldPersistJournalContent,
} from "../domain/journal";

describe("journal helpers", () => {
  it("counts words across spaces and newlines", () => {
    expect(journalWordCount("  A calm   day\nwith a walk. ")).toBe(6);
    expect(journalWordCount(" \n\t ")).toBe(0);
  });

  it("does not persist whitespace-only content", () => {
    expect(shouldPersistJournalContent("  \n\t ")).toBe(false);
    expect(shouldPersistJournalContent(" A thought ")).toBe(true);
    expect(validateJournalContent("  \n\t ")).toBe("  \n\t ");
  });

  it("appends a quick note without replacing the existing daily entry", () => {
    expect(appendJournalLine("A full journal entry.\n", "A quick thought")).toBe(
      "A full journal entry.\n\nA quick thought",
    );
    expect(appendJournalLine("  ", "  A quick thought  ")).toBe("A quick thought");
  });

  it("accepts valid local dates and rejects malformed or impossible dates", () => {
    expect(validateJournalDate("2024-02-29")).toBe("2024-02-29");
    expect(() => validateJournalDate("2026-02-29")).toThrow();
    expect(() => validateJournalDate("18-11-2026")).toThrow();
  });

  it("measures the journal limit in Unicode characters, matching Rust scalar counts", () => {
    expect(validateJournalContent("😀".repeat(100_000))).toHaveLength(200_000);
    expect(() => validateJournalContent("😀".repeat(100_001))).toThrow();
  });
});
