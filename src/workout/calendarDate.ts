/**
 * Local calendar-date helpers.
 *
 * Scheduled dates use YYYY-MM-DD strings in the device's local calendar,
 * not UTC timestamps, so timezone offsets and daylight saving transitions
 * cannot shift a workout onto the wrong day.
 */

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(value: string | null | undefined): value is string {
  return !!value && DATE_KEY.test(value);
}

export function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function todayDateKey(): string {
  return toDateKey(new Date());
}

/** Parse a local calendar date at noon to avoid DST midnight gaps. */
export function dateFromKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function addDateKeyDays(dateKey: string, days: number): string {
  const date = dateFromKey(dateKey);
  date.setDate(date.getDate() + days);
  return toDateKey(date);
}

export function compareDateKeys(a: string, b: string): number {
  return a.localeCompare(b);
}

export function daysBetweenDateKeys(from: string, to: string): number {
  return Math.round((dateFromKey(to).getTime() - dateFromKey(from).getTime()) / 86_400_000);
}

/** Sunday = 0 … Saturday = 6, matching Date#getDay. */
export function weekdayFromDateKey(dateKey: string): number {
  return dateFromKey(dateKey).getDay();
}

export function startOfWeekSunday(dateKey: string): string {
  return addDateKeyDays(dateKey, -weekdayFromDateKey(dateKey));
}

export function minDateKey(a: string, b: string): string {
  return a <= b ? a : b;
}

export function maxDateKey(a: string, b: string): string {
  return a >= b ? a : b;
}

export function formatWeekdayLong(dateKey: string): string {
  return dateFromKey(dateKey).toLocaleDateString(undefined, { weekday: 'long' });
}

export function formatWeekdayShort(weekday: number): string {
  const date = new Date(2026, 0, 4 + weekday, 12); // 2026-01-04 is a Sunday
  return date.toLocaleDateString(undefined, { weekday: 'short' }).replace(/\.$/, '');
}

export function formatDateLong(dateKey: string): string {
  return dateFromKey(dateKey).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

export function formatMonthDay(dateKey: string): string {
  return dateFromKey(dateKey).toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
  });
}
