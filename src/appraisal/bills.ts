import { effectiveFromPrice, priceFromDiscount, yieldFromPrice } from '../fixedincome/tbill';

/**
 * What a sum of money is worth if it is kept in Treasury bills and rolled over until the end of a horizon.
 * Pure and deterministic. The application supplies no rate: the caller passes the rate in.
 *
 * Conventions (all stated on screen):
 * - A 365 day year.
 * - The money is held in bills of one tenor (91, 182 or 364 days) and rolled into a new bill of the same tenor
 *   on the day the old one matures. The proceeds are reinvested whole, after tax.
 * - The rate is quoted either as a discount rate (how Treasury bill auctions are usually quoted) or as a true yield.
 *   A discount rate is first turned into a price and then into a true yield.
 * - The quote can move by a fixed amount each year (drift). It never goes below zero.
 * - Tax is a flat share of the interest earned on each bill. The analyst types it. None is assumed.
 * - At a year end that falls inside a roll, the part roll earns the same yield for the days elapsed.
 */
export type BillBasis = 'discount' | 'yield';
export const BILL_TENORS = [91, 182, 364] as const;
export type BillTenor = (typeof BILL_TENORS)[number];
export const MAX_YEARS = 15;
const YEAR = 365;

export interface BillInputs {
  amount: number;
  years: number;
  tenor: BillTenor;
  /** The annual rate quoted at the start, as a fraction. */
  rate: number;
  basis: BillBasis;
  /** Change in the quoted rate each year, as a fraction (for example -0.01 is one point lower every year). */
  drift: number;
  /** Share of the interest paid away in tax, 0 to 1. */
  tax: number;
  /** Yearly inflation, as a fraction. Used for the real figures only. */
  inflation: number;
}

export interface BillYear {
  year: number;
  /** Value after tax at the end of the year. */
  value: number;
  interestGross: number;
  taxPaid: number;
  /** Value after tax in the money of today, after inflation. */
  real: number;
  /** Compound annual return after tax, from the start to this year end. */
  cagr: number;
  /** The same after inflation. */
  realCagr: number;
}

export interface BillFirstRoll {
  /** Quoted rate used for the first bill. */
  quote: number;
  price: number;
  /** True yield, before tax. Simple interest on the price paid. */
  yield: number;
  /** Yield before tax, with annual compounding. */
  effective: number;
  /** Yield after tax, with annual compounding. */
  effectiveAfterTax: number;
}

export interface BillResult {
  years: BillYear[];
  first: BillFirstRoll;
  /** Compound annual return after tax over the whole horizon. This is the T-bill benchmark. */
  cagr: number;
  realCagr: number;
  rolls: number;
}

export function validateBill(i: BillInputs): string | null {
  if (!Number.isFinite(i.amount) || i.amount <= 0) return 'Enter the amount to invest.';
  if (!Number.isInteger(i.years) || i.years < 1 || i.years > MAX_YEARS) return `Years must be a whole number from 1 to ${MAX_YEARS}.`;
  if (!BILL_TENORS.includes(i.tenor)) return 'The bill tenor must be 91, 182 or 364 days.';
  if (!Number.isFinite(i.rate) || i.rate < 0) return 'Enter the Treasury bill rate.';
  if (i.basis !== 'discount' && i.basis !== 'yield') return 'The rate basis must be discount or yield.';
  if (!Number.isFinite(i.drift)) return 'The yearly change in the rate is not a number.';
  if (!Number.isFinite(i.tax) || i.tax < 0 || i.tax > 1) return 'Tax must be between 0% and 100%.';
  if (!Number.isFinite(i.inflation) || i.inflation <= -1) return 'Inflation is not usable.';
  if (i.basis === 'discount') {
    // The highest discount rate is the one at the highest quote the drift can reach.
    const top = Math.max(i.rate, i.rate + i.drift * (i.years - 1));
    if (top * i.tenor / YEAR >= 1) return 'That discount rate is too high for the tenor: the price would be zero or below.';
  }
  return null;
}

/** True yield (simple interest on the price) for a quote of the given basis and tenor. */
export function trueYield(quote: number, basis: BillBasis, tenor: number): number {
  return basis === 'yield' ? quote : yieldFromPrice(priceFromDiscount(quote, tenor, YEAR), tenor, YEAR);
}

export function runBill(i: BillInputs): BillResult {
  const quoteAt = (day: number) => Math.max(0, i.rate + i.drift * Math.floor(day / YEAR));
  const yieldAt = (day: number) => trueYield(quoteAt(day), i.basis, i.tenor);
  const keep = 1 - i.tax;

  let value = i.amount;
  let day = 0;
  let gross = 0;
  let tax = 0;
  let rolls = 0;
  const years: BillYear[] = [];

  for (let yr = 1; yr <= i.years; yr++) {
    const target = yr * YEAR;
    while (day + i.tenor <= target) {
      const g = value * yieldAt(day) * (i.tenor / YEAR);
      value += g * keep;
      gross += g;
      tax += g * i.tax;
      day += i.tenor;
      rolls++;
    }
    // The part roll to the year end. It is not carried forward: the roll goes on next year from the same start.
    let v = value;
    let gg = gross;
    let tt = tax;
    if (day < target) {
      const g = value * yieldAt(day) * ((target - day) / YEAR);
      v += g * keep;
      gg += g;
      tt += g * i.tax;
    }
    const real = v / Math.pow(1 + i.inflation, yr);
    years.push({
      year: yr,
      value: v,
      interestGross: gg,
      taxPaid: tt,
      real,
      cagr: Math.pow(v / i.amount, 1 / yr) - 1,
      realCagr: Math.pow(real / i.amount, 1 / yr) - 1,
    });
  }

  const y0 = yieldAt(0);
  const q0 = quoteAt(0);
  const price = 100 / (1 + (y0 * i.tenor) / YEAR);
  const last = years[years.length - 1];
  return {
    years,
    first: {
      quote: q0,
      price,
      yield: y0,
      effective: effectiveFromPrice(price, i.tenor),
      effectiveAfterTax: Math.pow(1 + y0 * keep * (i.tenor / YEAR), YEAR / i.tenor) - 1,
    },
    cagr: last.cagr,
    realCagr: last.realCagr,
    rolls,
  };
}
