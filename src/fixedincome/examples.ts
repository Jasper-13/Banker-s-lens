import type { Curve } from './curve';
import { newInstrument, type Instrument } from './instrument';

/** Marks the fictional examples so the screen can tell them apart and not load them twice. */
export const EXAMPLE_NOTE = 'Fictional example for trying the screen. Not a market quote.';

/**
 * Three fictional instruments and a fictional curve, with fixed dates so the results do not change from day
 * to day. The numbers are made up for illustration and are not quotes of any real security.
 */
export function exampleFixedIncome(): { instruments: Instrument[]; curves: Curve[] } {
  const curve: Curve = {
    id: 'cv_example',
    name: 'Example naira curve (fictional)',
    asOf: '2026-11-10',
    source: 'Fictional example, not a market quote',
    points: [
      { years: 0.25, yield: 0.17 },
      { years: 1, yield: 0.18 },
      { years: 5, yield: 0.19 },
      { years: 10, yield: 0.195 },
    ],
  };
  const mk = (type: Parameters<typeof newInstrument>[0], o: Partial<Instrument>): Instrument => ({ ...newInstrument(type, '2026-11-11'), curveId: curve.id, notes: EXAMPLE_NOTE, ...o });
  return {
    curves: [curve],
    instruments: [
      mk('fgn', { name: 'Example naira bond 2034', maturity: '2034-05-15', coupon: 0.14, frequency: 2, dayCount: 'ACT/ACT', quoteKind: 'yield', quote: 0.19, nominal: 100_000_000 }),
      mk('euro', { name: 'Example Eurobond 2031', currency: 'USD', maturity: '2031-02-28', coupon: 0.0825, frequency: 2, dayCount: '30/360', quoteKind: 'clean', quote: 94.5, nominal: 1_000_000, curveId: null }),
      mk('tbill', { name: 'Example 182 day bill', maturity: '2027-05-12', quoteKind: 'discount', quote: 0.185, yearBasis: 365, nominal: 500_000_000 }),
    ],
  };
}
