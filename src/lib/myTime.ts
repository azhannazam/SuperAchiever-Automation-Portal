// Malaysia time (MYT, UTC+8, no daylight saving) helpers.
// All business periods ("today", "this month", contest windows) are defined in MYT,
// regardless of the timezone of the phone/PC viewing the app.

const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;

export interface MytParts {
  year: number;
  /** 0-11 */
  month: number;
  day: number;
}

/** Parse a DB timestamp/date string safely. Returns null for empty/invalid values. */
export function parseDbDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  // Date-only strings ("2026-03-15") are calendar dates: treat as MYT midnight.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const d = dateOnly
    ? new Date(Date.UTC(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3]) - MYT_OFFSET_MS)
    : // Timestamps without a zone come from the backend in MYT wall-clock time.
      /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value.trim())
      ? new Date(new Date(value.trim() + "Z").getTime() - MYT_OFFSET_MS)
      : new Date(value);
  if (isNaN(d.getTime()) || d.getUTCFullYear() < 1990) return null;
  return d;
}

/** Calendar parts of an instant as seen in Malaysia. */
export function mytParts(date: Date): MytParts {
  const shifted = new Date(date.getTime() + MYT_OFFSET_MS);
  return { year: shifted.getUTCFullYear(), month: shifted.getUTCMonth(), day: shifted.getUTCDate() };
}

/** UTC instant of 00:00 MYT on the given calendar day (month 0-11). */
export function mytMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - MYT_OFFSET_MS);
}

/** [start, end) of the MYT calendar day containing `date`. */
export function mytDayRange(date: Date = new Date()): { start: Date; end: Date } {
  const p = mytParts(date);
  return { start: mytMidnight(p.year, p.month, p.day), end: mytMidnight(p.year, p.month, p.day + 1) };
}

/** [start, end) of an MYT calendar month (month 0-11). */
export function mytMonthRange(year: number, month: number): { start: Date; end: Date } {
  return { start: mytMidnight(year, month, 1), end: mytMidnight(year, month + 1, 1) };
}

/** [start, end) of an MYT calendar year. */
export function mytYearRange(year: number): { start: Date; end: Date } {
  return { start: mytMidnight(year, 0, 1), end: mytMidnight(year + 1, 0, 1) };
}

/** Inclusive-start, exclusive-end range check. */
export function inRange(date: Date | null, range: { start: Date; end: Date }): boolean {
  return !!date && date.getTime() >= range.start.getTime() && date.getTime() < range.end.getTime();
}

export function isSameMytMonth(date: Date | null, year: number, month: number): boolean {
  return inRange(date, mytMonthRange(year, month));
}

/** "Now" as MYT calendar parts. */
export const mytToday = (): MytParts => mytParts(new Date());

/** Format an instant as dd MMM yyyy in MYT, or a fallback. */
export function formatMytDate(date: Date | null, fallback = "-"): string {
  if (!date) return fallback;
  const p = mytParts(date);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${String(p.day).padStart(2, "0")} ${months[p.month]} ${p.year}`;
}
