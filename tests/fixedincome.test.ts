import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { accrual, cashFlows, cleanFromYield, dirtyFromYield, risk, shiftTable, validateBondTerms, yieldFromClean, yieldFromDirty, type BondTerms } from '../src/fixedincome/bond';
import { emptyCurve, interpolate, curveIssues, sanitizeCurve, type Curve } from '../src/fixedincome/curve';
import { addMonths, daysBetween, fromSerial, isValidDate, toSerial } from '../src/fixedincome/dates';
import { days30E, days30US } from '../src/fixedincome/daycount';
import { emptyFixedIncome, newInstrument, runInstrument, sanitizeFixedIncome, TYPE_LABEL, type Instrument } from '../src/fixedincome/instrument';
import { buildFixedIncomeWorkbook, fixedIncomeToBytes } from '../src/io/fixedIncomeSheets';
import { BR, CF_FIRST, SHEET_CURVE, SHEET_FLOWS, SHEET_INSTRUMENT } from '../src/io/fixedIncomeLayout';
import { billRisk, discountFromPrice, effectiveFromPrice, priceFromDiscount, priceFromYield, validateBillTerms, yieldFromPrice } from '../src/fixedincome/tbill';

const bond = (o: Partial<BondTerms> = {}): BondTerms => ({ settlement: '2026-11-11', maturity: '2036-11-11', coupon: 0.06, frequency: 2, dayCount: '30/360', ...o });

describe('dates', () => {
  it('validates real dates only', () => {
    expect(isValidDate('2026-02-28')).toBe(true);
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('11/11/2026')).toBe(false);
    expect(isValidDate('')).toBe(false);
  });
  it('counts days across leap years and round trips serials', () => {
    expect(daysBetween('2027-02-28', '2028-02-29')).toBe(366);
    expect(daysBetween('2026-11-11', '2026-11-10')).toBe(-1);
    expect(fromSerial(toSerial('2026-11-11'))).toBe('2026-11-11');
  });
  it('adds months, cutting back to month end, and keeps month end dates on month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-08-30', -6)).toBe('2026-02-28');
    expect(addMonths('2031-02-28', -6, true)).toBe('2030-08-31');
    expect(addMonths('2031-02-28', -6, false)).toBe('2030-08-28');
    expect(addMonths('2026-11-11', -12)).toBe('2025-11-11');
  });
  it('30/360 day counts follow the US and European rules', () => {
    expect(days30US('2026-01-31', '2026-03-31')).toBe(60);
    expect(days30US('2026-02-28', '2026-08-31')).toBe(180);
    expect(days30E('2026-01-31', '2026-03-31')).toBe(60);
    expect(days30E('2026-01-30', '2026-02-28')).toBe(28);
  });
});

describe('accrual and schedule', () => {
  it('finds the coupon dates around settlement and the count of coupons left', () => {
    const a = accrual({ ...bond(), settlement: '2026-12-20', maturity: '2030-05-15', dayCount: 'ACT/ACT' });
    expect(a.pcd).toBe('2026-11-15');
    expect(a.ncd).toBe('2027-05-15');
    expect(a.n).toBe(7);
    expect(a.A).toBe(35);
    expect(a.E).toBe(181);
    expect(a.DSC).toBe(146);
  });
  it('accrues nothing on a coupon date and a full coupon the day before', () => {
    expect(accrual(bond({ maturity: '2030-11-11' })).accrued).toBe(0);
    const day = accrual(bond({ settlement: '2026-11-10', maturity: '2030-11-11', dayCount: 'ACT/ACT' }));
    expect(day.accrued).toBeCloseTo(3 * (day.A / day.E), 12);
    expect(day.accrued).toBeLessThan(3);
  });
  it('builds the cash flows: coupons, then coupon plus redemption', () => {
    const t = bond({ maturity: '2028-11-11' });
    const f = cashFlows(t);
    expect(f.map((x) => x.date)).toEqual(['2027-05-11', '2027-11-11', '2028-05-11', '2028-11-11']);
    expect(f.map((x) => x.amount)).toEqual([3, 3, 3, 103]);
    expect(f.map((x) => x.t)).toEqual([1, 2, 3, 4]);
  });
  it('rejects bad inputs in plain words', () => {
    expect(validateBondTerms(bond({ maturity: '2026-11-11' }))).toMatch(/after settlement/);
    expect(validateBondTerms(bond({ settlement: '' }))).toMatch(/settlement/);
    expect(validateBondTerms(bond({ coupon: 1.5 }))).toMatch(/coupon/);
    expect(validateBondTerms(bond({ maturity: '2150-01-01', frequency: 4 }))).toMatch(/coupon periods/);
    expect(validateBondTerms(bond())).toBeNull();
  });
});

