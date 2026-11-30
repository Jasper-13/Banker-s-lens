import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { emptyCompany } from '../src/engine/company';
import { FIELD_BY_KEY } from '../src/engine/fields';
import { sampleCompany } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import { collect } from '../src/credit/calc';
import { LEAF_BY_ID, SHOCK_KEYS, TABLE_BY_KEY, resolveParams, sanitizeOverrides, type ParamOverrides } from '../src/credit/params';
import { runCredit } from '../src/credit/run';
import { macroValues } from '../src/macro/indicators';
import { STRESS, STRESSED_FIELDS, STRESS_BY_KEY } from '../src/scenario/defs';
import { stressText } from '../src/scenario/describe';
import { EXPOSURE_BY_KEY, EXPOSURE_DEFS, resolveExposure, sanitizeExposure } from '../src/scenario/exposure';
import { SCENARIOS, runScenario, runScenarios, runStressCalcs } from '../src/scenario/run';

const base = sampleCompany();
const withExposure = (v: Record<string, number>, c: Company = base): Company => ({ ...c, exposure: { v } });
const down = SCENARIOS[1];
const baseDef = SCENARIOS[0];
const COL: Record<string, string> = { fx: 'fx', rate: 'rate', vol: 'vol', price: 'price', infl: 'infl', pdf: 'pdf', cofd: 'cofd' };

/** Overrides that set one scenario column. Row numbers follow SHOCK_KEYS. */
const shock = (col: 'base' | 'down' | 'up', v: Partial<Record<string, number>>): ParamOverrides => {
  const o: ParamOverrides = {};
  for (const k of SHOCK_KEYS) o[`scn.${SHOCK_KEYS.indexOf(k) + 1}.${col}`] = v[COL[k]] ?? 0;
  return o;
};
const near = (a: number | null | undefined, b: number, tol = 1e-6) => {
  expect(a, 'value present').not.toBeNull();
  expect(a).toBeDefined();
  expect(Math.abs((a as number) - b)).toBeLessThan(tol);
};
const stress = (c: Company, ov: ParamOverrides, def = down) => runScenario(c, analyze(c), ov, {}, def);
const li = (r: { yearIndex: number }) => r.yearIndex;

describe('stress definitions are consistent', () => {
  it('has unique keys and the shock table lines up with the shock keys', () => {
    expect(new Set(STRESS.map((d) => d.key)).size).toBe(STRESS.length);
    expect(TABLE_BY_KEY.scn.rows.length).toBe(SHOCK_KEYS.length);
    expect(TABLE_BY_KEY.scn.cols.map((c) => c.key)).toEqual(['base', 'down', 'up']);
    expect(SCENARIOS.map((s) => s.id)).toEqual(['base', 'down', 'up']);
  });

  it('every reference resolves and calcs only use earlier calcs', () => {
    const seen = new Set<string>();
    for (const d of STRESS) {
      const { refs, tables } = collect(d.expr);
      expect(tables.size, d.key).toBe(0);
      for (const name of refs) {
        const [ns, ...rest] = name.split('.');
        const key = rest.join('.');
        if (ns === 's') expect((SHOCK_KEYS as readonly string[]).includes(key), `${d.key} uses shock ${key}`).toBe(true);
        else if (ns === 'e') expect(EXPOSURE_BY_KEY[key], `${d.key} uses exposure ${key}`).toBeDefined();
        else if (ns === 'f') expect(FIELD_BY_KEY[key], `${d.key} uses field ${key}`).toBeDefined();
        else if (ns === 'p') expect(LEAF_BY_ID[key], `${d.key} uses parameter ${key}`).toBeDefined();
        else if (ns === 'c') expect(seen.has(key), `${d.key} uses ${key} before it is defined`).toBe(true);
        else throw new Error(`bad namespace in ${d.key}: ${name}`);
      }
      seen.add(d.key);
    }
  });

  it('replaces each input line at most once and only real lines', () => {
    const fields = STRESSED_FIELDS.map((f) => f.field);
    expect(new Set(fields).size).toBe(fields.length);
    for (const f of fields) expect(FIELD_BY_KEY[f], f).toBeDefined();
    expect(fields).not.toContain('ni_reported');
  });

  it('every stress calc has a readable formula and no text uses a dash as punctuation', () => {
    for (const d of STRESS) {
      expect(stressText(d).length, d.key).toBeGreaterThan(0);
      for (const t of [d.label, d.desc]) {
        expect(t.includes('—'), t).toBe(false);
        expect(t.includes('–'), t).toBe(false);
        expect(t.includes(' - '), t).toBe(false);
      }
    }
    for (const e of EXPOSURE_DEFS) for (const t of [e.label, e.hint]) expect(t.includes('—') || t.includes('–') || t.includes(' - '), t).toBe(false);
  });

  it('the scenario shock rows name their source and date like every other parameter', () => {
    const t = TABLE_BY_KEY.scn;
    expect(t.basis).toBe('assumption');
    expect(t.source.length).toBeGreaterThan(20);
    expect(t.asOf.length).toBeGreaterThan(3);
    for (const c of t.cols) expect([c.min, c.max]).toEqual([-0.9, 5]);
  });
});

