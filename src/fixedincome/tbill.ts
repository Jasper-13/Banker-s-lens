import { daysBetween, isValidDate } from './dates';

/**
 * Treasury bill maths. A bill is bought at a discount and pays 100 at maturity. It is quoted by a discount
 * rate (simple interest on the face value) and also has a true yield (simple interest on the price paid).
 * The year basis for both is 365 days by default and can be set to 360.
 */
export type YearBasis = 360 | 365;
export const YEAR_BASES: YearBasis[] = [360, 365];
export const MAX_BILL_DAYS = 366;

export interface BillTerms {
  settlement: string;
  maturity: string;
  yearBasis: YearBasis;
}

export function billDays(t: BillTerms): number {
  return daysBetween(t.settlement, t.maturity);
}

export function validateBillTerms(t: BillTerms): string | null {
  if (!isValidDate(t.settlement)) return 'Enter a valid settlement date.';
  if (!isValidDate(t.maturity)) return 'Enter a valid maturity date.';
  const d = billDays(t);
  if (d <= 0) return 'Maturity must be after settlement.';
  if (d > MAX_BILL_DAYS) return `A bill matures within about a year. This one runs ${d} days, so use the bond calculator.`;
  if (!YEAR_BASES.includes(t.yearBasis)) return 'The year basis must be 360 or 365.';
  return null;
}

export const priceFromDiscount = (d: number, days: number, basis: number): number => 100 * (1 - (d * days) / basis);
export const discountFromPrice = (p: number, days: number, basis: number): number => ((100 - p) / 100) * (basis / days);
/** True yield: simple interest on the price paid. */
export const yieldFromPrice = (p: number, days: number, basis: number): number => (100 / p - 1) * (basis / days);
export const priceFromYield = (y: number, days: number, basis: number): number => 100 / (1 + (y * days) / basis);
/** Yield with annual compounding over a 365 day year. */
export const effectiveFromPrice = (p: number, days: number): number => Math.pow(100 / p, 365 / days) - 1;

export interface BillRisk {
  /** Years on the bill's year basis. */
  macaulay: number;
  modified: number;
  convexity: number;
  /** Price change per 100 for a one basis point rise in the true yield. */
  dv01: number;
}

export function billRisk(p: number, y: number, days: number, basis: number): BillRisk {
  const s = days / basis;
  const u = 1 + y * s;
  const mod = s / u;
  return { macaulay: s, modified: mod, convexity: (2 * s * s) / (u * u), dv01: (mod * p) / 10_000 };
}
