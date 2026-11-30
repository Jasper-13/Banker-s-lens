import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { sampleCompany } from '../src/engine/sample';
import { normalizeCompany } from '../src/io/backup';
import { runBill, trueYield, validateBill, type BillInputs } from '../src/appraisal/bills';
import { A_INPUTS, resolveAppraisal, sanitizeAppraisal } from '../src/appraisal/inputs';
import { inflowCushion, irr, mirr, npv, payback, profitabilityIndex, requiredFinalFlow, signChanges, wealthAtEnd } from '../src/appraisal/metrics';
import { flowsFromDcf, runAppraisal } from '../src/appraisal/run';
import type { Effective } from '../src/macro/indicators';
import { runValuation } from '../src/valuation/run';

const base: BillInputs = { amount: 1000, years: 1, tenor: 364, rate: 0.2, basis: 'yield', drift: 0, tax: 0, inflation: 0 };
const macro = (value: number | null, asOf = '2026-11-10'): Effective => ({ key: 'tbill_364', value, mode: value === null ? 'none' : 'manual', asOf, source: 'CBN auction', complete: true, stale: false });

describe('NPV, IRR and friends', () => {
  it('works out NPV by hand', () => {
    // -100 + 60/1.1 + 60/1.21 = 4.1322
    expect(npv(0.1, [-100, 60, 60])).toBeCloseTo(4.13223, 4);
    expect(npv(0, [-100, 60, 60])).toBe(20);
  });
  it('finds a single IRR and the NPV there is zero', () => {
    const r = irr([-100, 110]);
    expect(r.value).toBeCloseTo(0.1, 9);
    const r2 = irr([-100, 60, 60]);
    expect(r2.value).toBeCloseTo(0.130662, 5);
    expect(npv(r2.value!, [-100, 60, 60])).toBeCloseTo(0, 8);
  });
  it('finds a negative IRR', () => {
    const r = irr([-100, 40, 40]);
    expect(npv(r.value!, [-100, 40, 40])).toBeCloseTo(0, 8);
    expect(r.value!).toBeLessThan(0);
  });
  it('refuses to give one IRR when two rates solve it', () => {
    const f = [-100, 230, -132];
    expect(signChanges(f)).toBe(2);
    const r = irr(f);
    expect(r.value).toBeNull();
    expect(r.roots).toHaveLength(2);
    expect(r.roots[0]).toBeCloseTo(0.1, 6);
    expect(r.roots[1]).toBeCloseTo(0.2, 6);
    expect(r.reason).toMatch(/more than one/i);
  });
  it('says why there is no IRR', () => {
    expect(irr([100, 100]).value).toBeNull();
    expect(irr([100, 100]).reason).toMatch(/outflow and one cash inflow/);
    expect(irr([-100, -50]).value).toBeNull();
    expect(irr([-100, 5]).value).toBeCloseTo(-0.95, 6);
  });
  it('computes MIRR from the textbook formula', () => {
    const f = [-1000, 300, 400, 500];
    const fv = 300 * 1.12 ** 2 + 400 * 1.12 + 500;
    expect(mirr(f, 0.1, 0.12)).toBeCloseTo((fv / 1000) ** (1 / 3) - 1, 12);
    expect(mirr([100, 100], 0.1, 0.1)).toBeNull();
    expect(mirr([-100], 0.1, 0.1)).toBeNull();
  });
  it('computes payback with a straight line inside the year', () => {
    expect(payback([-100, 60, 60])).toBeCloseTo(1 + 40 / 60, 12);
    expect(payback([-100, 10, 10])).toBeNull();
    expect(payback([100, 10])).toBeNull();
    // Discounted: -100, 60/1.1=54.545, 60/1.21=49.587 -> back at 1 + (100-54.545)/49.587
    expect(payback([-100, 60, 60], 0.1)).toBeCloseTo(1 + (100 - 60 / 1.1) / (60 / 1.21), 9);
  });
  it('computes the profitability index, cushion, required final flow and wealth view', () => {
    const f = [-100, 60, 60];
    const pi = profitabilityIndex(0.1, f)!;
    expect(pi).toBeCloseTo((60 / 1.1 + 60 / 1.21) / 100, 12);
    expect(inflowCushion(0.1, f)).toBeCloseTo(1 - 1 / pi, 12);
    // With a final flow of 60, the flow that makes NPV zero at 10% is 121 - 60*1.1 = 55
    expect(requiredFinalFlow(0.1, f)).toBeCloseTo(55, 9);
    const w = wealthAtEnd(0.1, f);
    expect(w.out).toBeCloseTo(121, 9);
    expect(w.back).toBeCloseTo(60 * 1.1 + 60, 9);
    expect(w.back - w.out).toBeCloseTo(npv(0.1, f) * 1.21, 9);
  });
  it('returns null for index and cushion without an outflow', () => {
    expect(profitabilityIndex(0.1, [10, 10])).toBeNull();
    expect(inflowCushion(0.1, [10, 10])).toBeNull();
  });
});

