/**
 * Calendar helpers for fixed income. Dates are ISO strings (YYYY-MM-DD) and all arithmetic is done in UTC
 * serial days, so the result never depends on the browser time zone or on daylight saving.
 */
export interface YMD {
  y: number;
  m: number; // 1 to 12
  d: number;
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

/** Parses a real calendar date. Returns null for anything else, including 2026-02-30. */
export function parseYMD(iso: string): YMD | null {
  const m = ISO.exec(iso);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return { y, m: mo, d };
}

export function isValidDate(iso: string): boolean {
  return parseYMD(iso) !== null;
}

/** Whole days since 1970-01-01. The date must be valid. */
export function toSerial(iso: string): number {
  const p = parseYMD(iso);
  if (!p) throw new Error(`Not a valid date: ${iso}`);
  return Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86_400_000);
}

export function fromSerial(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

/** Actual days from a to b (negative when b is earlier). */
export function daysBetween(a: string, b: string): number {
  return toSerial(b) - toSerial(a);
}

export function isLastDayOfMonth(p: YMD): boolean {
  return p.d === daysInMonth(p.y, p.m);
}

export function isLastDayOfFeb(p: YMD): boolean {
  return p.m === 2 && p.d === daysInMonth(p.y, 2);
}

/**
 * The date `months` calendar months from `iso` (negative goes back). The day of the month is kept, and cut
 * back to the last day of a shorter month. With eom set, a date that is the last day of its month stays on the
 * last day of the target month, which is how a coupon schedule behaves for a bond maturing at month end.
 */
export function addMonths(iso: string, months: number, eom = false): string {
  const p = parseYMD(iso);
  if (!p) throw new Error(`Not a valid date: ${iso}`);
  const total = p.y * 12 + (p.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12 + 12) % 12 + 1;
  const dim = daysInMonth(y, m);
  const d = eom && isLastDayOfMonth(p) ? dim : Math.min(p.d, dim);
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