describe('published examples (Excel documentation, confirmed against LibreOffice)', () => {
  it('PRICE: 5.75% bond, 6.5% yield, 30/360, semiannual', () => {
    const t = bond({ settlement: '2008-02-15', maturity: '2017-11-15', coupon: 0.0575 });
    expect(cleanFromYield(t, 0.065)).toBeCloseTo(94.63436162, 7);
  });
  it('YIELD: price 95.04287 gives 6.5%', () => {
    const t = bond({ settlement: '2008-02-15', maturity: '2016-11-15', coupon: 0.0575 });
    expect(yieldFromClean(t, 95.04287)!).toBeCloseTo(0.065, 7);
  });
  it('DURATION and MDURATION: 8% bond, 9% yield, actual/actual', () => {
    const t = bond({ settlement: '2008-01-01', maturity: '2016-01-01', coupon: 0.08, dayCount: 'ACT/ACT' });
    const r = risk(t, 0.09);
    expect(r.macaulay).toBeCloseTo(5.993775, 6);
    expect(r.modified).toBeCloseTo(5.73567, 5);
  });
});

describe('closed form checks', () => {
  it('a bond priced at its coupon rate is worth par', () => {
    for (const f of [1, 2, 4] as const) {
      const t = bond({ frequency: f, dayCount: '30/360', coupon: 0.08 });
      expect(cleanFromYield(t, 0.08)).toBeCloseTo(100, 10);
    }
  });
  it('textbook price: 10 year 6% semiannual at 8% is 86.4097', () => {
    expect(cleanFromYield(bond(), 0.08)).toBeCloseTo(86.40967, 4);
  });
  it('zero coupon: duration equals maturity and convexity has the closed form', () => {
    const t = bond({ coupon: 0, frequency: 2, maturity: '2036-11-11' });
    const y = 0.1;
    const n = 20;
    expect(cleanFromYield(t, y)).toBeCloseTo(100 / Math.pow(1.05, n), 10);
    const r = risk(t, y);
    expect(r.macaulay).toBeCloseTo(10, 10);
    expect(r.modified).toBeCloseTo(10 / 1.05, 10);
    expect(r.convexity).toBeCloseTo((n * (n + 1)) / (4 * 1.05 * 1.05), 10);
  });
  it('par bond duration has the closed form (1+i)/i x (1 - (1+i)^-n) / f', () => {
    const t = bond({ coupon: 0.07, frequency: 2 });
    const i = 0.035;
    const expected = ((1 + i) / i) * (1 - Math.pow(1 + i, -20)) / 2;
    expect(risk(t, 0.07).macaulay).toBeCloseTo(expected, 9);
  });
  it('DV01 is modified duration times dirty price times one basis point', () => {
    const t = bond({ settlement: '2026-12-20', dayCount: 'ACT/ACT' });
    const r = risk(t, 0.09);
    expect(r.dv01).toBeCloseTo((r.modified * dirtyFromYield(t, 0.09)) / 10_000, 12);
    const up = dirtyFromYield(t, 0.09 + 0.0001);
    expect(dirtyFromYield(t, 0.09) - up).toBeCloseTo(r.dv01, 4);
  });
});