describe('exposure inputs', () => {
  it('default to zero, clamp to 0..1 and drop unknown keys', () => {
    expect(resolveExposure({})).toEqual({ fx_cost: 0, fx_rev: 0, fx_debt: 0, float: 0 });
    expect(sanitizeExposure({ v: { fx_cost: 1.5, fx_rev: -2, bogus: 1, float: 'x' } })).toEqual({ v: { fx_cost: 1, fx_rev: 0 } });
    expect(sanitizeExposure({ v: {} })).toBeUndefined();
    expect(sanitizeExposure(null)).toBeUndefined();
  });
});

describe('scenario engine (hand checked on the fictional sample, latest year 2025)', () => {
  // 2025: revenue 98500, cogs 74900, opex 14800, other op income 600, finance costs 7100, finance income 350,
  // other non-op 300, tax 885, debt 19500 + 13430 = 32930, cash 2400, receivables 14600, inventory 20500, payables 19000.

  it('a scenario with every shock at zero changes nothing: same ratios, same credit result', () => {
    const a = analyze(base);
    const r = runScenario(base, a, {}, {}, baseDef);
    const i = li(r);
    for (const k of Object.keys(a.metrics)) {
      const x = a.metrics[k][i];
      const y = r.analysis.metrics[k][i];
      if (x === null || y === null) expect(y, k).toBe(x);
      else expect(Math.abs(x - y), k).toBeLessThan(1e-7 * Math.max(1, Math.abs(x)));
    }
    const plain = runCredit(base, a, {});
    for (const k of Object.keys(plain.values)) {
      const x = plain.values[k];
      const y = r.credit.values[k];
      if (x === null || y === null) expect(y, k).toBe(x);
      else expect(Math.abs(x - y), k).toBeLessThan(1e-7 * Math.max(1, Math.abs(x)));
    }
  });

  it('volume and local cost inflation only (no exposures)', () => {
    const r = stress(base, shock('down', { vol: -0.1, infl: 0.1 }));
    near(r.values.revenue_s, 98500 * 0.9);
    near(r.values.cogs_s, 74900 * 0.9 * 1.1);
    near(r.values.opex_s, 14800 * 1.1);
    near(r.values.ebit_s, 98500 * 0.9 - 74900 * 0.9 * 1.1 - 14800 * 1.1 + 600);
    expect(r.values.fx_reval).toBe(0);
    near(r.values.fin_s, 7100);
  });

  it('dollar linked costs, revenue and debt follow the naira', () => {
    const c = withExposure({ fx_cost: 0.5, fx_rev: 0.2, fx_debt: 1 });
    const r = stress(c, shock('down', { fx: 0.2 }));
    near(r.values.rev_idx, 1.04);
    near(r.values.cost_idx, 0.5 * 1 + 0.5 * 1.2);
    near(r.values.st_debt_s, 19500 * 1.2);
    near(r.values.lt_debt_s, 13430 * 1.2);
    near(r.values.fx_reval, 32930 * 0.2);
    near(r.values.fin_s, 7100 * 1.2);
    near(r.values.non_op_s, 300 - 32930 * 0.2);
  });

  it('floating rate shock applies to the floating share of the revalued debt, never below zero', () => {
    const c = withExposure({ float: 0.5 });
    near(stress(c, shock('down', { rate: 0.05 })).values.fin_s, 7100 + 0.5 * 32930 * 0.05);
    near(stress(withExposure({ float: 1 }), shock('down', { rate: -0.5 })).values.fin_s, 0);
  });

  it('tax moves at the effective rate and never goes below zero', () => {
    // base profit before tax 9400 - 7100 + 350 + 300 = 2950, tax 885, so the effective rate is 30%
    near(stress(base, shock('down', {})).values.etr, 0.3);
    const up = stress(base, shock('down', { price: 0.02 }));
    const dPbt = 98500 * 0.02;
    near(up.values.pbt_s, 2950 + dPbt);
    near(up.values.tax_s, 885 + 0.3 * dPbt);
    near(stress(base, shock('down', { price: -0.2 })).values.tax_s, 0);
  });

  it('keeps the balance sheet balanced and the profit check consistent under any mix of shocks', () => {
    const c = withExposure({ fx_cost: 0.4, fx_rev: 0.1, fx_debt: 0.3, float: 0.5 });
    for (const v of [
      { fx: 0.3, rate: 0.04, vol: -0.1, infl: 0.1 },
      { fx: -0.2, rate: -0.03, vol: 0.15, price: 0.05, infl: -0.02 },
      { fx: 0.8, rate: 0.1, vol: -0.4, price: 0.1, infl: 0.3 },
    ]) {
      const r = stress(c, shock('down', v));
      near(r.analysis.metrics.balance_gap[li(r)], 0, 1e-6);
      near(r.analysis.metrics.ni_gap_pct[li(r)], 0, 1e-9);
    }
  });

  it('working capital follows revenue and cost of sales, and the cash difference is the funding need', () => {
    const r = stress(base, shock('down', { vol: -0.1, infl: 0.1 }));
    const cogsIdx = 0.9 * 1.1;
    const revIdx = 0.9;
    const wc = (14600 * revIdx - 14600) + (20500 * cogsIdx - 20500) - (19000 * cogsIdx - 19000);
    near(r.values.wc_use, wc);
    near(r.values.cash_s, 2400 + (r.values.ni_delta as number) - wc);
  });

  it('moves the reported profit by the change in profit, and leaves it blank if it was blank', () => {
    const r = stress(base, shock('down', { price: 0.02 }));
    near(r.stressed.data['2025'].ni_reported, 2065 + (r.values.ni_delta as number));
    const noRep = { ...base, data: { ...base.data, '2025': { ...base.data['2025'] } } };
    delete noRep.data['2025'].ni_reported;
    expect(stress(noRep, shock('down', { price: 0.02 })).stressed.data['2025'].ni_reported).toBeUndefined();
  });

  it('leaves earlier years and every untouched line alone', () => {
    const r = stress(withExposure({ fx_debt: 1 }), shock('down', { fx: 0.3 }));
    expect(r.stressed.data['2024']).toEqual(base.data['2024']);
    for (const k of ['capex', 'dividends', 'principal_repaid', 'da', 'ppe', 'intangibles', 'other_ca', 'other_cl', 'finance_income', 'other_op_income'])
      expect(r.stressed.data['2025'][k], k).toBe(base.data['2025'][k]);
  });

  it('is n.m. and returns the company unchanged when there is no data', () => {
    const empty = emptyCompany('No data');
    const r = stress(empty, {});
    expect(r.stressed).toBe(empty);
    expect(r.yearIndex).toBe(-1);
    // calcs that depend on the financials are n.m.; pure shock indexes still have a value
    for (const k of ['revenue_s', 'ebit_s', 'pbt_s', 'tax_s', 'ni_delta', 'cash_s', 'equity_s', 'cfo_s']) expect(r.values[k], k).toBeNull();
    expect(r.credit.values.grade).toBeNull();
  });

  it('only stresses the latest year that has data, not an empty later year', () => {
    const c: Company = { ...base, years: [...base.years, 2026], data: { ...base.data, '2026': {} } };
    const r = stress(c, shock('down', { price: 0.02 }));
    expect(r.yearIndex).toBe(3);
    expect(r.stressed.data['2026']).toEqual({});
    expect(r.stressed.data['2025'].revenue).not.toBe(98500);
  });

  it('downside is worse than base and upside is better on the default scenarios', () => {
    const c = withExposure({ fx_cost: 0.3, fx_debt: 0.3, float: 0.4 });
    const [b, d, u] = runScenarios(c, analyze(c), {}, {});
    const grade = (r: typeof b) => r.credit.values.grade as number;
    expect(grade(d)).toBeGreaterThanOrEqual(grade(b));
    expect(grade(u)).toBeLessThanOrEqual(grade(b));
    expect(d.credit.values.pd12 as number).toBeGreaterThan(b.credit.values.pd12 as number);
    expect(u.credit.values.pd12 as number).toBeLessThan(b.credit.values.pd12 as number);
    expect(d.credit.values.ecl as number).toBeGreaterThan(b.credit.values.ecl as number);
    expect(d.analysis.metrics.ebitda[d.yearIndex] as number).toBeLessThan(b.analysis.metrics.ebitda[b.yearIndex] as number);
    expect(u.analysis.metrics.ebitda[u.yearIndex] as number).toBeGreaterThan(b.analysis.metrics.ebitda[b.yearIndex] as number);
  });

  it('applies scenario PD and funding cost changes to the credit run, with the same limits as the parameters', () => {
    const r = stress(base, shock('down', { pdf: 0.5, cofd: 0.04 }), down);
    near(r.values.pd_mult_s, 1.5);
    near(r.values.cof_shift_s, 0.04);
    near(r.credit.values.cof_eff, 0.24);
    // an edited PD multiplier is scaled, not replaced; extreme shocks are held at the parameter limits
    near(stress(base, { ...shock('down', { pdf: 0.5 }), pd_mult: 2 }).values.pd_mult_s, 3);
    near(stress(base, { ...shock('down', { pdf: 5 }), pd_mult: 5 }).values.pd_mult_s, 10);
    near(stress(base, { ...shock('down', { cofd: 5 }), cof_shift: 0.5 }).values.cof_shift_s, 1);
  });

  it('keeps the scenario shocks inside their limits when parameters are sanitised', () => {
    const clean = sanitizeOverrides({ 'scn.1.down': 99, 'scn.1.up': -5 });
    expect(clean['scn.1.down']).toBe(5);
    expect(clean['scn.1.up']).toBe(-0.9);
    expect(resolveParams(clean)['scn.1.down']).toBe(5);
  });
});