describe('Treasury bill growth', () => {
  it('turns a discount rate into price and yield', () => {
    const y = trueYield(0.18, 'discount', 364);
    const price = 100 * (1 - (0.18 * 364) / 365);
    expect(y).toBeCloseTo((100 / price - 1) * (365 / 364), 12);
    expect(y).toBeGreaterThan(0.18);
    expect(trueYield(0.18, 'yield', 364)).toBe(0.18);
  });
  it('one 364 day roll over one year with a part roll of one day', () => {
    const r = runBill(base);
    const exp = 1000 * (1 + 0.2 * (364 / 365)) * (1 + 0.2 * (1 / 365));
    expect(r.years[0].value).toBeCloseTo(exp, 8);
    expect(r.cagr).toBeCloseTo(exp / 1000 - 1, 10);
    expect(r.rolls).toBe(1);
  });
  it('four 91 day rolls compound', () => {
    const r = runBill({ ...base, tenor: 91 });
    const exp = 1000 * (1 + 0.2 * (91 / 365)) ** 4 * (1 + 0.2 / 365);
    expect(r.years[0].value).toBeCloseTo(exp, 8);
    expect(r.rolls).toBe(4);
    expect(r.years[0].value).toBeGreaterThan(runBill(base).years[0].value);
  });
  it('tax reduces each roll and is reported', () => {
    const r = runBill({ ...base, tax: 0.1 });
    const exp = 1000 * (1 + 0.2 * 0.9 * (364 / 365)) * (1 + 0.2 * 0.9 * (1 / 365));
    expect(r.years[0].value).toBeCloseTo(exp, 8);
    expect(r.years[0].taxPaid).toBeCloseTo(r.years[0].interestGross * 0.1, 8);
    expect(runBill({ ...base, tax: 1 }).years[0].value).toBeCloseTo(1000, 8);
  });
  it('real figures divide by inflation', () => {
    const r = runBill({ ...base, years: 3, inflation: 0.1 });
    expect(r.years[2].real).toBeCloseTo(r.years[2].value / 1.331, 8);
    expect(r.realCagr).toBeCloseTo((1 + r.cagr) / 1.1 - 1, 8);
  });
  it('lets the rate drift each year and floors it at zero', () => {
    const r = runBill({ ...base, years: 2, drift: -0.05 });
    const y1 = 1000 * (1 + 0.2 * (364 / 365)) * (1 + 0.2 / 365);
    expect(r.years[0].value).toBeCloseTo(y1, 8);
    expect(r.years[1].value).toBeLessThan(runBill({ ...base, years: 2 }).years[1].value);
    const z = runBill({ ...base, years: 3, rate: 0.05, drift: -0.1 });
    expect(z.years[2].value).toBeGreaterThanOrEqual(z.years[1].value);
  });
  it('reports the first bill', () => {
    const r = runBill({ ...base, basis: 'discount', rate: 0.18 });
    expect(r.first.price).toBeCloseTo(100 * (1 - (0.18 * 364) / 365), 8);
    expect(r.first.effective).toBeGreaterThan(r.first.yield - 1e-12);
    expect(r.first.effectiveAfterTax).toBeCloseTo(r.first.effective, 10);
  });
  it('validates inputs', () => {
    expect(validateBill(base)).toBeNull();
    expect(validateBill({ ...base, amount: 0 })).toMatch(/amount/);
    expect(validateBill({ ...base, years: 0 })).toMatch(/Years/);
    expect(validateBill({ ...base, years: 16 })).toMatch(/Years/);
    expect(validateBill({ ...base, tax: 1.5 })).toMatch(/Tax/);
    expect(validateBill({ ...base, rate: -0.1 })).toMatch(/rate/);
    expect(validateBill({ ...base, tenor: 100 as never })).toMatch(/tenor/);
    expect(validateBill({ ...base, basis: 'discount', rate: 1.2 })).toMatch(/too high/);
    expect(validateBill({ ...base, basis: 'discount', rate: 0.5, drift: 0.2, years: 5 })).toMatch(/too high/);
  });
});

