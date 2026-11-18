export function journalWordCount(content: string): number {
  const trimmed = content.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

export function shouldPersistJournalContent(content: string): boolean {
  return content.trim().length > 0;
}
