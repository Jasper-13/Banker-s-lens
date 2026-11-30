import { addMonths, daysBetween, isValidDate } from './dates';
import { couponPeriod, type DayCount } from './daycount';

/**
 * Bullet bond pricing on the street convention that Excel's PRICE, YIELD and DURATION also use.
 *
 * Prices are per 100 of face value and redemption is always 100. The yield is a nominal annual rate that
 * compounds `frequency` times a year. Coupon dates run back from maturity in regular periods.
 * Inside the last coupon period (one cash flow left) the price uses simple interest, as Excel PRICE does.
 */
export type Frequency = 1 | 2 | 4;
export const FREQUENCIES: Frequency[] = [1, 2, 4];
export const REDEMPTION = 100;
export const MAX_PERIODS = 400;

export interface BondTerms {
  settlement: string;
  maturity: string;
  /** Annual coupon rate as a fraction (0.1 means 10%). Zero for a zero coupon bond. */
  coupon: number;
  frequency: Frequency;
  dayCount: DayCount;
}

export function validateBondTerms(t: BondTerms): string | null {
  if (!isValidDate(t.settlement)) return 'Enter a valid settlement date.';
  if (!isValidDate(t.maturity)) return 'Enter a valid maturity date.';
  if (daysBetween(t.settlement, t.maturity) <= 0) return 'Maturity must be after settlement.';
  if (!Number.isFinite(t.coupon) || t.coupon < 0 || t.coupon > 1) return 'The coupon must be between 0% and 100%.';
  if (!FREQUENCIES.includes(t.frequency)) return 'Coupons must be paid 1, 2 or 4 times a year.';
  if (daysBetween(t.settlement, t.maturity) / 365 > (MAX_PERIODS / t.frequency)) return `That is more than ${MAX_PERIODS} coupon periods. Check the dates.`;
  return null;
}

/** Coupon date k periods before maturity (k = 0 is maturity). */
export function couponDateBefore(maturity: string, k: number, frequency: Frequency): string {
  return addMonths(maturity, -k * (12 / frequency), true);
}

export interface Accrual {
  /** Previous coupon date on or before settlement. */
  pcd: string;
  /** Next coupon date after settlement. */
  ncd: string;
  /** Coupons still to be paid, counting the one at maturity. */
  n: number;
  A: number;
  E: number;
  DSC: number;
  /** Days to the next coupon as a share of the period. */
  tau: number;
  /** Coupon per period, per 100 of face. */
  c: number;
  /** Accrued interest per 100 of face. */
  accrued: number;
}

export function accrual(t: BondTerms): Accrual {
  const err = validateBondTerms(t);
  if (err) throw new RangeError(err);
  let k = 1;
  while (daysBetween(couponDateBefore(t.maturity, k, t.frequency), t.settlement) < 0) k++;
  const pcd = couponDateBefore(t.maturity, k, t.frequency);
  const ncd = couponDateBefore(t.maturity, k - 1, t.frequency);
  const { A, E, DSC } = couponPeriod(t.settlement, pcd, ncd, t.frequency, t.dayCount);
  const c = (REDEMPTION * t.coupon) / t.frequency;
  return { pcd, ncd, n: k, A, E, DSC, tau: DSC / E, c, accrued: (c * A) / E };
}

export interface CashFlow {
  index: number;
  date: string;
  /** Periods from settlement. */
  t: number;
  amount: number;
}

export function cashFlows(t: BondTerms, a: Accrual = accrual(t)): CashFlow[] {
  const out: CashFlow[] = [];
  for (let i = 1; i <= a.n; i++) {
    out.push({ index: i, date: couponDateBefore(t.maturity, a.n - i, t.frequency), t: i - 1 + a.tau, amount: a.c + (i === a.n ? REDEMPTION : 0) });
  }
  return out;
}

/** Dirty (full) price per 100 at a yield. */
export function dirtyFromYield(t: BondTerms, y: number, a: Accrual = accrual(t)): number {
  const f = t.frequency;
  if (a.n === 1) return (REDEMPTION + a.c) / (1 + (a.tau * y) / f);
  const v = 1 + y / f;
  let p = REDEMPTION / Math.pow(v, a.n - 1 + a.tau);
  for (let k = 1; k <= a.n; k++) p += a.c / Math.pow(v, k - 1 + a.tau);
  return p;
}

export function cleanFromYield(t: BondTerms, y: number, a: Accrual = accrual(t)): number {
  return dirtyFromYield(t, y, a) - a.accrued;
}

/** Yield that gives the stated dirty price. Null when no yield between -50% and 10000% reproduces it. */
export function yieldFromDirty(t: BondTerms, dirty: number, a: Accrual = accrual(t)): number | null {
  if (!Number.isFinite(dirty) || dirty <= 0) return null;
  let lo = -0.5;
  let hi = 100;
  if (dirtyFromYield(t, lo, a) < dirty) return null;
  if (dirtyFromYield(t, hi, a) > dirty) return null;
  for (let i = 0; i < 300 && hi - lo > 1e-15; i++) {
    const mid = (lo + hi) / 2;
    if (dirtyFromYield(t, mid, a) > dirty) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function yieldFromClean(t: BondTerms, clean: number, a: Accrual = accrual(t)): number | null {
  return yieldFromDirty(t, clean + a.accrued, a);
}

export interface Risk {
  /** Years. */
  macaulay: number;
  /** Years, the percentage price change per 1.00 change in yield. */
  modified: number;
  /** Years squared. */
  convexity: number;
  /** Price change per 100 of face for a one basis point rise in yield. */
  dv01: number;
}

/** Duration, convexity and DV01 at a yield, measured on the dirty price. */
export function risk(t: BondTerms, y: number, a: Accrual = accrual(t)): Risk {
  const f = t.frequency;
  const p = dirtyFromYield(t, y, a);
  if (a.n === 1) {
    const u = 1 + (a.tau * y) / f;
    const mac = a.tau / f;
    const mod = mac / u;
    return { macaulay: mac, modified: mod, convexity: (2 * mac * mac) / (u * u), dv01: (mod * p) / 10_000 };
  }
  const v = 1 + y / f;
  let wt = 0;
  let wc = 0;
  for (const cf of cashFlows(t, a)) {
    const pv = cf.amount / Math.pow(v, cf.t);
    wt += (cf.t / f) * pv;
    wc += (pv * cf.t * (cf.t + 1)) / (f * f * v * v);
  }
  const mac = wt / p;
  const mod = mac / v;
  return { macaulay: mac, modified: mod, convexity: wc / p, dv01: (mod * p) / 10_000 };
}

export const SHIFTS_BP = [-200, -100, -50, -25, 25, 50, 100, 200];

export interface ShiftRow {
  bp: number;
  yield: number;
  clean: number;
  /** Exact change in price per 100. */
  change: number;
  /** Change estimated from modified duration alone. */
  byDuration: number;
  /** Change estimated from duration and convexity. */
  byConvexity: number;
}

export function shiftTable(t: BondTerms, y: number, a: Accrual = accrual(t)): ShiftRow[] {
  const dirty = dirtyFromYield(t, y, a);
  const r = risk(t, y, a);
  return SHIFTS_BP.map((bp) => {
    const dy = bp / 10_000;
    const clean = cleanFromYield(t, y + dy, a);
    return {
      bp,
      yield: y + dy,
      clean,
      change: clean - (dirty - a.accrued),
      byDuration: -r.modified * dy * dirty,
      byConvexity: (-r.modified * dy + 0.5 * r.convexity * dy * dy) * dirty,
    };
  });
}
