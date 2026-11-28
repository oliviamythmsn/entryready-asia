/**
 * Date helpers.
 *
 * All dates are plain calendar days written as "YYYY-MM-DD". We do the maths
 * in UTC so a traveller's time zone can never shift a date by one day.
 */

/** "2027-01-05" -> Date at midnight UTC. Returns null for empty/invalid input. */
export function parseDay(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  // Reject impossible dates like 2027-02-31.
  return date.getUTCMonth() === m - 1 ? date : null;
}

/** Date -> "2027-01-05" */
export function toDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setUTCDate(copy.getUTCDate() + days);
  return copy;
}

/**
 * Add calendar months. If the day does not exist in the target month
 * (31 August + 6 months), we use the last day of that month (28/29 February).
 */
export function addMonths(date: Date, months: number): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + months;
  const lastDayOfTarget = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(date.getUTCDate(), lastDayOfTarget)));
}

/** Whole days from a to b (negative if b is before a). */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Today's date as a calendar day (in the visitor's own time zone). */
export function todayDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

/** Friendly format for people: "Tue 5 Jan 2027". */
export function formatDay(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Short format for tight spaces: "5 Jan". */
export function formatShort(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}