describe('risk measures agree with bumping the yield, in every path', () => {
  const cases: BondTerms[] = [
    bond(),
    bond({ settlement: '2026-12-20', maturity: '2034-05-15', dayCount: 'ACT/ACT' }),
    bond({ frequency: 4, dayCount: 'ACT/360', settlement: '2026-11-30', maturity: '2029-08-31' }),
    bond({ frequency: 1, dayCount: 'ACT/365', maturity: '2056-11-11', coupon: 0.12 }),
    bond({ coupon: 0, dayCount: '30E/360', settlement: '2026-11-11', maturity: '2031-05-31' }),
    bond({ settlement: '2026-11-11', maturity: '2027-03-11', dayCount: 'ACT/ACT' }), // one coupon left
    bond({ settlement: '2026-11-11', maturity: '2027-11-11', frequency: 1, coupon: 0.15 }), // one coupon left
  ];
  for (const [i, t] of cases.entries()) {
    it(`case ${i + 1}: modified duration, convexity and Macaulay`, () => {
      const y = 0.17;
      const h = 1e-5;
      const p = dirtyFromYield(t, y);
      const up = dirtyFromYield(t, y + h);
      const dn = dirtyFromYield(t, y - h);
      const r = risk(t, y);
      expect(r.modified).toBeCloseTo(-(up - dn) / (2 * h * p), 6);
      expect(r.convexity).toBeCloseTo((up + dn - 2 * p) / (h * h * p), 3);
      const a = accrual(t);
      const v = a.n === 1 ? 1 + (a.tau * y) / t.frequency : 1 + y / t.frequency;
      expect(r.macaulay).toBeCloseTo(r.modified * v, 10);
    });
  }
});

describe('yield solver', () => {
  it('round trips price to yield across many bonds and yields, including negative and very high', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = 0; i < 300; i++) {
      const freq = ([1, 2, 4] as const)[Math.floor(rnd() * 3)];
      const dc = (['30/360', 'ACT/ACT', 'ACT/360', 'ACT/365', '30E/360'] as const)[Math.floor(rnd() * 5)];
      const settlement = fromSerial(toSerial('2026-11-11') + Math.floor(rnd() * 300));
      const maturity = fromSerial(toSerial(settlement) + 20 + Math.floor(rnd() * 365 * 30));
      const t: BondTerms = { settlement, maturity, coupon: rnd() < 0.15 ? 0 : Math.round(rnd() * 250) / 1000, frequency: freq, dayCount: dc };
      const y = -0.02 + rnd() * 0.8;
      const clean = cleanFromYield(t, y);
      const back = yieldFromClean(t, clean)!;
      expect(back, JSON.stringify(t)).toBeCloseTo(y, 9);
    }
  });
  it('returns null when no yield can give the price', () => {
    expect(yieldFromDirty(bond(), 0)).toBeNull();
    expect(yieldFromDirty(bond(), -5)).toBeNull();
    expect(yieldFromDirty(bond(), 1e9)).toBeNull();
    expect(yieldFromDirty(bond(), 1e-9)).toBeNull();
    expect(yieldFromDirty(bond(), NaN)).toBeNull();
  });
});

describe('price sensitivity table', () => {
  it('lists exact changes and the two estimates, and convexity improves the estimate', () => {
    const t = bond({ settlement: '2026-12-20', dayCount: 'ACT/ACT' });
    const rows = shiftTable(t, 0.1);
    expect(rows.map((r) => r.bp)).toEqual([-200, -100, -50, -25, 25, 50, 100, 200]);
    for (const r of rows) {
      expect(Math.abs(r.byConvexity - r.change)).toBeLessThan(Math.abs(r.byDuration - r.change));
      expect(r.yield).toBeCloseTo(0.1 + r.bp / 10_000, 12);
    }
    const down = rows[0];
    const up = rows[7];
    expect(down.change).toBeGreaterThan(0);
    expect(up.change).toBeLessThan(0);
    expect(down.change).toBeGreaterThan(-up.change); // positive convexity
  });
});

