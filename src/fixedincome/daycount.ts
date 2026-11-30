import { daysBetween, isLastDayOfFeb, parseYMD } from './dates';

/**
 * Day count conventions. Each one maps to the Excel basis code, so the Excel export can use the same
 * convention in its coupon functions.
 *
 *   30/360    US (NASD) 30/360, Excel basis 0
 *   ACT/ACT   actual days in the coupon period, Excel basis 1
 *   ACT/360   Excel basis 2
 *   ACT/365   Excel basis 3
 *   30E/360   European 30/360, Excel basis 4
 */
export type DayCount = '30/360' | 'ACT/ACT' | 'ACT/360' | 'ACT/365' | '30E/360';

export const DAY_COUNTS: { id: DayCount; label: string; excelBasis: 0 | 1 | 2 | 3 | 4 }[] = [
  { id: '30/360', label: '30/360 (US)', excelBasis: 0 },
  { id: 'ACT/ACT', label: 'Actual/Actual', excelBasis: 1 },
  { id: 'ACT/360', label: 'Actual/360', excelBasis: 2 },
  { id: 'ACT/365', label: 'Actual/365', excelBasis: 3 },
  { id: '30E/360', label: '30E/360 (European)', excelBasis: 4 },
];

export const DAY_COUNT_IDS: DayCount[] = DAY_COUNTS.map((d) => d.id);

export function excelBasis(dc: DayCount): 0 | 1 | 2 | 3 | 4 {
  return DAY_COUNTS.find((d) => d.id === dc)!.excelBasis;
}

export function isDayCount(v: unknown): v is DayCount {
  return typeof v === 'string' && (DAY_COUNT_IDS as string[]).includes(v);
}

/** US (NASD) 30/360 days from a to b, as Excel does for basis 0. */
export function days30US(a: string, b: string): number {
  const p = parseYMD(a)!;
  const q = parseYMD(b)!;
  let d1 = p.d;
  let d2 = q.d;
  if (isLastDayOfFeb(p) && isLastDayOfFeb(q)) d2 = 30;
  if (isLastDayOfFeb(p)) d1 = 30;
  if (d2 === 31 && d1 >= 30) d2 = 30;
  if (d1 === 31) d1 = 30;
  return (q.y - p.y) * 360 + (q.m - p.m) * 30 + (d2 - d1);
}

/** European 30/360 days from a to b, as Excel does for basis 4. */
export function days30E(a: string, b: string): number {
  const p = parseYMD(a)!;
  const q = parseYMD(b)!;
  const d1 = Math.min(p.d, 30);
  const d2 = Math.min(q.d, 30);
  return (q.y - p.y) * 360 + (q.m - p.m) * 30 + (d2 - d1);
}

export interface CouponPeriod {
  /** Days from the previous coupon date to settlement. */
  A: number;
  /** Days in the coupon period. */
  E: number;
  /** Days from settlement to the next coupon date. */
  DSC: number;
}

/**
 * The three day counts every bond price needs, following the conventions of Excel's COUPDAYBS, COUPDAYS and
 * COUPDAYSNC. For the two 30/360 bases the days to the next coupon are the period length less the accrued
 * days, so the two always add up to the period.
 */
export function couponPeriod(settlement: string, pcd: string, ncd: string, frequency: number, dc: DayCount): CouponPeriod {
  switch (dc) {
    case '30/360': {
      const E = 360 / frequency;
      const A = days30US(pcd, settlement);
      return { A, E, DSC: E - A };
    }
    case '30E/360': {
      const E = 360 / frequency;
      const A = days30E(pcd, settlement);
      return { A, E, DSC: E - A };
    }
    case 'ACT/ACT':
      return { A: daysBetween(pcd, settlement), E: daysBetween(pcd, ncd), DSC: daysBetween(settlement, ncd) };
    case 'ACT/360':
      return { A: daysBetween(pcd, settlement), E: 360 / frequency, DSC: daysBetween(settlement, ncd) };
    case 'ACT/365':
      return { A: daysBetween(pcd, settlement), E: 365 / frequency, DSC: daysBetween(settlement, ncd) };
  }
}
