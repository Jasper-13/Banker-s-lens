import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { sampleCompany } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import { normalizeCompany } from '../src/io/backup';
import { A_INPUTS, EXIT_DCF, EXIT_MULTIPLE, EXIT_TYPED, H_SRC_KE, H_SRC_WACC, resolveAppraisal, sanitizeAppraisal } from '../src/appraisal/inputs';
import { lenderView } from '../src/appraisal/lender';
import { irr, npv } from '../src/appraisal/metrics';
import { runAppraisal } from '../src/appraisal/run';
import { dcfEquityAt, equityBuild, valuationContext, type ValuationContext } from '../src/appraisal/views';
import type { Effective } from '../src/macro/indicators';
import { runValuation } from '../src/valuation/run';
import { buildCreditMemo } from '../src/memo/build';
import type { Block } from '../src/memo/types';
import { runCredit } from '../src/credit/run';
import { macroValues, type MacroState } from '../src/macro/indicators';

const TODAY = '2026-11-20';
const near = (a: number | null | undefined, b: number, d = 6) => expect(Math.abs((a as number) - b)).toBeLessThan(Math.pow(10, -d));
const V = { g1: 0.2, g2: 0.15, g3: 0.12, g4: 0.1, g5: 0.08, m1: 0.1, m2: 0.11, m3: 0.12, m4: 0.12, m5: 0.12, tax: 0.3, da_pct: 0.035, capex_pct: 0.06, nwc_pct: 0.15, tg: 0.06, wacc_in: 0.2, price: 3, shares: 1000, rf: 0.18, beta: 1.1, erp: 0.06 };
const co = (): Company => ({ ...sampleCompany(), valuation: { v: V, text: {} } });
const ctxOf = (c: Company = co()) => valuationContext(c, analyze(c));
const noMacro: Effective | null = null;
const A = (v: Record<string, number>, flows: Record<string, number> = {}, text: Record<string, string> = {}) => ({ v, flows, text });

describe('valuation context', () => {
  it('takes the figures straight from the Valuation tab', () => {
    const c = co();
    const a = analyze(c);
    const r = runValuation(c, a);
    const x = valuationContext(c, a);
    expect(x.wacc).toBe(0.2);
    near(x.ke, 0.18 + 1.1 * 0.06, 12);
    expect(x.mktCap).toBe(3000);
    expect(x.tv).toBe(r.values.tv);
    for (let t = 1; t <= 5; t++) {
      expect(x.fcff[t]).toBe(r.values[`fcff_${t}`]);
      expect(x.ebitda[t]).toBe(r.values[`ebitda_${t}`]);
    }
    expect(x.netDebt).toBe(a.metrics.net_debt[r.yearIndex]);
    expect(x.claims).toBe(0);
    expect(x.xassets).toBe(0);
  });
  it('has nothing when the valuation is empty', () => {
    const c = { ...sampleCompany(), valuation: undefined };
    const x = valuationContext(c, analyze(c));
    expect(x.wacc).toBeNull();
    expect(x.ke).toBeNull();
    expect(x.mktCap).toBeNull();
    expect(x.tv).toBeNull();
  });
  it('DCF equity value at year 0 is exactly the equity value on the Valuation tab', () => {
    const c = co();
    const r = runValuation(c, analyze(c));
    near(dcfEquityAt(0, ctxOf(c)), r.values.eq_value as number, 6);
  });
  it('DCF equity value at year 5 is the terminal value less the bridge', () => {
    const x = ctxOf();
    near(dcfEquityAt(5, x), (x.tv as number) - (x.netDebt as number) - (x.claims as number) + (x.xassets as number), 8);
  });
  it('rolls forward correctly: enterprise value grows at the discount rate less the year free cash flow', () => {
    const x = ctxOf();
    const bridge = (x.netDebt as number) + (x.claims as number) - (x.xassets as number);
    for (let n = 1; n <= 5; n++) {
      const evPrev = (dcfEquityAt(n - 1, x) as number) + bridge;
      const evNow = (dcfEquityAt(n, x) as number) + bridge;
      near(evNow, evPrev * 1.2 - (x.fcff[n] as number), 6);
    }
  });
  it('refuses a year outside the forecast or a missing discount rate', () => {
    const x = ctxOf();
    expect(dcfEquityAt(6, x)).toBeNull();
    expect(dcfEquityAt(-1, x)).toBeNull();
    expect(dcfEquityAt(1.5, x)).toBeNull();
    expect(dcfEquityAt(2, { ...x, wacc: null })).toBeNull();
    expect(dcfEquityAt(2, { ...x, tv: null })).toBeNull();
    expect(dcfEquityAt(2, { ...x, fcff: [null, 1, 1, null, 1, 1] })).toBeNull();
  });
});

