export function journalWordCount(content: string): number {
  const trimmed = content.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

export function shouldPersistJournalContent(content: string): boolean {
  return content.trim().length > 0;
}

export function appendJournalLine(content: string, line: string): string {
  const addition = line.trim();
  if (!addition) return content;
  return content.trim() ? `${content.trimEnd()}\n\n${addition}` : addition;
}

export type JournalDraftSnapshot = {
  content: string;
  date: string;
  revision: number;
  dirty: boolean;
};

/** Wait for queued writes, then persist the latest draft before a native window closes. */
export async function flushJournalBeforeClose(
  waitForPendingWrite: () => Promise<void>,
  getDraft: () => JournalDraftSnapshot,
  saveDraft: (draft: JournalDraftSnapshot) => Promise<boolean>,
): Promise<boolean> {
  try {
    for (;;) {
      await waitForPendingWrite();
      const draft = getDraft();
      if (!draft.dirty) return true;
      if (!(await saveDraft(draft))) return false;
      await waitForPendingWrite();
      if (getDraft().revision === draft.revision) return true;
    }
  } catch {
    return false;
  }
}