describe('treasury bills', () => {
  const t = { settlement: '2026-11-11', maturity: '2027-02-10', yearBasis: 365 as const }; // 91 days
  it('prices from a discount rate and gives the true yield', () => {
    expect(daysBetween(t.settlement, t.maturity)).toBe(91);
    const p = priceFromDiscount(0.09, 91, 365);
    expect(p).toBeCloseTo(100 * (1 - (0.09 * 91) / 365), 12);
    expect(p).toBeCloseTo(97.75616, 4);
    const y = yieldFromPrice(p, 91, 365);
    expect(y).toBeCloseTo(((100 - p) / p) * (365 / 91), 12);
    expect(y).toBeGreaterThan(0.09);
  });
  it('converts both ways and the 360 basis differs', () => {
    const p = priceFromDiscount(0.18, 182, 365);
    expect(discountFromPrice(p, 182, 365)).toBeCloseTo(0.18, 12);
    expect(priceFromYield(yieldFromPrice(p, 182, 365), 182, 365)).toBeCloseTo(p, 10);
    expect(priceFromDiscount(0.18, 182, 360)).not.toBeCloseTo(p, 3);
  });
  it('effective annual yield compounds the holding period return', () => {
    const p = 100 / 1.02; // 2% over 91 days
    expect(effectiveFromPrice(p, 91)).toBeCloseTo(Math.pow(1.02, 365 / 91) - 1, 12);
    expect(effectiveFromPrice(p, 365)).toBeCloseTo(0.02, 12);
  });
  it('risk measures match bumping the yield', () => {
    const days = 182;
    const y = 0.2;
    const p = priceFromYield(y, days, 365);
    const r = billRisk(p, y, days, 365);
    const h = 1e-6;
    const up = priceFromYield(y + h, days, 365);
    const dn = priceFromYield(y - h, days, 365);
    expect(r.modified).toBeCloseTo(-(up - dn) / (2 * h * p), 6);
    expect(r.convexity).toBeCloseTo((up + dn - 2 * p) / (h * h * p), 3);
    expect(r.macaulay).toBeCloseTo(182 / 365, 12);
    expect(r.dv01).toBeCloseTo(p - up > 0 ? (dn - up) / 2 / h / 10_000 : 0, 6);
  });
  it('validates the dates and the length', () => {
    expect(validateBillTerms(t)).toBeNull();
    expect(validateBillTerms({ ...t, maturity: '2026-11-11' })).toMatch(/after settlement/);
    expect(validateBillTerms({ ...t, maturity: '2028-01-01' })).toMatch(/bond calculator/);
  });
});

describe('curves and spreads', () => {
  const curve: Curve = { id: 'c1', name: 'Test curve', asOf: '2026-11-10', source: 'Typed in for the test', points: [{ years: 10, yield: 0.19 }, { years: 1, yield: 0.15 }, { years: 5, yield: 0.17 }] };
  it('interpolates in a straight line and returns n.m. outside the curve', () => {
    expect(interpolate(curve, 1)).toBeCloseTo(0.15, 12);
    expect(interpolate(curve, 3)).toBeCloseTo(0.16, 12);
    expect(interpolate(curve, 7.5)).toBeCloseTo(0.18, 12);
    expect(interpolate(curve, 10)).toBeCloseTo(0.19, 12);
    expect(interpolate(curve, 0.5)).toBeNull();
    expect(interpolate(curve, 11)).toBeNull();
  });
  it('refuses to interpolate on a curve with fewer than two points or a repeated maturity', () => {
    expect(interpolate(emptyCurve(), 3)).toBeNull();
    expect(interpolate({ ...curve, points: [{ years: 1, yield: 0.1 }, { years: 1, yield: 0.2 }] }, 1)).toBeNull();
  });
  it('flags missing source, date, points and stale data', () => {
    expect(curveIssues(curve, '2026-11-11')).toEqual([]);
    expect(curveIssues({ ...curve, source: '' })).toContain('Needs a source and an as-of date.');
    expect(curveIssues(curve, '2026-12-10')[0]).toMatch(/Stale/);
    expect(curveIssues(emptyCurve())).toContain('Needs at least two points.');
  });
  it('sanitises stored data', () => {
    const c = sanitizeCurve({ id: 'x', name: 5, asOf: 'bad', source: 'S', points: [{ years: -3, yield: 0.1 }, { years: 2, yield: 'x' }, null, { years: 4, yield: 0.2 }] })!;
    expect(c.asOf).toBe('');
    expect(c.points).toEqual([{ years: null, yield: 0.1 }, { years: 2, yield: null }, { years: 4, yield: 0.2 }]);
    expect(sanitizeCurve(null)).toBeNull();
  });
});

