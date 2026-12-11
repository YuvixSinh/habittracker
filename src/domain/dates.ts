/** Format a Date in the computer's local calendar, never UTC. */
export function formatLocalDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Parse a validated YYYY-MM-DD date at local noon to avoid UTC day shifts. */
export function parseLocalDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText) - 1;
  const day = Number(dayText);
  const parsed = new Date(year, month, day, 12);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month || parsed.getDate() !== day) {
    return null;
  }
  return parsed;
}

/** Convert a stored date-only key or timestamp to its local calendar date. */
export function localDateKeyFromStoredDate(value: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const dateOnly = parseLocalDate(value);
    return dateOnly ? formatLocalDate(dateOnly) : null;
  }
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) ? formatLocalDate(timestamp) : null;
}

export function shiftLocalDate(date: Date, offset: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);
}

export function localDateAndHour(date: Date) {
  return { date: formatLocalDate(date), hour: date.getHours() };
}

/** Milliseconds from `now` until the next local midnight (always at least 1). */
export function msUntilNextLocalDay(now: Date): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return Math.max(1, next.getTime() - now.getTime());
}
