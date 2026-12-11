import { describe, expect, it } from "vitest";
import { validateJournalContent, validateJournalDate } from "../api/journal";
import {
  appendJournalLine,
  flushJournalBeforeClose,
  journalWordCount,
  shouldPersistJournalContent,
} from "../domain/journal";

describe("journal helpers", () => {
  it("waits for an active write and flushes the latest dirty journal draft", async () => {
    const events: string[] = [];
    const draft = { content: "Last thought", date: "2026-11-20", revision: 4, dirty: true };

    const saved = await flushJournalBeforeClose(
      async () => {
        events.push("wait");
      },
      () => draft,
      async (currentDraft) => {
        events.push(`save:${currentDraft.content}`);
        return true;
      },
    );

    expect(saved).toBe(true);
    expect(events).toEqual(["wait", "save:Last thought", "wait"]);
  });

  it("keeps the close flow blocked when the journal save fails", async () => {
    const saved = await flushJournalBeforeClose(
      async () => undefined,
      () => ({ content: "Unsaved", date: "2026-11-20", revision: 1, dirty: true }),
      async () => false,
    );

    expect(saved).toBe(false);
  });

  it("retries with a newer journal revision if the draft changes while saving", async () => {
    let draft = { content: "First draft", date: "2026-11-20", revision: 1, dirty: true };
    const savedContent: string[] = [];

    const saved = await flushJournalBeforeClose(
      async () => undefined,
      () => draft,
      async (currentDraft) => {
        savedContent.push(currentDraft.content);
        if (currentDraft.revision === 1) {
          draft = { content: "Latest draft", date: currentDraft.date, revision: 2, dirty: true };
        }
        return true;
      },
    );

    expect(saved).toBe(true);
    expect(savedContent).toEqual(["First draft", "Latest draft"]);
  });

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