describe('instruments', () => {
  const inst = (o: Partial<Instrument>): Instrument => ({ ...newInstrument('fgn', '2026-11-11'), maturity: '2036-11-11', coupon: 0.06, dayCount: '30/360', quote: 0.08, ...o });
  it('runs a bond from a yield, a clean price and a dirty price to the same answer', () => {
    const a = runInstrument(inst({ quoteKind: 'yield', quote: 0.08, settlement: '2026-12-20', dayCount: 'ACT/ACT' }));
    if (!a.ok || a.run.kind !== 'bond') throw new Error('expected a bond run');
    const b = runInstrument(inst({ quoteKind: 'clean', quote: a.run.clean, settlement: '2026-12-20', dayCount: 'ACT/ACT' }));
    const c = runInstrument(inst({ quoteKind: 'dirty', quote: a.run.dirty, settlement: '2026-12-20', dayCount: 'ACT/ACT' }));
    if (!b.ok || !c.ok || b.run.kind !== 'bond' || c.run.kind !== 'bond') throw new Error('expected bond runs');
    expect(b.run.yield).toBeCloseTo(0.08, 9);
    expect(c.run.yield).toBeCloseTo(0.08, 9);
    expect(a.run.dirty - a.run.clean).toBeCloseTo(a.run.accrued, 12);
    expect(a.run.effectiveYield).toBeCloseTo(Math.pow(1.04, 2) - 1, 12);
    expect(a.run.currentYield).toBeCloseTo(6 / a.run.clean, 12);
  });
  it('values the position from the face amount', () => {
    const r = runInstrument(inst({ nominal: 5_000_000 }));
    if (!r.ok || r.run.kind !== 'bond') throw new Error('x');
    expect(r.run.position!.value).toBeCloseTo((r.run.dirty / 100) * 5_000_000, 6);
    expect(r.run.position!.dv01).toBeCloseTo((r.run.risk.dv01 / 100) * 5_000_000, 6);
    expect(runInstrument(inst({ nominal: null }))).toMatchObject({ ok: true });
  });
  it('explains what is missing or wrong instead of showing a number', () => {
    expect(runInstrument(inst({ quote: null }))).toEqual({ ok: false, error: 'Enter the quote to see the results.' });
    const bad = runInstrument(inst({ maturity: '' }));
    expect(bad.ok).toBe(false);
    const nonsense = runInstrument(inst({ quoteKind: 'clean', quote: 0.5, coupon: 0 }));
    expect(nonsense.ok).toBe(true);
    expect(runInstrument(inst({ quoteKind: 'clean', quote: 1e7 })).ok).toBe(false);
  });
  it('runs a bill from a discount rate, a price and a yield', () => {
    const base = { ...newInstrument('tbill', '2026-11-11'), maturity: '2027-05-12' }; // 182 days
    const a = runInstrument({ ...base, quoteKind: 'discount', quote: 0.18 });
    if (!a.ok || a.run.kind !== 'bill') throw new Error('expected a bill run');
    expect(a.run.days).toBe(182);
    expect(a.run.price).toBeCloseTo(100 * (1 - (0.18 * 182) / 365), 10);
    const b = runInstrument({ ...base, quoteKind: 'price', quote: a.run.price });
    const c = runInstrument({ ...base, quoteKind: 'yield', quote: a.run.yield });
    if (!b.ok || !c.ok || b.run.kind !== 'bill' || c.run.kind !== 'bill') throw new Error('x');
    expect(b.run.discount).toBeCloseTo(0.18, 10);
    expect(c.run.discount).toBeCloseTo(0.18, 10);
    expect(runInstrument({ ...base, quoteKind: 'discount', quote: 5 }).ok).toBe(false);
  });
  it('computes the spread to a curve, and says why when it cannot', () => {
    const curve: Curve = { id: 'c1', name: 'FGN test', asOf: '2026-11-10', source: 's', points: [{ years: 1, yield: 0.15 }, { years: 12, yield: 0.19 }] };
    const r = runInstrument(inst({ curveId: 'c1', quoteKind: 'yield', quote: 0.2 }), [curve]);
    if (!r.ok || r.run.kind !== 'bond') throw new Error('x');
    const years = daysBetween('2026-11-11', '2036-11-11') / 365;
    const bench = interpolate(curve, years);
    expect(r.run.spread!.benchmark).toBeCloseTo(bench!, 12);
    expect(r.run.spread!.bps).toBeCloseTo((0.2 - bench!) * 10_000, 8);
    const out = runInstrument(inst({ curveId: 'c1', maturity: '2050-11-11' }), [curve]);
    if (!out.ok || out.run.kind !== 'bond') throw new Error('x');
    expect(out.run.spread!.bps).toBeNull();
    expect(out.run.spread!.note).toMatch(/outside the curve/);
    const gone = runInstrument(inst({ curveId: 'nope' }), [curve]);
    if (!gone.ok || gone.run.kind !== 'bond') throw new Error('x');
    expect(gone.run.spread!.note).toMatch(/no longer exists/);
    const none = runInstrument(inst({ curveId: null }), [curve]);
    if (!none.ok || none.run.kind !== 'bond') throw new Error('x');
    expect(none.run.spread).toBeNull();
  });
});

