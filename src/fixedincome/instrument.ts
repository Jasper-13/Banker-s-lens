import { isIsoDate } from '../macro/indicators';
import {
  accrual,
  cashFlows,
  cleanFromYield,
  dirtyFromYield,
  FREQUENCIES,
  risk,
  shiftTable,
  validateBondTerms,
  yieldFromClean,
  yieldFromDirty,
  type Accrual,
  type BondTerms,
  type CashFlow,
  type Frequency,
  type Risk,
  type ShiftRow,
} from './bond';
import { interpolate, sanitizeCurve, usablePoints, type Curve } from './curve';
import { isDayCount, type DayCount } from './daycount';
import { daysBetween } from './dates';
import {
  billDays,
  billRisk,
  discountFromPrice,
  effectiveFromPrice,
  priceFromDiscount,
  priceFromYield,
  validateBillTerms,
  yieldFromPrice,
  YEAR_BASES,
  type BillRisk,
  type BillTerms,
  type YearBasis,
} from './tbill';

export type InstrumentType = 'tbill' | 'fgn' | 'euro' | 'corp' | 'other';
export type BondQuote = 'yield' | 'clean' | 'dirty';
export type BillQuote = 'discount' | 'price' | 'yield';

export const TYPE_LABEL: Record<InstrumentType, string> = {
  tbill: 'Treasury bill',
  fgn: 'FGN bond',
  euro: 'Eurobond',
  corp: 'Corporate bond',
  other: 'Other bond',
};
export const INSTRUMENT_TYPES = Object.keys(TYPE_LABEL) as InstrumentType[];

/**
 * Conventions a new instrument starts with. These are common market practice chosen by the author, not read
 * from any document, so they are labelled as analyst assumptions. Always confirm against the term sheet or
 * pricing supplement and change them on the instrument.
 */
export const TYPE_DEFAULTS: Record<InstrumentType, { currency: string; frequency: Frequency; dayCount: DayCount }> = {
  tbill: { currency: 'NGN', frequency: 2, dayCount: 'ACT/365' },
  fgn: { currency: 'NGN', frequency: 2, dayCount: 'ACT/ACT' },
  euro: { currency: 'USD', frequency: 2, dayCount: '30/360' },
  corp: { currency: 'NGN', frequency: 2, dayCount: 'ACT/ACT' },
  other: { currency: 'NGN', frequency: 2, dayCount: 'ACT/ACT' },
};

export interface Instrument {
  id: string;
  name: string;
  type: InstrumentType;
  currency: string;
  settlement: string;
  maturity: string;
  /** Face amount held, for the money value of the position. */
  nominal: number | null;
  /** Annual coupon rate as a fraction. Bonds only. */
  coupon: number | null;
  frequency: Frequency;
  dayCount: DayCount;
  /** Days in the year for bill rates. Bills only. */
  yearBasis: YearBasis;
  quoteKind: BondQuote | BillQuote;
  /** A yield or discount rate as a fraction, or a price per 100. */
  quote: number | null;
  curveId: string | null;
  notes: string;
}

export interface FixedIncomeState {
  instruments: Instrument[];
  curves: Curve[];
}

export const emptyFixedIncome = (): FixedIncomeState => ({ instruments: [], curves: [] });

export function newInstrumentId(): string {
  return 'fi_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export function isBill(i: Pick<Instrument, 'type'>): boolean {
  return i.type === 'tbill';
}

export function quoteKinds(type: InstrumentType): { id: string; label: string }[] {
  return type === 'tbill'
    ? [
        { id: 'discount', label: 'Discount rate' },
        { id: 'price', label: 'Price per 100' },
        { id: 'yield', label: 'True yield' },
      ]
    : [
        { id: 'yield', label: 'Yield to maturity' },
        { id: 'clean', label: 'Clean price per 100' },
        { id: 'dirty', label: 'Dirty price per 100' },
      ];
}

