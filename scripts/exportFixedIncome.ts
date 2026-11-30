/**
 * Developer utility for the Phase 4 parity check. Writes one fixed income workbook and the engine's expected
 * values for it, so LibreOffice can recalculate the formulas and be compared with the TypeScript results.
 *
 * Usage: npx tsx scripts/exportFixedIncome.ts <outputDir> <variant>
 * Variants: fgn, euro, zero, last, eom, bill, bill360, outside
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Curve } from '../src/fixedincome/curve';
import { newInstrument, type Instrument } from '../src/fixedincome/instrument';
import { buildFixedIncomeWorkbook } from '../src/io/fixedIncomeSheets';

const out = process.argv[2];
const variant = process.argv[3] ?? 'fgn';
if (!out) {
  console.error('Usage: npx tsx scripts/exportFixedIncome.ts <outputDir> <variant>');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const curve: Curve = {
  id: 'cv1',
  name: 'Test curve',
  asOf: '2026-11-10',
  source: 'Typed in for the parity test',
  points: [
    { years: 10, yield: 0.185 },
    { years: 0.25, yield: 0.17 },
    { years: 1, yield: 0.165 },
    { years: 5, yield: 0.178 },
    { years: 3, yield: null },
  ],
};

const base = (type: Parameters<typeof newInstrument>[0], o: Partial<Instrument>): Instrument => ({ ...newInstrument(type, '2026-11-11'), name: `Parity ${variant}`, curveId: 'cv1', ...o });
const variants: Record<string, Instrument> = {
  // Mid-period FGN bond, actual/actual, quoted by yield, with a position and a spread.
  fgn: base('fgn', { settlement: '2026-12-20', maturity: '2034-05-15', coupon: 0.1498, frequency: 2, dayCount: 'ACT/ACT', quoteKind: 'yield', quote: 0.1925, nominal: 250_000_000 }),
  // Eurobond quoted by clean price, 30/360, settlement exactly on a coupon date, maturity at the end of February.
  euro: base('euro', { settlement: '2026-08-28', maturity: '2031-02-28', coupon: 0.0875, frequency: 2, dayCount: '30/360', quoteKind: 'clean', quote: 96.5, nominal: 2_000_000 }),
  // Zero coupon, quarterly, 30E/360, quoted by dirty price.
  zero: base('corp', { settlement: '2026-11-30', maturity: '2031-05-31', coupon: 0, frequency: 4, dayCount: '30E/360', quoteKind: 'dirty', quote: 48.25, nominal: null }),
  // One coupon left (simple interest in the last period), actual/360.
  last: base('other', { settlement: '2026-11-11', maturity: '2027-03-11', coupon: 0.12, frequency: 2, dayCount: 'ACT/360', quoteKind: 'yield', quote: 0.21, nominal: 10_000_000 }),
  // Month end maturity on an annual bond, actual/365.
  eom: base('corp', { settlement: '2027-02-15', maturity: '2036-08-31', coupon: 0.135, frequency: 1, dayCount: 'ACT/365', quoteKind: 'clean', quote: 88.125, nominal: 1_000_000 }),
  // Bill quoted by discount rate, 365 days, with a curve and a position.
  bill: base('tbill', { settlement: '2026-11-11', maturity: '2027-05-12', quoteKind: 'discount', quote: 0.1825, yearBasis: 365, nominal: 500_000_000 }),
  // Bill quoted by true yield on a 360 day basis.
  bill360: base('tbill', { settlement: '2026-11-11', maturity: '2027-11-10', quoteKind: 'yield', quote: 0.215, yearBasis: 360, nominal: null }),
  // A bond whose remaining life is beyond the curve, so the spread is blank.
  outside: base('fgn', { settlement: '2026-11-11', maturity: '2046-11-11', coupon: 0.1535, frequency: 2, dayCount: 'ACT/ACT', quoteKind: 'yield', quote: 0.19, nominal: 100_000_000 }),
};

const inst = variants[variant];
if (!inst) {
  console.error(`Unknown variant ${variant}`);
  process.exit(1);
}
const { wb, checks } = buildFixedIncomeWorkbook(inst, [curve], '2026-11-11');
await wb.xlsx.writeFile(join(out, 'sample.xlsx'));
writeFileSync(join(out, 'expected.json'), JSON.stringify({ variant, checks }, null, 1));
console.log(`${variant}: ${checks.length} figures to compare`);