describe('stored data', () => {
  it('survives garbage and unknown values', () => {
    expect(sanitizeFixedIncome(null)).toEqual(emptyFixedIncome());
    expect(sanitizeFixedIncome('x')).toEqual(emptyFixedIncome());
    const s = sanitizeFixedIncome({
      instruments: [
        { id: 'a', type: 'fgn', name: 'A', settlement: '2026-02-30', maturity: '2030-01-01', coupon: 7, frequency: 3, dayCount: 'bad', quoteKind: 'discount', quote: 0.1, nominal: -5 },
        { id: 'a', type: 'fgn' },
        { id: 'b', type: 'nonsense' },
        null,
        { id: 't', type: 'tbill', coupon: 0.1, quoteKind: 'clean', yearBasis: 300 },
      ],
      curves: [{ id: 'c', points: 'x' }, 5],
    });
    expect(s.instruments.map((i) => i.id)).toEqual(['a', 't']);
    const a = s.instruments[0];
    expect(a.settlement).toBe('');
    expect(a.coupon).toBe(0);
    expect(a.frequency).toBe(2);
    expect(a.dayCount).toBe('ACT/ACT');
    expect(a.quoteKind).toBe('yield');
    expect(a.nominal).toBeNull();
    const t = s.instruments[1];
    expect(t.coupon).toBeNull();
    expect(t.quoteKind).toBe('discount');
    expect(t.yearBasis).toBe(365);
    expect(s.curves).toHaveLength(1);
  });
  it('round trips through JSON', () => {
    const state = { instruments: [{ ...newInstrument('euro', '2026-11-11'), maturity: '2031-11-11', coupon: 0.075, quote: 0.09 }], curves: [{ ...emptyCurve('UST'), asOf: '2026-11-10', source: 'x' }] };
    expect(sanitizeFixedIncome(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });
  it('uses plain text with no dash punctuation in its labels', () => {
    for (const t of Object.values(TYPE_LABEL)) expect(/[—–]| - /.test(t), t).toBe(false);
  });
});

describe('Excel workbook for one instrument', () => {
  const curve: Curve = { id: 'c1', name: 'Test curve', asOf: '2026-11-10', source: 'Typed in', points: [{ years: 1, yield: 0.15 }, { years: 12, yield: 0.19 }] };
  const bondInst: Instrument = { ...newInstrument('fgn', '2026-12-20'), name: 'Test bond', maturity: '2034-05-15', coupon: 0.14, quoteKind: 'yield', quote: 0.19, dayCount: 'ACT/ACT', nominal: 1_000_000, curveId: 'c1' };

  it('writes live formulas, blue inputs, one cash flow row per coupon, and a curve sheet', async () => {
    const { wb, checks } = buildFixedIncomeWorkbook(bondInst, [curve], '2026-12-20');
    expect(wb.worksheets.map((w) => w.name)).toEqual([SHEET_INSTRUMENT, SHEET_CURVE, SHEET_FLOWS]);
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await fixedIncomeToBytes(wb));
    const ws = back.getWorksheet(SHEET_INSTRUMENT)!;
    const f = (r: number) => (ws.getCell(r, 2).value as { formula?: string }).formula;
    expect(f(BR.clean)).toBe(`$B$${BR.dirty}-$B$${BR.accrued}`);
    expect(f(BR.pcd)).toContain('COUPPCD');
    expect(f(BR.yield)).toBe(`$B$${BR.quote}`);
    expect(ws.getCell(BR.quote, 2).value).toBe(0.19);
    expect(ws.getCell(BR.coupon, 2).value).toBe(0.14);
    const flows = back.getWorksheet(SHEET_FLOWS)!;
    expect(flows.getCell(CF_FIRST + 14, 1).value).toBe(15);
    expect(flows.getCell(CF_FIRST + 15, 1).value).toBeNull();
    expect(checks.length).toBeGreaterThan(60);
  });

  it('for a price quote writes the solved yield as an input with a check cell, not a formula', () => {
    const { wb } = buildFixedIncomeWorkbook({ ...bondInst, quoteKind: 'clean', quote: 90 }, [curve], '2026-12-20');
    const ws = wb.getWorksheet(SHEET_INSTRUMENT)!;
    const y = ws.getCell(BR.yield, 2).value;
    expect(typeof y).toBe('number');
    expect(typeof ws.getCell(BR.check, 2).value).toBe('object');
  });

  it('writes a bill with no cash flow sheet, and ignores an unusable curve', () => {
    const bill: Instrument = { ...newInstrument('tbill', '2026-11-11'), maturity: '2027-05-12', quoteKind: 'discount', quote: 0.18, curveId: 'bad' };
    const { wb } = buildFixedIncomeWorkbook(bill, [{ ...curve, id: 'bad', points: [{ years: 1, yield: 0.1 }, { years: 1, yield: 0.2 }] }], '2026-11-11');
    expect(wb.worksheets.map((w) => w.name)).toEqual([SHEET_INSTRUMENT]);
  });

  it('still builds when the inputs are incomplete', () => {
    const { wb, checks } = buildFixedIncomeWorkbook({ ...bondInst, maturity: '', quote: null }, [curve], '');
    expect(wb.worksheets.map((w) => w.name)).toContain(SHEET_INSTRUMENT);
    expect(checks.filter((c) => c.kind === 'num')).toHaveLength(0);
    const t = buildFixedIncomeWorkbook({ ...newInstrument('tbill', '2026-11-11'), maturity: '', quote: null }, [], '');
    expect(t.wb.worksheets).toHaveLength(1);
  });
});