export function newInstrument(type: InstrumentType, today: string): Instrument {
  const d = TYPE_DEFAULTS[type];
  return {
    id: newInstrumentId(),
    name: `New ${TYPE_LABEL[type].toLowerCase()}`,
    type,
    currency: d.currency,
    settlement: today,
    maturity: '',
    nominal: null,
    coupon: type === 'tbill' ? null : 0,
    frequency: d.frequency,
    dayCount: d.dayCount,
    yearBasis: 365,
    quoteKind: type === 'tbill' ? 'discount' : 'yield',
    quote: null,
    curveId: null,
    notes: '',
  };
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function sanitizeInstrument(raw: unknown): Instrument | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const type = INSTRUMENT_TYPES.find((t) => t === o.type);
  if (!type) return null;
  const base = newInstrument(type, '');
  const kinds = quoteKinds(type).map((k) => k.id);
  return {
    id: typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : newInstrumentId(),
    name: typeof o.name === 'string' ? o.name.slice(0, 80) : base.name,
    type,
    currency: typeof o.currency === 'string' ? o.currency.toUpperCase().slice(0, 4) : base.currency,
    settlement: typeof o.settlement === 'string' && isIsoDate(o.settlement) ? o.settlement : '',
    maturity: typeof o.maturity === 'string' && isIsoDate(o.maturity) ? o.maturity : '',
    nominal: isNum(o.nominal) && o.nominal >= 0 ? o.nominal : null,
    coupon: type === 'tbill' ? null : isNum(o.coupon) && o.coupon >= 0 && o.coupon <= 1 ? o.coupon : 0,
    frequency: FREQUENCIES.find((f) => f === o.frequency) ?? base.frequency,
    dayCount: isDayCount(o.dayCount) ? o.dayCount : base.dayCount,
    yearBasis: YEAR_BASES.find((b) => b === o.yearBasis) ?? 365,
    quoteKind: (kinds.includes(o.quoteKind as string) ? o.quoteKind : base.quoteKind) as BondQuote | BillQuote,
    quote: isNum(o.quote) && o.quote > -1 && o.quote < 1000 ? o.quote : null,
    curveId: typeof o.curveId === 'string' && o.curveId ? o.curveId.slice(0, 40) : null,
    notes: typeof o.notes === 'string' ? o.notes.slice(0, 2000) : '',
  };
}

export function sanitizeFixedIncome(raw: unknown): FixedIncomeState {
  const out = emptyFixedIncome();
  if (!raw || typeof raw !== 'object') return out;
  const o = raw as Record<string, unknown>;
  const seen = new Set<string>();
  if (Array.isArray(o.instruments)) {
    for (const r of o.instruments.slice(0, 500)) {
      const i = sanitizeInstrument(r);
      if (i && !seen.has(i.id)) {
        seen.add(i.id);
        out.instruments.push(i);
      }
    }
  }
  const seenC = new Set<string>();
  if (Array.isArray(o.curves)) {
    for (const r of o.curves.slice(0, 50)) {
      const c = sanitizeCurve(r);
      if (c && !seenC.has(c.id)) {
        seenC.add(c.id);
        out.curves.push(c);
      }
    }
  }
  return out;
}

/* --------------------------------- running --------------------------------- */

export interface SpreadInfo {
  curveName: string;
  /** The curve yield at the instrument's remaining life. Null when the curve cannot give one. */
  benchmark: number | null;
  /** Instrument yield less benchmark, in basis points. */
  bps: number | null;
  note: string;
}

export interface BondRun {
  kind: 'bond';
  terms: BondTerms;
  acc: Accrual;
  yield: number;
  clean: number;
  dirty: number;
  accrued: number;
  currentYield: number;
  effectiveYield: number;
  risk: Risk;
  years: number;
  flows: CashFlow[];
  shifts: ShiftRow[];
  spread: SpreadInfo | null;
  /** Money value of the position when a face amount is entered. */
  position: { value: number; accruedAmount: number; dv01: number } | null;
}

export interface BillRun {
  kind: 'bill';
  terms: BillTerms;
  days: number;
  price: number;
  discount: number;
  yield: number;
  effectiveYield: number;
  risk: BillRisk;
  years: number;
  spread: SpreadInfo | null;
  position: { cost: number; interest: number; dv01: number } | null;
}

export type RunResult = { ok: true; run: BondRun | BillRun } | { ok: false; error: string };

export const YEAR_DAYS = 365;