describe('equity view', () => {
  const x = ctxOf();
  const inp = (v: Record<string, number>) => resolveAppraisal(A(v));

  it('builds price, dividends and a typed sale value', () => {
    const b = equityBuild(inp({ e_price: 100, e_div: 10, e_exit_year: 2, e_exit_basis: EXIT_TYPED, e_exit_value: 120 }), x);
    expect(b.flows).toEqual({ '0': -100, '1': 10, '2': 130 });
    expect(b.horizon).toBe(2);
    expect(b.exitValue).toBe(120);
    expect(b.missing).toEqual([]);
  });
  it('the IRR of those flows solves the equation by hand', () => {
    // 130 x^2 + 10 x - 100 = 0 with x = 1 / (1 + r)
    const xr = (-10 + Math.sqrt(100 + 4 * 130 * 100)) / (2 * 130);
    const b = equityBuild(inp({ e_price: 100, e_div: 10, e_exit_year: 2, e_exit_basis: EXIT_TYPED, e_exit_value: 120 }), x);
    const res = runAppraisal(A({ horizon: 2 }, b.flows), noMacro, TODAY);
    near(res.irr?.value, 1 / xr - 1, 9);
    near(npv(res.irr!.value as number, res.flows), 0, 9);
  });
  it('grows the dividend each year', () => {
    const b = equityBuild(inp({ e_price: 100, e_div: 10, e_div_g: 0.1, e_exit_year: 3 }), x);
    near(b.flows['1'], 10, 12);
    near(b.flows['2'], 11, 12);
    near(b.flows['3'], 12.1, 12);
    expect(b.exitValue).toBeNull();
    expect(b.notes.join(' ')).toMatch(/not sold/);
  });
  it('a falling dividend works and a dividend of nothing after year 1 is allowed', () => {
    const b = equityBuild(inp({ e_price: 100, e_div: 10, e_div_g: -1, e_exit_year: 3 }), x);
    expect(b.flows['1']).toBe(10);
    expect(b.flows['2']).toBe(0);
    expect(b.flows['3']).toBe(0);
  });
  it('uses the market value of equity when no price is typed, and says so', () => {
    const b = equityBuild(inp({ e_div: 5, e_exit_year: 1 }), x);
    expect(b.flows['0']).toBe(-3000);
    expect(b.notes.join(' ')).toMatch(/market value of equity/);
  });
  it('reports a missing price and still builds the rest', () => {
    const empty = ctxOf({ ...sampleCompany(), valuation: undefined });
    const b = equityBuild(inp({ e_div: 5, e_exit_year: 2, e_exit_basis: EXIT_TYPED, e_exit_value: 50 }), empty);
    expect(b.flows['0']).toBeUndefined();
    expect(b.flows['2']).toBe(55);
    expect(b.missing.join(' ')).toMatch(/price paid/);
  });
  it('takes the sale value from a multiple of forecast EBITDA less the bridge', () => {
    const b = equityBuild(inp({ e_price: 100, e_exit_year: 3, e_exit_basis: EXIT_MULTIPLE, e_exit_mult: 8 }), x);
    const expected = 8 * (x.ebitda[3] as number) - (x.netDebt as number) - (x.claims as number) + (x.xassets as number);
    near(b.exitValue, expected, 6);
    near(b.flows['3'], expected, 6);
    expect(b.notes.join(' ')).toMatch(/latest figures/);
  });
  it('warns when a typed price may not be for the same shares as an all-shares sale value', () => {
    const typedStake = equityBuild(inp({ e_price: 100, e_exit_year: 3, e_exit_basis: EXIT_MULTIPLE, e_exit_mult: 8 }), x);
    expect(typedStake.notes.join(' ')).toMatch(/for the same shares/);
    const atMarket = equityBuild(inp({ e_price: 3000, e_exit_year: 3, e_exit_basis: EXIT_MULTIPLE, e_exit_mult: 8 }), x);
    expect(atMarket.notes.join(' ')).not.toMatch(/for the same shares/);
    const blank = equityBuild(inp({ e_exit_year: 3, e_exit_basis: EXIT_DCF }), x);
    expect(blank.notes.join(' ')).not.toMatch(/for the same shares/);
    const typedExit = equityBuild(inp({ e_price: 100, e_exit_year: 3, e_exit_basis: EXIT_TYPED, e_exit_value: 150 }), x);
    expect(typedExit.notes.join(' ')).not.toMatch(/for the same shares/);
  });
  it('takes the sale value from the DCF at the sale year', () => {
    const b = equityBuild(inp({ e_price: 100, e_exit_year: 4, e_exit_basis: EXIT_DCF }), x);
    near(b.exitValue, dcfEquityAt(4, x) as number, 8);
  });
  it('asks for what is missing instead of guessing', () => {
    expect(equityBuild(inp({ e_price: 100, e_exit_basis: EXIT_TYPED }), x).missing.join(' ')).toMatch(/typed sale value/);
    expect(equityBuild(inp({ e_price: 100, e_exit_basis: EXIT_MULTIPLE }), x).missing.join(' ')).toMatch(/exit multiple/);
    expect(equityBuild(inp({ e_price: 100, e_exit_year: 7, e_exit_basis: EXIT_MULTIPLE, e_exit_mult: 8 }), x).missing.join(' ')).toMatch(/5 or earlier/);
    expect(equityBuild(inp({ e_price: 100, e_exit_year: 7, e_exit_basis: EXIT_DCF }), x).missing.join(' ')).toMatch(/5 or earlier/);
    expect(equityBuild(inp({ e_price: 100, e_exit_year: 2, e_exit_basis: EXIT_MULTIPLE, e_exit_mult: 8 }), { ...x, ebitda: [null, 1, -5, 1, 1, 1] }).missing.join(' ')).toMatch(/positive forecast EBITDA/);
    expect(equityBuild(inp({ e_price: 100, e_exit_year: 2, e_exit_basis: EXIT_DCF }), { ...x, wacc: null }).missing.join(' ')).toMatch(/DCF value/);
  });
  it('the sale year defaults to the years in the table', () => {
    expect(equityBuild(inp({ e_price: 100, horizon: 4, e_div: 1 }), x).horizon).toBe(4);
    expect(equityBuild(inp({ e_price: 100, e_div: 1 }), x).horizon).toBe(5);
    expect(equityBuild(inp({ e_price: 100, horizon: 4, e_exit_year: 2, e_div: 1 }), x).horizon).toBe(2);
  });
  it('a loss-making sale gives a negative IRR with one root', () => {
    const b = equityBuild(inp({ e_price: 100, e_exit_year: 2, e_exit_basis: EXIT_TYPED, e_exit_value: 81 }), x);
    const r = irr([-100, 0, 81]);
    near(r.value, -0.1, 9);
    expect(b.flows).toEqual({ '0': -100, '2': 81 });
  });
});