describe('cost of funds link to the Macro tab', () => {
  const credit = (ov: ParamOverrides, macro: Record<string, number | null>) => runCredit(base, analyze(base), ov, macro).values;

  it('is off by default: the parameter is used and nothing about Phase 2 changes', () => {
    const v = credit({}, { mpr: 0.27, tbill_364: 0.2 });
    near(v.cof_eff, 0.2);
    expect(v.cof_ind).toBe(0.27);
  });

  it('uses the chosen indicator plus the spread when on, then adds the what-if change', () => {
    near(credit({ cof_link: 1 }, { mpr: 0.27 }).cof_eff, 0.29);
    near(credit({ cof_link: 1, cof_src: 2, cof_spread: 0.01 }, { mpr: 0.27, tbill_364: 0.18 }).cof_eff, 0.19);
    near(credit({ cof_link: 1, cof_shift: 0.02 }, { mpr: 0.27 }).cof_eff, 0.31);
  });

  it('falls back to the parameter when the indicator has no value', () => {
    near(credit({ cof_link: 1 }, {}).cof_eff, 0.2);
    near(credit({ cof_link: 1, cof_src: 2 }, { mpr: 0.27, tbill_364: null }).cof_eff, 0.2);
  });

  it('is never below zero, and pricing moves with it', () => {
    near(credit({ cof: 0, cof_shift: -0.5 }, {}).cof_eff, 0);
    const cheap = credit({ cof_link: 1 }, { mpr: 0.1 }).min_rate as number;
    const dear = credit({ cof_link: 1 }, { mpr: 0.3 }).min_rate as number;
    expect(dear).toBeGreaterThan(cheap);
  });

  it('uses the macro values the Macro tab holds', () => {
    const m = macroValues({ mpr: { manual: { value: 0.25, asOf: '2026-11-01', source: 'CBN MPC communique' } } });
    near(credit({ cof_link: 1 }, m).cof_eff, 0.27);
  });
});

describe('stress calcs on a direct evaluation', () => {
  it('runStressCalcs gives every calc a number when the company has data', () => {
    const a = analyze(base);
    const v = runStressCalcs(base, a, resolveParams({}), 'down');
    for (const d of STRESS) expect(v[d.key], d.key).not.toBeNull();
    expect(STRESS_BY_KEY.cash_s.field).toBe('cash');
  });
});
