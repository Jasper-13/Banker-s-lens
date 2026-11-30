/**
 * Excel layout of the fixed income workbook (one instrument per file). It is a contract between the writer
 * and the parity script, like the other layout files. The workbook is not read back on import: instruments
 * live in the app and in the JSON backup.
 *
 * Instrument sheet: column A label, B value, C note. Bond rows and bill rows are listed below.
 * Cash flows sheet (bonds only): one row per coupon still to be paid, from row CF_FIRST.
 * Curve sheet (when a usable curve is chosen): points from row CURVE_FIRST, sorted by years.
 */
export const SHEET_INSTRUMENT = 'Instrument';
export const SHEET_FLOWS = 'Cash flows';
export const SHEET_CURVE = 'Curve';

export const CF_FIRST = 5;
export const CURVE_FIRST = 8;

/** Bond rows on the Instrument sheet. */
export const BR = {
  name: 6,
  type: 7,
  currency: 8,
  settle: 9,
  maturity: 10,
  coupon: 11,
  freq: 12,
  basis: 13,
  nominal: 14,
  quoteKind: 15,
  quote: 16,
  sectionAccrual: 18,
  pcd: 19,
  ncd: 20,
  n: 21,
  A: 22,
  E: 23,
  DSC: 24,
  tau: 25,
  c: 26,
  accrued: 27,
  sectionYield: 29,
  yield: 30,
  check: 31,
  dirty: 32,
  clean: 33,
  currentYield: 34,
  effYield: 35,
  years: 36,
  sectionRisk: 38,
  mac: 39,
  mod: 40,
  conv: 41,
  dv01: 42,
  sectionPosition: 44,
  value: 45,
  accAmount: 46,
  dv01Amount: 47,
  sectionSpread: 49,
  curveName: 50,
  bench: 51,
  segment: 52,
  spread: 53,
  sectionShift: 55,
  shiftHead: 56,
  shiftFirst: 57,
} as const;

/** Bill rows on the Instrument sheet. */
export const LR = {
  name: 6,
  type: 7,
  currency: 8,
  settle: 9,
  maturity: 10,
  basis: 11,
  nominal: 12,
  quoteKind: 13,
  quote: 14,
  sectionPrice: 16,
  days: 17,
  price: 18,
  discount: 19,
  yield: 20,
  effYield: 21,
  years: 22,
  sectionRisk: 24,
  mac: 25,
  mod: 26,
  conv: 27,
  dv01: 28,
  sectionPosition: 30,
  cost: 31,
  interest: 32,
  dv01Amount: 33,
  sectionSpread: 35,
  curveName: 36,
  bench: 37,
  segment: 38,
  spread: 39,
} as const;