describe('required return from the Valuation tab', () => {
  const flows = { '0': -100, '1': 60, '2': 60 };
  it('uses the discount rate when chosen', () => {
    const r = runAppraisal(A({ h_src: H_SRC_WACC, horizon: 2 }, flows), noMacro, TODAY, { wacc: 0.2, ke: 0.25 });
    expect(r.hurdle).toBe(0.2);
    expect(r.hurdleFrom).toBe('wacc');
    near(r.npvHurdle, npv(0.2, [-100, 60, 60]), 12);
    expect(r.lines.join(' ')).toMatch(/discount rate on the Valuation tab/);
  });
  it('uses the cost of equity when chosen', () => {
    const r = runAppraisal(A({ h_src: H_SRC_KE, horizon: 2 }, flows), noMacro, TODAY, { wacc: 0.2, ke: 0.25 });
    expect(r.hurdle).toBe(0.25);
    expect(r.hurdleFrom).toBe('ke');
    expect(r.lines.join(' ')).toMatch(/cost of equity on the Valuation tab/);
  });
  it('says so when the Valuation tab rate is not there, and gives no required return', () => {
    const r = runAppraisal(A({ h_src: H_SRC_WACC, horizon: 2 }, flows), noMacro, TODAY, { wacc: null, ke: null });
    expect(r.hurdle).toBeNull();
    expect(r.hurdleFrom).toBe('none');
    expect(r.npvHurdle).toBeNull();
    expect(r.issues.join(' ')).toMatch(/discount rate on the Valuation tab is not available/);
    expect(r.issues.join(' ')).not.toMatch(/Enter a Treasury bill rate or a required return/);
    const r2 = runAppraisal(A({ h_src: H_SRC_KE, horizon: 2 }, flows), noMacro, TODAY);
    expect(r2.issues.join(' ')).toMatch(/cost of equity on the Valuation tab is not available/);
  });
  it('overrides a typed required return and tells the reader', () => {
    const r = runAppraisal(A({ h_src: H_SRC_WACC, hurdle: 0.3, horizon: 2 }, flows), noMacro, TODAY, { wacc: 0.2, ke: null });
    expect(r.hurdle).toBe(0.2);
    expect(r.issues.join(' ')).toMatch(/typed in, but it is not used/);
  });
  it('changes nothing when not chosen', () => {
    const typed = runAppraisal(A({ hurdle: 0.3, horizon: 2 }, flows), noMacro, TODAY, { wacc: 0.2, ke: 0.25 });
    expect(typed.hurdle).toBe(0.3);
    expect(typed.hurdleFrom).toBe('typed');
    const zero = runAppraisal(A({ h_src: 0, hurdle: 0.3, horizon: 2 }, flows), noMacro, TODAY, { wacc: 0.2, ke: 0.25 });
    expect(zero.hurdle).toBe(0.3);
  });
  it('works out the IRR less the required return', () => {
    const r = runAppraisal(A({ hurdle: 0.1, horizon: 2 }, flows), noMacro, TODAY);
    near(r.spreadHurdle, (irr([-100, 60, 60]).value as number) - 0.1, 12);
    expect(runAppraisal(A({ horizon: 2 }, flows), noMacro, TODAY).spreadHurdle).toBeNull();
  });
  it('still works out IRR and payback with no required return at all', () => {
    const r = runAppraisal(A({ horizon: 2 }, flows), noMacro, TODAY);
    expect(r.hurdle).toBeNull();
    expect(r.irr?.value).not.toBeNull();
    near(r.irr?.value, irr([-100, 60, 60]).value as number, 12);
    expect(r.payback).not.toBeNull();
  });
});