function spreadFor(inst: Instrument, curves: Curve[], y: number, years: number): SpreadInfo | null {
  if (!inst.curveId) return null;
  const c = curves.find((x) => x.id === inst.curveId);
  if (!c) return { curveName: '', benchmark: null, bps: null, note: 'The chosen curve no longer exists.' };
  const pts = usablePoints(c);
  const b = interpolate(c, years);
  if (b === null) {
    const note =
      pts.length < 2
        ? 'The curve needs at least two points.'
        : new Set(pts.map((p) => p.years)).size < pts.length
          ? 'The curve has two points at the same maturity.'
          : `The remaining life of ${years.toFixed(2)} years is outside the curve (${pts[0].years} to ${pts[pts.length - 1].years} years).`;
    return { curveName: c.name, benchmark: null, bps: null, note };
  }
  return { curveName: c.name, benchmark: b, bps: (y - b) * 10_000, note: '' };
}

export function runInstrument(inst: Instrument, curves: Curve[] = []): RunResult {
  if (inst.quote === null) return { ok: false, error: 'Enter the quote to see the results.' };
  if (isBill(inst)) return runBill(inst, curves);
  return runBond(inst, curves);
}

function runBond(inst: Instrument, curves: Curve[]): RunResult {
  const terms: BondTerms = { settlement: inst.settlement, maturity: inst.maturity, coupon: inst.coupon ?? 0, frequency: inst.frequency, dayCount: inst.dayCount };
  const err = validateBondTerms(terms);
  if (err) return { ok: false, error: err };
  const acc = accrual(terms);
  const q = inst.quote as number;
  let y: number | null;
  if (inst.quoteKind === 'yield') y = q;
  else if (inst.quoteKind === 'clean') y = yieldFromClean(terms, q, acc);
  else y = yieldFromDirty(terms, q, acc);
  if (y === null || !Number.isFinite(y)) return { ok: false, error: 'No yield reproduces that price. Check the price and the dates.' };
  if (y <= -terms.frequency) return { ok: false, error: 'The yield is too low to price.' };
  const dirty = dirtyFromYield(terms, y, acc);
  const clean = cleanFromYield(terms, y, acc);
  const r = risk(terms, y, acc);
  const years = daysBetween(terms.settlement, terms.maturity) / YEAR_DAYS;
  const nominal = inst.nominal;
  return {
    ok: true,
    run: {
      kind: 'bond',
      terms,
      acc,
      yield: y,
      clean,
      dirty,
      accrued: acc.accrued,
      currentYield: (100 * terms.coupon) / clean,
      effectiveYield: Math.pow(1 + y / terms.frequency, terms.frequency) - 1,
      risk: r,
      years,
      flows: cashFlows(terms, acc),
      shifts: shiftTable(terms, y, acc),
      spread: spreadFor(inst, curves, y, years),
      position: nominal !== null && nominal > 0 ? { value: (dirty / 100) * nominal, accruedAmount: (acc.accrued / 100) * nominal, dv01: (r.dv01 / 100) * nominal } : null,
    },
  };
}

function runBill(inst: Instrument, curves: Curve[]): RunResult {
  const terms: BillTerms = { settlement: inst.settlement, maturity: inst.maturity, yearBasis: inst.yearBasis };
  const err = validateBillTerms(terms);
  if (err) return { ok: false, error: err };
  const days = billDays(terms);
  const B = terms.yearBasis;
  const q = inst.quote as number;
  let price: number;
  if (inst.quoteKind === 'discount') price = priceFromDiscount(q, days, B);
  else if (inst.quoteKind === 'price') price = q;
  else price = priceFromYield(q, days, B);
  if (!Number.isFinite(price) || price <= 0 || price > 1000) return { ok: false, error: 'That quote does not give a positive price.' };
  const y = yieldFromPrice(price, days, B);
  const r = billRisk(price, y, days, B);
  const years = days / YEAR_DAYS;
  const nominal = inst.nominal;
  return {
    ok: true,
    run: {
      kind: 'bill',
      terms,
      days,
      price,
      discount: discountFromPrice(price, days, B),
      yield: y,
      effectiveYield: effectiveFromPrice(price, days),
      risk: r,
      years,
      spread: spreadFor(inst, curves, y, years),
      position: nominal !== null && nominal > 0 ? { cost: (price / 100) * nominal, interest: ((100 - price) / 100) * nominal, dv01: (r.dv01 / 100) * nominal } : null,
    },
  };
}