describe('inputs', () => {
  it('drops unusable values and keeps good ones', () => {
    const s = sanitizeAppraisal({
      v: { horizon: 5, b_tenor: 182, b_rate: 0.18, b_tax: 1.5, bogus: 3, b_basis: 1, hurdle: Number.NaN },
      flows: { '0': -100, '1': 'x', '16': 5, '2.5': 1, '3': 60 },
      text: { b_source: ' CBN auction ', b_asof: '2026-11-10', other: 'x' },
    })!;
    expect(s.v).toEqual({ horizon: 5, b_tenor: 182, b_rate: 0.18, b_basis: 1 });
    expect(s.flows).toEqual({ '0': -100, '3': 60 });
    expect(s.text).toEqual({ b_source: 'CBN auction', b_asof: '2026-11-10' });
    expect(sanitizeAppraisal({ v: { b_tenor: 100, horizon: 2.5 } })).toBeUndefined();
    expect(sanitizeAppraisal(null)).toBeUndefined();
    expect(sanitizeAppraisal({ text: { b_asof: '2026-13-40' } })).toBeUndefined();
  });
  it('resolves blanks to null for every input', () => {
    const r = resolveAppraisal(undefined);
    for (const d of A_INPUTS) expect(r[d.key]).toBeNull();
  });
  it('survives a backup round trip inside the company record', () => {
    const c = sampleCompany();
    c.appraisal = { v: { horizon: 4, b_rate: 0.19 }, flows: { '0': -500, '4': 900 }, text: { b_source: 'CBN' } };
    const back = normalizeCompany(JSON.parse(JSON.stringify(c)));
    expect(back.appraisal).toEqual(c.appraisal);
    const none = normalizeCompany(JSON.parse(JSON.stringify(sampleCompany())));
    expect(none.appraisal).toBeUndefined();
  });
});