describe('rate issues', () => {
  it('lists only the issues about the bill rate itself', () => {
    const r = runAppraisal(A({ b_rate: 0.2, b_basis: 1, horizon: 2 }, { '0': -100, '3': 50 }), noMacro, TODAY);
    expect(r.rateIssues).toEqual(['The typed Treasury bill rate has no source or no as-of date.']);
    expect(r.issues).toContain(r.rateIssues[0]);
    expect(r.issues.length).toBeGreaterThan(1);
  });
  it('flags an old rate', () => {
    const r = runAppraisal(A({ b_rate: 0.2, b_basis: 1 }, {}, { b_source: 'CBN', b_asof: '2026-09-01' }), noMacro, TODAY);
    expect(r.rateIssues.join(' ')).toMatch(/80 days old/);
  });
  it('is empty when the rate is fine', () => {
    const r = runAppraisal(A({ b_rate: 0.2, b_basis: 1 }, {}, { b_source: 'CBN', b_asof: '2026-11-10' }), noMacro, TODAY);
    expect(r.rateIssues).toEqual([]);
  });
});

describe('lender view', () => {
  const typed = (extra: Record<string, number> = {}) => runAppraisal(A({ b_rate: 0.2, b_basis: 1, ...extra }, {}, { b_source: 'CBN auction', b_asof: '2026-11-10' }), noMacro, TODAY);
  const effective0 = Math.pow(1 + (0.2 * 364) / 365, 365 / 364) - 1;

  it('compares the proposed rate, expected loss and minimum rate with the bill yield', () => {
    const v = lenderView({ proposedRate: 0.28, minRate: 0.26, expectedLoss: 0.02, costOfFunds: 0.21 }, typed());
    expect(v.available).toBe(true);
    near(v.billYield, effective0, 12);
    near(v.overBills, 0.28 - effective0, 12);
    near(v.afterLoss, 0.28 - 0.02 - effective0, 12);
    near(v.minOverBills, 0.26 - effective0, 12);
    expect(v.lines).toHaveLength(3);
    // 28.00% less 20.0051% is 7.9949 points
    expect(v.lines[0]).toBe('The proposed rate of 28.00% is 7.99 points above the Treasury bill yield of 20.01%.');
    expect(v.lines[1]).toMatch(/expected loss rate of 2\.00% a year/);
    expect(v.lines[2]).toMatch(/minimum rate to meet the return target is 26\.00%/);
  });
  it('says below when the loan pays less than bills', () => {
    const v = lenderView({ proposedRate: 0.15, minRate: 0.3, expectedLoss: 0.01, costOfFunds: 0.2 }, typed());
    expect(v.overBills as number).toBeLessThan(0);
    expect(v.lines[0]).toMatch(/points below the Treasury bill yield/);
    expect(v.lines[2]).toMatch(/points above the Treasury bill yield/);
  });
  it('says level with when the gap rounds to nothing', () => {
    const v = lenderView({ proposedRate: effective0 + 0.00001, minRate: null, expectedLoss: null, costOfFunds: null }, typed());
    expect(v.lines[0]).toMatch(/is level with the Treasury bill yield/);
    expect(v.lines).toHaveLength(1);
  });
  it('is not available without a bill rate', () => {
    const v = lenderView({ proposedRate: 0.28, minRate: 0.26, expectedLoss: 0.02, costOfFunds: 0.2 }, runAppraisal(undefined, noMacro, TODAY));
    expect(v.available).toBe(false);
    expect(v.billYield).toBeNull();
    expect(v.overBills).toBeNull();
    expect(v.lines).toEqual([]);
  });
  it('does not compare when no proposed rate is entered', () => {
    const v = lenderView({ proposedRate: 0, minRate: null, expectedLoss: null, costOfFunds: null }, typed());
    expect(v.proposedRate).toBeNull();
    expect(v.overBills).toBeNull();
    expect(v.lines[0]).toMatch(/No proposed rate has been entered/);
  });
  it('carries the bill rate issues and a bill error', () => {
    const noSource = runAppraisal(A({ b_rate: 0.2, b_basis: 1 }), noMacro, TODAY);
    expect(lenderView({ proposedRate: 0.28, minRate: null, expectedLoss: null, costOfFunds: null }, noSource).issues.join(' ')).toMatch(/no source or no as-of date/);
    const bad = runAppraisal(A({ b_rate: 1.9, b_basis: 0, b_tenor: 364, horizon: 1 }), noMacro, TODAY);
    const lv = lenderView({ proposedRate: 0.28, minRate: null, expectedLoss: null, costOfFunds: null }, bad);
    expect(lv.available).toBe(false);
    expect(lv.issues.join(' ')).toMatch(/price/i);
  });
  it('never gives advice', () => {
    const v = lenderView({ proposedRate: 0.28, minRate: 0.26, expectedLoss: 0.02, costOfFunds: 0.2 }, typed());
    expect(v.lines.join(' ')).not.toMatch(/\b(should|recommend|invest in|buy|approve|decline)\b/i);
  });
});

describe('new inputs are sanitised', () => {
  it('keeps good values and drops bad ones', () => {
    const s = sanitizeAppraisal(A({ h_src: 2, e_div_g: -1, e_exit_year: 15, e_exit_basis: 1, e_price: 10, e_exit_mult: 8 }));
    expect(s?.v).toEqual({ h_src: 2, e_div_g: -1, e_exit_year: 15, e_exit_basis: 1, e_price: 10, e_exit_mult: 8 });
    const bad = sanitizeAppraisal(A({ h_src: 3, e_div_g: -1.5, e_exit_year: 16, e_exit_basis: 1.5, e_price: -1, e_exit_mult: 5000 } as Record<string, number>));
    expect(bad).toBeUndefined();
    expect(sanitizeAppraisal(A({ e_exit_year: 0 }))).toBeUndefined();
    expect(sanitizeAppraisal(A({ e_exit_year: 2.5 }))).toBeUndefined();
  });
  it('every input has a unique key, a label and a hint', () => {
    const keys = A_INPUTS.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const d of A_INPUTS) {
      expect(d.label.length).toBeGreaterThan(3);
      expect(d.hint && d.hint.length > 10).toBe(true);
    }
  });
  it('survives a backup round trip', () => {
    const c = { ...sampleCompany(), appraisal: A({ h_src: 2, e_price: 500, e_div: 20, e_exit_year: 3, e_exit_basis: 0, e_exit_value: 700 }, { '0': -500, '3': 720 }) };
    const back = normalizeCompany(JSON.parse(JSON.stringify(c)));
    expect(back?.appraisal).toEqual(c.appraisal);
  });
  it('no new text uses a dash as punctuation', () => {
    const texts = A_INPUTS.flatMap((d) => [d.label, d.hint ?? '']);
    for (const t of texts) expect(t).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('lender view in the credit memo', () => {
  const memo = (c: Company, macroState: MacroState = {}) => buildCreditMemo({ company: c, analysis: analyze(c), today: TODAY, macro: macroState });
  const withRate = (c: Company): Company => ({ ...c, appraisal: A({ b_rate: 0.2, b_basis: 1 }, {}, { b_source: 'CBN auction', b_asof: '2026-11-10' }) });
  const facility = (c: Company): Company => ({ ...c, credit: { ...(c.credit ?? { v: {}, text: {} }), v: { ...(c.credit?.v ?? {}), f_amount: 500, f_rate: 0.28, f_tenor: 3 } } as Company['credit'] });
  const section = (d: ReturnType<typeof memo>) => {
    const i = d.blocks.findIndex((b) => b.kind === 'heading' && b.text.startsWith('7. Pricing'));
    const j = d.blocks.findIndex((b, k) => k > i && b.kind === 'heading' && b.level === 1);
    return d.blocks.slice(i, j);
  };

  it('adds the Treasury bill comparison inside section 7 when a facility and a rate exist', () => {
    const d = memo(withRate(facility(sampleCompany())));
    const s = section(d);
    const h = s.find((b) => b.kind === 'heading' && b.level === 2);
    expect(h && h.kind === 'heading' && h.text).toBe('Against Treasury bills');
    const t = s.filter((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table')[1];
    expect(t.rows[0][0]).toBe('Treasury bill yield, effective annual, before tax');
    expect(t.rows[0][1]).toBe('20.01%');
    expect(t.rows[1]).toEqual(['Proposed all-in rate', '28.00%']);
    expect(t.rows[2]).toEqual(['Proposed rate less the bill yield', '+7.99 points']);
    expect(t.note).toMatch(/Typed in\. Source: CBN auction, as of 2026-11-10\. Both rates are before tax/);
  });
  it('shows the credit pricing figures unchanged beside the bill yield', () => {
    const c = withRate(facility(sampleCompany()));
    const d = memo(c);
    const t = section(d).filter((b): b is Extract<Block, { kind: 'table' }> => b.kind === 'table');
    const first = t[0];
    expect(first.rows.map((r) => r[0])).toHaveLength(3);
    const credit = runCredit(c, analyze(c), undefined, macroValues({}));
    const minRow = t[1].rows.find((r) => r[0] === 'Minimum rate to meet the return target') as string[];
    near(parseFloat(minRow[1]) / 100, credit.values.min_rate as number, 4);
    const lossRow = t[1].rows.find((r) => r[0] === 'Expected loss rate a year') as string[];
    near(parseFloat(lossRow[1]) / 100, credit.values.el_rate as number, 4);
  });
  it('says plainly when there is no Treasury bill yield', () => {
    const d = memo(facility(sampleCompany()));
    const s = section(d);
    expect(s.filter((b) => b.kind === 'table')).toHaveLength(1);
    expect(JSON.stringify(s)).toMatch(/No Treasury bill yield is available/);
  });
  it('is left out when no facility has been entered', () => {
    const c = { ...withRate(sampleCompany()), credit: undefined };
    const d = memo(c);
    expect(JSON.stringify(section(d))).not.toMatch(/Against Treasury bills/);
  });
  it('uses the Macro tab yield when none is typed, and warns about a missing source', () => {
    const c = facility(sampleCompany());
    const d = memo(c, { tbill_364: { manual: { value: 0.2, asOf: '', source: '' } } });
    const s = JSON.stringify(section(d));
    expect(s).toMatch(/The 364-day yield on the Macro tab/);
    expect(s).toMatch(/Read before relying on this comparison/);
    expect(s).toMatch(/no source or no as-of date/);
  });
  it('keeps the same level 1 sections as before', () => {
    const heads = memo(withRate(facility(sampleCompany()))).blocks.filter((b) => b.kind === 'heading' && b.level === 1).map((b) => (b as { text: string }).text.split('.')[0]);
    expect(heads).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']);
  });
  it('uses no dash as punctuation', () => {
    const s = JSON.stringify(section(memo(withRate(facility(sampleCompany())))));
    expect(s).not.toMatch(/[\u2013\u2014]/);
  });
});