describe('runAppraisal', () => {
  const data = (v: Record<string, number>, flows: Record<string, number>, text: Record<string, string> = {}) => ({ v, flows, text });

  it('does nothing without a rate or cash flows', () => {
    const r = runAppraisal(undefined, null, '2026-11-20');
    expect(r.bill.result).toBeNull();
    expect(r.benchmark).toBeNull();
    expect(r.hasFlows).toBe(false);
    expect(r.lines).toEqual([]);
  });
  it('uses the Macro rate as a yield when none is typed, and a typed rate beats it', () => {
    const m = runAppraisal(undefined, macro(0.2), '2026-11-20');
    expect(m.bill.mode).toBe('macro');
    expect(m.bill.basis).toBe('yield');
    expect(m.bill.rate).toBe(0.2);
    expect(m.bill.perHundred).toBe(true);
    const t = runAppraisal(data({ b_rate: 0.15 }, {}, { b_source: 'Auction', b_asof: '2026-11-18' }), macro(0.2), '2026-11-20');
    expect(t.bill.mode).toBe('typed');
    expect(t.bill.rate).toBe(0.15);
    expect(t.bill.basis).toBe('discount');
    expect(t.issues.join(' ')).not.toMatch(/no source/);
  });
  it('flags a missing source or date and a stale rate', () => {
    const r = runAppraisal(data({ b_rate: 0.15 }, {}), null, '2026-11-20');
    expect(r.issues.join(' ')).toMatch(/no source or no as-of date/);
    const old = runAppraisal(data({ b_rate: 0.15 }, {}, { b_source: 's', b_asof: '2026-09-01' }), null, '2026-11-20');
    expect(old.issues.join(' ')).toMatch(/days old/);
  });
  it('appraises a simple investment against bills', () => {
    const r = runAppraisal(data({ horizon: 2, b_rate: 0.1, b_basis: 1, b_tenor: 364 }, { '0': -100, '1': 60, '2': 60 }, { b_source: 's', b_asof: '2026-11-18' }), null, '2026-11-20');
    const bench = r.benchmark!;
    expect(bench).toBeGreaterThan(0.1);
    expect(r.hurdleFrom).toBe('bills');
    expect(r.hurdle).toBeCloseTo(bench, 12);
    expect(r.irr!.value).toBeCloseTo(0.130662, 5);
    expect(r.spread).toBeCloseTo(0.130662 - bench, 5);
    expect(r.npvBills).toBeCloseTo(npv(bench, [-100, 60, 60]), 9);
    expect(r.npvHurdle).toBeCloseTo(r.npvBills!, 9);
    expect(r.payback).toBeCloseTo(1 + 40 / 60, 9);
    expect(r.lines.join(' ')).toMatch(/more today than the same money in bills|less today/);
    expect(r.issues.join(' ')).toMatch(/before tax/);
  });
  it('says less when the business loses to bills, and never gives advice', () => {
    const r = runAppraisal(data({ horizon: 2, b_rate: 0.3, b_basis: 1 }, { '0': -100, '1': 60, '2': 60 }), null, '2026-11-20');
    expect(r.npvBills!).toBeLessThan(0);
    expect(r.cushion!).toBeLessThan(0);
    const t = r.lines.join(' ');
    expect(t).toMatch(/less today/);
    expect(t).not.toMatch(/\b(should|recommend|invest in|buy)\b/i);
  });
  it('a typed required return and a premium change the hurdle', () => {
    const typed = runAppraisal(data({ horizon: 2, b_rate: 0.1, b_basis: 1, hurdle: 0.25 }, { '0': -100, '1': 60, '2': 60 }), null, '2026-11-20');
    expect(typed.hurdleFrom).toBe('typed');
    expect(typed.hurdle).toBe(0.25);
    const prem = runAppraisal(data({ horizon: 2, b_rate: 0.1, b_basis: 1, premium: 0.05 }, { '0': -100, '1': 60, '2': 60 }), null, '2026-11-20');
    expect(prem.hurdle).toBeCloseTo(prem.benchmark! + 0.05, 12);
    expect(prem.profile.length).toBe(5);
    expect(prem.profile[2].rate).toBeCloseTo(prem.hurdle!, 12);
  });
  it('MIRR uses the typed rates, else the hurdle and the bill return', () => {
    const r = runAppraisal(data({ horizon: 3, b_rate: 0.1, b_basis: 1, fin: 0.1, reinv: 0.12 }, { '0': -1000, '1': 300, '2': 400, '3': 500 }), null, '2026-11-20');
    const fv = 300 * 1.12 ** 2 + 400 * 1.12 + 500;
    expect(r.mirr).toBeCloseTo((fv / 1000) ** (1 / 3) - 1, 12);
  });
  it('warns about odd cash flows and ignores years past the horizon', () => {
    const r = runAppraisal(data({ horizon: 2, b_rate: 0.1, b_basis: 1 }, { '0': 100, '1': 50, '5': 70 }), null, '2026-11-20');
    expect(r.issues.join(' ')).toMatch(/after year 2 are ignored/);
    expect(r.issues.join(' ')).toMatch(/no cash outflow/);
    const multi = runAppraisal(data({ horizon: 2, b_rate: 0.1, b_basis: 1 }, { '0': -100, '1': 230, '2': -132 }), null, '2026-11-20');
    expect(multi.irr!.value).toBeNull();
    expect(multi.issues.join(' ')).toMatch(/more than one rate/i);
    expect(multi.signChanges).toBe(2);
  });
  it('reports a bill error instead of crashing', () => {
    const r = runAppraisal(data({ horizon: 2, b_rate: 1.5, b_basis: 0 }, { '0': -100, '1': 200 }), null, '2026-11-20');
    expect(r.bill.error).toMatch(/too high/);
    expect(r.benchmark).toBeNull();
    expect(r.irr!.value).toBeCloseTo(1, 6);
  });
  it('fills the flows from the DCF and names what is missing', () => {
    const c = sampleCompany();
    const v = runValuation(c, analyze(c)).values;
    const { flows, missing } = flowsFromDcf(v);
    expect(missing).toEqual([]);
    expect(flows['0']).toBeCloseTo(-v.ev_mkt!, 6);
    expect(flows['1']).toBeCloseTo(v.fcff_1!, 6);
    expect(flows['5']).toBeCloseTo(v.fcff_5! + v.tv!, 6);
    const bare = flowsFromDcf({});
    expect(bare.missing.length).toBe(7);
    expect(Object.keys(bare.flows)).toEqual([]);
  });
});
