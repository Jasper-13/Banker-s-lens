import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { emptyCompany } from '../src/engine/company';
import { FIELD_BY_KEY } from '../src/engine/fields';
import { METRIC_BY_KEY, METRICS } from '../src/engine/metrics';
import { sampleCompany, samplePeers } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import { collect } from '../src/credit/calc';
import { LEAF_BY_ID, TABLE_BY_KEY, TABLES, SCALARS, CREDIT_GROUPS, SCREEN_GROUPS, VALUATION_GROUPS, PARAM_GROUPS, resolveParams } from '../src/credit/params';
import { valuationLayout } from '../src/io/valuationLayout';
import { GATES, GEM_FACTORS, V_CALCS, V_CALC_BY_KEY } from '../src/valuation/defs';
import { vFormulaText } from '../src/valuation/describe';
import { MARKET_STALE_DAYS, N_PROJ, dcfMissing, V_BY_KEY, V_INPUTS, V_TEXT, resolveValuation, rfFromCurve, sanitizeValuation, suggestFromHistory, valuationIssues, windowRange } from '../src/valuation/inputs';
import { runValuation, windowStat, yearsWithData } from '../src/valuation/run';
import { runScreen, screenCompany } from '../src/valuation/screen';

const near = (a: number | null, b: number, rel = 1e-9) => {
  expect(a).not.toBeNull();
  expect(Math.abs((a as number) - b)).toBeLessThanOrEqual(rel * Math.max(1, Math.abs(b)));
};

const val = (c: Company, overrides = {}) => runValuation(c, analyze(c), overrides);

/** A small company with round numbers, so every figure can be checked by hand. */
function tiny(valuation: Company['valuation'], extra: Record<string, Record<string, number>> = {}): Company {
  const base = emptyCompany('Tiny Co');
  return {
    ...base,
    years: [2024, 2025],
    data: {
      '2024': { revenue: 900, cogs: 540, opex: 180, da: 45, finance_costs: 30, finance_income: 0, tax: 25, cash: 90, receivables: 130, inventory: 90, ppe: 700, payables: 110, st_debt: 100, lt_debt: 280, equity: 520, cfo: 130, capex: 60, interest_in_cfo: 30, ...extra['2024'] },
      '2025': { revenue: 1000, cogs: 600, opex: 200, da: 50, finance_costs: 30, finance_income: 0, tax: 30, cash: 100, receivables: 150, inventory: 100, ppe: 800, payables: 120, st_debt: 100, lt_debt: 300, equity: 630, cfo: 150, capex: 70, interest_in_cfo: 30, ...extra['2025'] },
    },
    valuation,
  };
}

const FULL = {
  g1: 0.1, g2: 0.08, g3: 0.06, g4: 0.05, g5: 0.04,
  m1: 0.2, m2: 0.2, m3: 0.21, m4: 0.21, m5: 0.22,
  tax: 0.25, da_pct: 0.05, capex_pct: 0.06, nwc_pct: 0.1, tg: 0.03, wacc_in: 0.12, price: 5, shares: 100, other_claims: 40, other_assets: 25,
};

describe('valuation definitions are consistent', () => {
  it('has unique calc keys and every calc is in a layout cell, with no two sharing a cell', () => {
    expect(new Set(V_CALCS.map((c) => c.key)).size).toBe(V_CALCS.length);
    const lay = valuationLayout();
    const seen = new Set<string>();
    for (const c of V_CALCS) {
      const pos = lay.cells[c.key];
      expect(pos, c.key).toBeDefined();
      const id = `${pos.row}:${pos.col}`;
      expect(seen.has(id), `${c.key} shares a cell`).toBe(false);
      seen.add(id);
    }
  });

  it('every reference resolves and calcs only use earlier calcs', () => {
    const seen = new Set<string>();
    for (const c of V_CALCS) {
      const { refs, tables } = collect(c.expr);
      for (const name of refs) {
        const dot = name.indexOf('.');
        const ns = name.slice(0, dot);
        const key = name.slice(dot + 1);
        if (ns === 'vi') expect(V_BY_KEY[key], `${c.key} uses input ${key}`).toBeDefined();
        else if (ns === 'p') expect(LEAF_BY_ID[key], `${c.key} uses parameter ${key}`).toBeDefined();
        else if (ns === 'm' || ns === 'mp') expect(METRIC_BY_KEY[key], `${c.key} uses metric ${key}`).toBeDefined();
        else if (ns === 'f') expect(FIELD_BY_KEY[key], `${c.key} uses field ${key}`).toBeDefined();
        else if (ns === 'a') {
          const [stat, ...rest] = key.split('.');
          expect(['avg', 'min', 'pos', 'n']).toContain(stat);
          expect(METRIC_BY_KEY[rest.join('.')], `${c.key} uses metric ${rest.join('.')}`).toBeDefined();
        } else if (ns === 'c') expect(seen.has(key), `${c.key} uses ${key} before it is defined`).toBe(true);
        else if (ns === 'x') expect(['hasdata', 'nyears']).toContain(key);
        else throw new Error(`${c.key}: bad reference ${name}`);
      }
      for (const tc of tables) {
        const [t, col] = tc.split('.');
        expect(TABLE_BY_KEY[t], `${c.key} uses table ${t}`).toBeDefined();
        expect(TABLE_BY_KEY[t].cols.some((x) => x.key === col), `${c.key} uses ${tc}`).toBe(true);
      }
      seen.add(c.key);
    }
  });

  it('keeps input keys, text keys and sheet block names apart from calc keys, so the importer reads only inputs', () => {
    const calcKeys = new Set([...V_CALCS.map((c) => c.key), ...V_CALCS.filter((c) => c.grid).map((c) => c.grid!.block)]);
    for (const d of V_INPUTS) expect(calcKeys.has(d.key), d.key).toBe(false);
    for (const t of V_TEXT) expect(calcKeys.has(t), t).toBe(false);
    expect(new Set(V_INPUTS.map((d) => d.key)).size).toBe(V_INPUTS.length);
  });

  it('has one gem table row for every factor and one gate calc for every gate, and the weights are positive', () => {
    expect(TABLE_BY_KEY.gem.rows).toHaveLength(GEM_FACTORS.length);
    for (const f of GEM_FACTORS) expect(V_CALC_BY_KEY[f.calc], f.calc).toBeDefined();
    for (const g of GATES) expect(V_CALC_BY_KEY[g.calc], g.calc).toBeDefined();
    const weights = TABLE_BY_KEY.gem.rows.map((r) => r.v.w);
    expect(weights.every((w) => w > 0)).toBe(true);
    expect(weights.reduce((a, b) => a + b, 0)).toBe(100);
    // band thresholds ascend, as the table note asks
    for (const r of TABLE_BY_KEY.gem.rows) expect(r.v.t1 <= r.v.t2 && r.v.t2 <= r.v.t3 && r.v.t3 <= r.v.t4, r.label).toBe(true);
  });

  it('gives every calc a readable formula, and no text uses a dash as punctuation', () => {
    const texts: string[] = [];
    for (const c of V_CALCS) {
      expect(vFormulaText(c).length, c.key).toBeGreaterThan(0);
      texts.push(c.label, c.desc);
    }
    for (const d of V_INPUTS) texts.push(d.label, d.hint ?? '');
    for (const t of texts) {
      expect(t.includes('—'), t).toBe(false);
      expect(t.includes('–'), t).toBe(false);
      expect(t.includes(' - '), t).toBe(false);
    }
  });

  it('puts the Phase 5 parameters in their own groups, each with a source and an as-of date', () => {
    expect([...CREDIT_GROUPS, ...VALUATION_GROUPS, ...SCREEN_GROUPS].sort()).toEqual([...PARAM_GROUPS].sort());
    for (const s of SCALARS.filter((x) => x.group === 'Valuation' || x.group === 'Gem screen')) {
      expect(s.source.length, s.key).toBeGreaterThan(10);
      expect(s.asOf.length, s.key).toBeGreaterThan(5);
      expect(s.basis).toBe('assumption');
    }
    for (const t of TABLES.filter((x) => x.group === 'Gem screen')) expect(t.source.length).toBeGreaterThan(5);
  });
});

describe('Phase 5 metrics', () => {
  it('works out invested capital, pre-tax ROIC and the cost of debt from the statements', () => {
    const c = sampleCompany();
    const a = analyze(c);
    // 2025: equity 19270 plus net debt (32930 - 2400)
    near(a.metrics.invested_capital[3], 19270 + 32930 - 2400);
    // average of 2024 (42500) and 2025 (49800), EBIT 9400
    near(a.metrics.roic_pre[3], 9400 / ((42500 + 49800) / 2));
    // first year uses the closing balance
    near(a.metrics.roic_pre[0], 7600 / 26000);
    near(a.metrics.implied_kd[3], 7100 / ((27095 + 32930) / 2));
    near(a.metrics.effective_tax[3], 0.3);
    near(a.metrics.op_nwc[3], 14600 + 20500 - 19000);
    near(a.metrics.capex_pct_rev[3], 9000 / 98500);
    near(a.metrics.da_pct_rev[3], 3400 / 98500);
    near(a.metrics.nwc_pct_rev[3], 16100 / 98500);
  });

  it('shows n.m. for the effective tax rate when profit before tax is not positive', () => {
    const c = tiny(undefined, { '2025': { revenue: 600 } }); // revenue below costs: a loss
    expect(analyze(c).metrics.effective_tax[1]).toBeNull();
  });

  it('deducts interest paid outside operating cash flow from free cash flow, and never adds interest back', () => {
    const fcfAi = (interestInCfo: number) => analyze(tiny(undefined, { '2025': { cfo: 100, capex: 40, finance_costs: 30, interest_in_cfo: interestInCfo } })).metrics.fcf_ai[1];
    near(fcfAi(30), 60); // interest already inside operating cash flow
    near(fcfAi(0), 30); // interest paid under financing activities
    near(fcfAi(12), 42); // part inside, the rest outside
    near(fcfAi(50), 60); // more inside than expensed: no add back
  });

  it('keeps the Phase 1 free cash flow metric unchanged', () => {
    expect(analyze(tiny(undefined)).metrics.fcf[1]).toBe(150 - 70);
    expect(METRICS.some((m) => m.key === 'fcf_ai')).toBe(true);
  });
});

describe('the DCF', () => {
  it('matches an independent calculation, step by step', () => {
    const r = val(tiny({ v: FULL, text: {} }));
    const g = [0.1, 0.08, 0.06, 0.05, 0.04];
    const m = [0.2, 0.2, 0.21, 0.21, 0.22];
    let prev = 1000;
    const fcff: number[] = [];
    for (let t = 0; t < 5; t++) {
      const rev = prev * (1 + g[t]);
      const ebit = rev * m[t];
      const nopat = ebit - Math.max(0, ebit) * 0.25;
      fcff.push(nopat + rev * 0.05 - rev * 0.06 - (rev - prev) * 0.1);
      near(r.values[`rev_${t + 1}`], rev);
      near(r.values[`ebit_${t + 1}`], ebit);
      near(r.values[`fcff_${t + 1}`], fcff[t]);
      prev = rev;
    }
    const w = 0.12;
    const sumPv = fcff.reduce((a, f, i) => a + f / Math.pow(1 + w, i + 1), 0);
    const tv = (fcff[4] * 1.03) / (w - 0.03);
    const pvTv = tv / Math.pow(1 + w, 5);
    const ev = sumPv + pvTv;
    const netDebt = 100 + 300 - 100;
    const eq = ev - netDebt - 40 + 25;
    near(r.values.sum_pv, sumPv);
    near(r.values.tv, tv);
    near(r.values.pv_tv, pvTv);
    near(r.values.ev, ev);
    near(r.values.eq_value, eq);
    near(r.values.per_share, eq / 100);
    near(r.values.mkt_cap, 500);
    near(r.values.mos, eq / 500 - 1);
    near(r.values.tv_share, pvTv / ev);
    near(r.values.ev_mkt, 500 + netDebt + 40 - 25);
  });

  it('puts the base case in the middle of both sensitivity grids and moves the right way', () => {
    const r = val(tiny({ v: FULL, text: {} }));
    near(r.values.se_2_2, r.values.eq_value as number);
    near(r.values.sp_2_2, r.values.per_share as number);
    near(r.values.sw_2, 0.12);
    near(r.values.sg_2, 0.03);
    near(r.values.sw_0, 0.12 - 2 * 0.01);
    near(r.values.sg_4, 0.03 + 2 * 0.005);
    // a higher discount rate lowers value (down the rows), higher growth raises it (across the columns)
    for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) expect(r.values[`se_${i}_${j}`]!).toBeGreaterThan(r.values[`se_${i + 1}_${j}`]!);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) expect(r.values[`se_${i}_${j}`]!).toBeLessThan(r.values[`se_${i}_${j + 1}`]!);
    // a grid cell is checked by hand
    const fcff = [1, 2, 3, 4, 5].map((t) => r.values[`fcff_${t}`] as number);
    const w = 0.1;
    const g = 0.035;
    const ev = fcff.reduce((a, f, i) => a + f / Math.pow(1 + w, i + 1), 0) + (fcff[4] * (1 + g)) / (w - g) / Math.pow(1 + w, 5);
    near(r.values.se_0_3 as number, ev - 300 - 40 + 25);
  });

  it('uses the grid steps from the parameters', () => {
    const r = val(tiny({ v: FULL, text: {} }), { v_sens_w: 0.02, v_sens_g: 0.01 });
    near(r.values.sw_4, 0.16);
    near(r.values.sg_0, 0.01);
  });

  it('shows n.m. in the grid where the discount rate does not exceed growth', () => {
    const r = val(tiny({ v: { ...FULL, tg: 0.13 }, text: {} }));
    expect(r.values.eq_value).toBeNull(); // base: 12% against 13%
    expect(r.values.se_2_2).toBeNull(); // 12% vs 13%
    expect(r.values.se_0_4).toBeNull(); // 10% vs 14%
    expect(r.values.se_4_0).not.toBeNull(); // 14% vs 12%
    expect(r.values.se_3_1).toBeNull(); // 13% vs 12.5%: a gap of 0.5 point is under the 1 point minimum
    expect(r.values.se_4_1).not.toBeNull(); // 14% vs 12.5%
  });

  it('builds the discount rate from its pieces, and a typed rate overrides the build-up', () => {
    const pieces = { ...FULL, wacc_in: undefined as unknown as number, rf: 0.15, erp: 0.06, beta: 1.2, csp: 0.02, kd: 0.2, wd: 0.4 };
    delete (pieces as Record<string, unknown>).wacc_in;
    const r = val(tiny({ v: pieces, text: {} }));
    const ke = 0.15 + 1.2 * 0.06 + 0.02;
    const kdAt = 0.2 * (1 - 0.25);
    near(r.values.ke, ke);
    near(r.values.kd_at, kdAt);
    near(r.values.wacc, 0.6 * ke + 0.4 * kdAt);
    const typed = val(tiny({ v: { ...pieces, wacc_in: 0.18 }, text: {} }));
    near(typed.values.wacc, 0.18);
  });

  it('counts a blank company premium as 0 and a blank other claims or assets as 0', () => {
    const base = { ...FULL, rf: 0.15, erp: 0.06, beta: 1.2, kd: 0.2, wd: 0.4 } as Record<string, number>;
    delete base.wacc_in;
    delete base.other_claims;
    delete base.other_assets;
    const a = val(tiny({ v: base, text: {} }));
    const b = val(tiny({ v: { ...base, csp: 0, other_claims: 0, other_assets: 0 }, text: {} }));
    near(a.values.wacc, b.values.wacc as number);
    near(a.values.eq_value, b.values.eq_value as number);
    near(a.values.claims, 0);
    near(a.values.xassets, 0);
  });

  it('never turns a missing input into a number: each blank gives n.m. all the way down', () => {
    const without = (k: string) => {
      const v = { ...FULL } as Record<string, number>;
      delete v[k];
      return val(tiny({ v, text: {} }));
    };
    for (const k of ['g1', 'g3', 'g5', 'm2', 'm5', 'tax', 'da_pct', 'capex_pct', 'nwc_pct', 'tg', 'wacc_in']) {
      const r = without(k);
      expect(r.values.ev, `${k} blank`).toBeNull();
      expect(r.values.eq_value, `${k} blank`).toBeNull();
      expect(r.values.per_share, `${k} blank`).toBeNull();
    }
    // a blank year breaks that year and the years after it, not the years before
    const r = without('g3');
    expect(r.values.rev_2).not.toBeNull();
    expect(r.values.rev_3).toBeNull();
    expect(r.values.rev_5).toBeNull();
    // no price or no shares: no market value, no per share value, but the DCF itself stands
    const noPrice = without('price');
    expect(noPrice.values.mkt_cap).toBeNull();
    expect(noPrice.values.mos).toBeNull();
    expect(noPrice.values.eq_value).not.toBeNull();
    expect(noPrice.values.per_share).not.toBeNull();
    const noShares = without('shares');
    expect(noShares.values.per_share).toBeNull();
    expect(noShares.values.mkt_cap).toBeNull();
    // nothing entered at all
    const empty = val(tiny(undefined));
    expect(empty.values.ev).toBeNull();
    expect(empty.values.wacc).toBeNull();
    expect(empty.values.mkt_cap).toBeNull();
  });

  it('refuses a terminal value when the discount rate is not above terminal growth, and the check says so', () => {
    const r = val(tiny({ v: { ...FULL, tg: 0.12 }, text: {} }));
    expect(r.values.tv).toBeNull();
    expect(r.values.ev).toBeNull();
    expect(r.values.ck_wacc_g).toBe(0);
    expect(val(tiny({ v: { ...FULL, tg: 0.2 }, text: {} })).values.ck_wacc_g).toBe(0);
    expect(val(tiny({ v: FULL, text: {} })).values.ck_wacc_g).toBe(1);
  });

  it('flags a terminal growth above the risk-free rate, a heavy terminal value, thin capex and negative equity value', () => {
    const base = val(tiny({ v: { ...FULL, rf: 0.1 }, text: {} }));
    expect(base.values.ck_tg_rf).toBe(1);
    expect(val(tiny({ v: { ...FULL, rf: 0.02 }, text: {} })).values.ck_tg_rf).toBe(0);
    expect(val(tiny({ v: FULL, text: {} })).values.ck_tg_rf).toBeNull(); // no risk-free rate: not tested
    expect(val(tiny({ v: FULL, text: {} }), { v_tv_warn: 0.1 }).values.ck_tv_share).toBe(0);
    expect(val(tiny({ v: { ...FULL, capex_pct: 0.03 }, text: {} })).values.ck_capex_da).toBe(0);
    expect(val(tiny({ v: { ...FULL, capex_pct: 0.05 }, text: {} })).values.ck_capex_da).toBe(1);
    expect(val(tiny({ v: { ...FULL, other_claims: 99999 }, text: {} })).values.ck_eq_pos).toBe(0);
    const bad = val(tiny({ v: { ...FULL, tg: 0.12, capex_pct: 0.03 }, text: {} }));
    expect(bad.values.ck_fail).toBe(2); // wacc not above growth, capex below depreciation (the rest cannot be tested)
  });

  it('charges no tax when EBIT is negative', () => {
    const r = val(tiny({ v: { ...FULL, m1: -0.1 }, text: {} }));
    near(r.values.taxop_1, 0);
    near(r.values.nopat_1, r.values.ebit_1 as number);
    expect(r.values.ebit_1!).toBeLessThan(0);
  });

  it('works out the market multiples and the return on capital', () => {
    const r = val(tiny({ v: FULL, text: {} }));
    const ebit = 1000 - 600 - 200;
    const ni = ebit - 30 - 30;
    near(r.values.pe, 500 / ni);
    near(r.values.pb, 500 / 630);
    near(r.values.ev_ebitda_mkt, (500 + 300 + 40 - 25) / (ebit + 50));
    near(r.values.div_yield, 0);
    near(r.values.fcf_yield, (150 - 70) / 500);
    // invested capital: equity plus net debt, 2024 and 2025
    const ic24 = 520 + (380 - 90);
    const ic25 = 630 + 300;
    near(r.values.ic_avg, (ic24 + ic25) / 2);
    near(r.values.roic_post, (ebit * 0.75) / ((ic24 + ic25) / 2));
    near(r.values.roic_spread, (ebit * 0.75) / ((ic24 + ic25) / 2) - 0.12);
  });

  it('shows n.m. for multiples when the denominator is not positive', () => {
    const r = val(tiny({ v: FULL, text: {} }, { '2025': { revenue: 700 } })); // loss making
    expect(r.values.pe).toBeNull();
    const eq = val(tiny({ v: FULL, text: {} }, { '2025': { equity: -50 } }));
    expect(eq.values.pb).toBeNull();
  });

  it('values at the end of the latest year with data and ignores a later empty year', () => {
    const c = tiny({ v: FULL, text: {} });
    const withEmpty: Company = { ...c, years: [2024, 2025, 2026], data: { ...c.data, '2026': {} } };
    const a = val(c);
    const b = val(withEmpty);
    expect(b.year).toBe(2025);
    near(b.values.eq_value, a.values.eq_value as number);
  });

  it('gives n.m. everywhere that needs data for a company with no data', () => {
    const r = val({ ...emptyCompany('Nothing'), valuation: { v: FULL, text: {} } });
    expect(r.year).toBeNull();
    for (const k of ['rev_0', 'ev', 'eq_value', 'gem_avg', 'gem_score', 'gem_pass']) expect(r.values[k], k).toBeNull();
  });
});

describe('three year statistics', () => {
  const series = (vals: (number | null)[]): Company => {
    const years = vals.map((_, i) => 2020 + i);
    return { ...emptyCompany('S'), years, data: Object.fromEntries(years.map((y, i) => [String(y), (vals[i] === null ? {} : { revenue: 100, cfo: vals[i] as number }) as Record<string, number>])) };
  };
  it('takes the last three years, ignoring years with no data', () => {
    const a = analyze(series([10, -5, 20, 30, -10]));
    expect(windowRange(a)).toEqual({ start: 2, end: 4 });
    near(windowStat(a, 'fcf_ai', 'avg'), (20 + 30 - 10) / 3);
    expect(windowStat(a, 'fcf_ai', 'min')).toBe(-10);
    expect(windowStat(a, 'fcf_ai', 'pos')).toBe(2);
    expect(windowStat(a, 'fcf_ai', 'n')).toBe(3);
    const gap = analyze(series([10, 20, null, 30]));
    expect(windowStat(gap, 'fcf_ai', 'n')).toBe(2); // 2022 is empty: the window is the three columns 2021 to 2023 and holds two figures
    expect(yearsWithData(gap)).toBe(3);
    expect(windowRange(gap)).toEqual({ start: 1, end: 3 });
  });
  it('uses fewer years when the company has fewer, and counts n.m. as absent', () => {
    const a = analyze(series([10, 30]));
    near(windowStat(a, 'fcf_ai', 'avg'), 20);
    expect(windowStat(a, 'fcf_ai', 'n')).toBe(2);
    const none = analyze(series([null, null]));
    expect(windowStat(none, 'fcf_ai', 'avg')).toBeNull();
    expect(windowStat(none, 'fcf_ai', 'pos')).toBeNull();
    expect(windowStat(none, 'fcf_ai', 'n')).toBe(0);
    expect(() => windowStat(a, 'fcf_ai', 'median')).toThrow();
  });
});

describe('valuation inputs', () => {
  it('clamps, rounds scores, drops unknown keys and bad values', () => {
    const clean = sanitizeValuation({ v: { price: -5, g1: 99, beta: 9, gv1: 3.6, gv2: 0, nonsense: 1, tg: 'x', erp: Number.NaN }, text: { rf_asof: 'yesterday', px_asof: '2026-11-12', rf_source: '  FGN curve  ', other: 'x' } })!;
    expect(clean.v).toEqual({ price: 0, g1: 3, beta: 5, gv1: 4, gv2: 1 });
    expect(clean.text).toEqual({ px_asof: '2026-11-12', rf_source: 'FGN curve' });
    expect(sanitizeValuation({ v: {}, text: {} })).toBeUndefined();
    expect(sanitizeValuation(null)).toBeUndefined();
    expect(sanitizeValuation('x')).toBeUndefined();
  });
  it('resolves every input, blank as null', () => {
    const r = resolveValuation({ v: { price: 12 }, text: {} });
    expect(Object.keys(r)).toHaveLength(V_INPUTS.length);
    expect(r.price).toBe(12);
    expect(r.shares).toBeNull();
    expect(resolveValuation(undefined).price).toBeNull();
  });
  it('has the five forecast years the layout depends on', () => {
    expect(N_PROJ).toBe(5);
    for (let t = 1; t <= N_PROJ; t++) {
      expect(V_BY_KEY[`g${t}`]).toBeDefined();
      expect(V_BY_KEY[`m${t}`]).toBeDefined();
    }
  });
  it('flags a market input with no source or date, and one that is stale', () => {
    expect(valuationIssues(undefined, '2026-11-14')).toEqual([]);
    expect(valuationIssues({ v: { price: 5 }, text: {} }, '2026-11-14')).toEqual(['The share price has no source or no as-of date.']);
    expect(valuationIssues({ v: { rf: 0.17 }, text: { rf_source: 'x' } }, '2026-11-14')).toEqual(['The risk-free rate has no source or no as-of date.']);
    expect(valuationIssues({ v: { price: 5 }, text: { px_source: 'NGX', px_asof: '2026-11-13' } }, '2026-11-14')).toEqual([]);
    const old = valuationIssues({ v: { price: 5, rf: 0.17 }, text: { px_source: 'NGX', px_asof: '2026-09-01', rf_source: 'x', rf_asof: '2026-11-14' } }, '2026-11-14');
    expect(old).toEqual([`The share price is 74 days old.`]);
    expect(MARKET_STALE_DAYS).toBe(14);
    expect(valuationIssues({ v: { price: 5 }, text: { px_source: 'NGX', px_asof: '2026-10-31' } }, '2026-11-14')).toEqual([]); // exactly 14 days
  });
  it('reads the risk-free rate from a curve with its source and date, and refuses outside the curve', () => {
    const curve = { id: 'c', name: 'FGN curve', asOf: '2026-11-10', source: 'Typed from the DMO', points: [{ years: 1, yield: 0.15 }, { years: 5, yield: 0.17 }, { years: 10, yield: 0.19 }] };
    const r = rfFromCurve(curve, 7.5)!;
    near(r.value, 0.18);
    expect(r.asOf).toBe('2026-11-10');
    expect(r.source).toContain('FGN curve');
    expect(r.source).toContain('7.5 years');
    expect(rfFromCurve(curve, 20)).toBeNull();
    expect(rfFromCurve(curve, 0.5)).toBeNull();
  });
  it('suggests forecast inputs from history, never terminal growth or market inputs, and only where history supports them', () => {
    const c = sampleCompany();
    const s = suggestFromHistory(c, analyze(c));
    // average of the last three yearly growth rates: 2023, 2024 and 2025
    near(s.g1, (61500 / 48000 - 1 + (84000 / 61500 - 1) + (98500 / 84000 - 1)) / 3);
    for (let t = 2; t <= 5; t++) near(s[`g${t}`], s.g1);
    near(s.m1, 9400 / 98500);
    near(s.tax, 0.3);
    near(s.da_pct, 3400 / 98500);
    near(s.capex_pct, 9000 / 98500);
    near(s.nwc_pct, 16100 / 98500);
    near(s.kd, 7100 / ((27095 + 32930) / 2));
    // with a price and shares, the debt share uses market value
    near(s.wd, 32930 / (32930 + 14 * 2400));
    for (const k of ['tg', 'rf', 'erp', 'beta', 'csp', 'wacc_in', 'price', 'shares']) expect(k in s, k).toBe(false);
    // without them, book equity
    const book = suggestFromHistory({ ...c, valuation: undefined }, analyze({ ...c, valuation: undefined }));
    near(book.wd, 32930 / (32930 + 19270));
    expect(suggestFromHistory(emptyCompany('x'), analyze(emptyCompany('x')))).toEqual({});
  });
  it('does not suggest a tax rate that is outside 0 to 60% or a cost of debt of nil', () => {
    const c = tiny(undefined, { '2025': { tax: 400, finance_costs: 0 } });
    const s = suggestFromHistory(c, analyze(c));
    expect('tax' in s).toBe(false);
    expect('kd' in s).toBe(false);
  });
});

describe('what the DCF still needs', () => {
  it('lists every missing forecast input and the discount rate pieces, and nothing once complete', () => {
    expect(dcfMissing(resolveValuation(undefined))).toHaveLength(N_PROJ * 2 + 5 + 1);
    expect(dcfMissing(resolveValuation({ v: FULL, text: {} }))).toEqual([]);
    const noGrowth = dcfMissing(resolveValuation({ v: { ...FULL, g2: undefined as unknown as number }, text: {} }));
    expect(noGrowth).toEqual(['Revenue growth, year 2']);
    const pieces = resolveValuation({ v: { ...FULL, wacc_in: undefined as unknown as number, rf: 0.15, beta: 1 }, text: {} });
    const m = dcfMissing(pieces);
    expect(m).toHaveLength(1);
    expect(m[0]).toContain('equity risk premium, pre-tax cost of borrowing, share of debt in the capital mix');
    expect(dcfMissing(resolveValuation({ v: { ...FULL, wacc_in: 0.2 }, text: {} }))).toEqual([]);
  });
});

describe('the cash flow screen', () => {
  const peers = samplePeers();
  const demo = sampleCompany();

  it('ranks the strong cash generator first and lists companies that fail a gate below the ones that pass', () => {
    const rows = runScreen([demo, ...peers]);
    expect(rows.map((r) => r.name)).toEqual(['Northern Cement Plc (fictional peer)', 'Demo Foods Plc (fictional sample)', 'Coastal Retail Plc (fictional peer)']);
    expect(rows.map((r) => r.status)).toEqual(['ranked', 'gated', 'gated']);
    expect(rows.map((r) => r.rank)).toEqual([1, null, null]);
    expect(rows[0].score!).toBeGreaterThan(rows[1].score!);
    expect(rows[1].failedGates).toContain('positive free cash flow after interest');
  });

  it('ranks every company by score when the gates are not hard', () => {
    const rows = runScreen([demo, ...peers], { gate_hard: 0 });
    expect(rows.every((r) => r.status === 'ranked')).toBe(true);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3]);
    const scores = rows.map((r) => r.score!);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    expect(rows[1].gatesFailed).toBeGreaterThan(0); // the failures are still shown
  });

  it('does not rank a company with no data or too few years, and puts it last', () => {
    const none = { ...emptyCompany('Zzz empty'), id: 'e1' };
    const oneYear: Company = { ...tiny(undefined), id: 'o1', years: [2025], data: { '2025': tiny(undefined).data['2025'] } };
    const rows = runScreen([none, oneYear, peers[0]]);
    expect(rows[0].id).toBe(peers[0].id);
    const last = rows.slice(1);
    expect(last.every((r) => r.status === 'not_ranked' && r.rank === null)).toBe(true);
    expect(rows.find((r) => r.id === 'e1')!.score).toBeNull();
    expect(rows.find((r) => r.id === 'o1')!.notes.join(' ')).toContain('Not enough years');
    expect(rows.find((r) => r.id === 'e1')!.notes.join(' ')).toContain('No financial data');
    // a lower minimum ranks the one year company
    expect(runScreen([oneYear], { gem_min_years: 1 })[0].status).not.toBe('not_ranked');
  });

  it('breaks ties by name and gives the same order every time', () => {
    const twin = (name: string): Company => ({ ...peers[0], id: name, name });
    const rows = runScreen([twin('Beta'), twin('Alpha'), twin('Gamma')]);
    expect(rows.map((r) => r.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(rows.map((r) => r.rank)).toEqual([1, 1, 1]);
    expect(rows.every((r) => r.tied)).toBe(true);
    expect(runScreen([twin('Gamma'), twin('Alpha'), twin('Beta')]).map((r) => r.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('scores each factor 1 to 5 from the bands, and the score is the weighted average rescaled to 0 to 100', () => {
    const row = screenCompany(peers[0]);
    const lines = row.factors;
    expect(lines).toHaveLength(GEM_FACTORS.length);
    const params = resolveParams({});
    const wsum = TABLE_BY_KEY.gem.rows.reduce((a, r) => a + r.v.w, 0);
    let avg = 0;
    for (const l of lines) {
      expect(l.score).not.toBeNull();
      avg += (params[`gem.${l.n}.w`] / wsum) * (l.score as number);
      near(l.weight, params[`gem.${l.n}.w`] / wsum);
    }
    near(row.result.values.gem_avg, avg);
    near(row.score, ((avg - 1) / 4) * 100);
    // band check by hand: Northern FCF margin 2025 is far above t4 = 12%
    expect(lines[1].score).toBe(5);
  });

  it('scores a lower is better factor the other way round', () => {
    const lev = (nd: number) => {
      const c = tiny(undefined, { '2025': { st_debt: nd, lt_debt: 0, cash: 0 } }); // EBITDA 250 so net debt to EBITDA = nd / 250
      return screenCompany(c).factors[6];
    };
    expect(lev(100).score).toBe(5); // 0.4x
    near(lev(500).score, 4.5); // 2.0x: halfway between t1 (1.5, 5 points) and t2 (2.5, 4 points)
    near(lev(1000).score, 2 + 1 / 3 + 1 / 3, 1e-9); // 4.0x: two thirds of the way from t3 (3.5, 3 points) to t4 (5, 2 points)
    near(lev(375).score, 5); // exactly t1
    near(lev(625).score, 4); // exactly t2
    near(lev(2000).score, 1); // 8.0x: beyond t4 plus one band width
  });

  it('uses the n.m. score where a value cannot be worked out, and says the result is provisional', () => {
    const row = screenCompany({ ...peers[1], valuation: undefined });
    expect(row.factors[0].value).toBeNull(); // no price
    expect(row.factors[0].score).toBe(3); // the n.m. score for the cash flow yield
    expect(row.factors[9].score).toBe(3);
    expect(row.notes.join(' ')).toContain('No share price');
    expect(row.notes.join(' ')).toContain('governance factors not scored');
    near(row.result.values.prov_n, 1 + 1 + 4);
  });

  it('reads the governance scores into the screen, and uses the default for an unscored factor', () => {
    const base = peers[0];
    const hi = screenCompany({ ...base, valuation: { v: { ...base.valuation!.v, gv1: 5, gv2: 5, gv3: 5, gv4: 5 }, text: {} } });
    const lo = screenCompany({ ...base, valuation: { v: { ...base.valuation!.v, gv1: 1, gv2: 1, gv3: 1, gv4: 1 }, text: {} } });
    near(hi.result.values.gov_avg, 5);
    near(lo.result.values.gov_avg, 1);
    expect(hi.score!).toBeGreaterThan(lo.score!);
    const unscored = screenCompany({ ...base, valuation: { v: { price: 62, shares: 1900 }, text: {} } });
    near(unscored.result.values.gov_avg, 3);
    expect(unscored.result.values.gov_unscored).toBe(4);
    near(screenCompany({ ...base, valuation: { v: { price: 62, shares: 1900 }, text: {} } }, { gem_qual_default: 4 }).result.values.gov_avg, 4);
  });

  it('turns a weight to zero into no influence, and changes the order when the weights change', () => {
    const only = (n: number) => Object.fromEntries(TABLE_BY_KEY.gem.rows.map((_, i) => [`gem.${i + 1}.w`, i + 1 === n ? 100 : 0]));
    const a = runScreen([demo, ...peers], { ...only(1), gate_hard: 0 });
    expect(a.map((r) => r.name)[0]).toBe('Northern Cement Plc (fictional peer)');
    const row = screenCompany(peers[0], only(7));
    near(row.score, ((row.factors[6].score! - 1) / 4) * 100);
  });

  it('tests the gates: the fictional demo company fails on free cash flow and interest cover', () => {
    const row = screenCompany(demo);
    expect(row.failedGates).toEqual(['positive free cash flow after interest', 'interest cover above the minimum']);
    expect(row.gatesFailed).toBe(2);
    expect(row.gatesTested).toBe(GATES.length);
    expect(row.result.values.gem_pass).toBe(0);
    expect(screenCompany(demo, { gate_icr: 1, gate_fcf_years: 0 }).result.values.gem_pass).toBe(1);
    expect(screenCompany(peers[0]).result.values.gem_pass).toBe(1);
  });

  it('does not fail the free cash flow gate for lacking a third year of history', () => {
    const c = tiny(undefined, { '2024': { cfo: 200 }, '2025': { cfo: 200 } });
    const r = val(c, { gate_fcf_years: 3 });
    expect(r.values.gt_fcf).toBe(1); // two years of data, both positive
    const neg = val(tiny(undefined, { '2025': { cfo: 10 } }), { gate_fcf_years: 3 });
    expect(neg.values.gt_fcf).toBe(0);
  });

  it('lets a company with no finance costs pass the interest cover gate', () => {
    const c = tiny(undefined, { '2025': { finance_costs: 0, interest_in_cfo: 0 } });
    expect(val(c).values.gt_icr).toBe(1);
  });

  it('words the reasons: strengths, concerns and failed gates, without dash punctuation', () => {
    const north = screenCompany(peers[0]);
    expect(north.strengths.length).toBeGreaterThan(0);
    expect(north.strengths[0]).toMatch(/score 5\.0 of 5/);
    const weak = screenCompany(peers[1]);
    expect(weak.concerns.some((c) => c.startsWith('Fails the gate'))).toBe(true);
    for (const t of [...north.strengths, ...north.concerns, ...north.notes, ...weak.strengths, ...weak.concerns, ...weak.notes]) {
      expect(/[—–]| - /.test(t), t).toBe(false);
    }
  });

  it('gives the same screen score as the valuation of that company alone', () => {
    const all = runScreen([demo, ...peers]);
    for (const c of [demo, ...peers]) near(all.find((r) => r.id === c.id)!.score, val(c).values.gem_score as number);
  });
});

describe('Phase 5 follow-up: continuous scores, shared ranks, accruals and the minimum gap', () => {
  it('scores rise in a straight line between thresholds and never jump by a whole point for a small change', () => {
    const lev = (nd: number) => screenCompany(tiny(undefined, { '2025': { st_debt: nd, lt_debt: 0, cash: 0 } })).factors[6].score as number;
    let prev = lev(0);
    for (let nd = 25; nd <= 2500; nd += 25) {
      const s = lev(nd);
      expect(s).toBeLessThanOrEqual(prev + 1e-12);
      expect(prev - s).toBeLessThan(0.2);
      prev = s;
    }
  });

  it('gives companies with the same score the same place and skips the next place', () => {
    const peers = samplePeers();
    const twin = { ...peers[0], id: 'twin', name: 'Twin' };
    const rows = runScreen([peers[0], twin, peers[1]], { gate_hard: 0 });
    const ranks = rows.map((r) => r.rank);
    expect(ranks[0]).toBe(1);
    expect(ranks[1]).toBe(1);
    expect(ranks[2]).toBe(3);
    expect(rows.map((r) => r.tied)).toEqual([true, true, false]);
  });

  it('works out the accruals ratio as profit less operating cash flow over average assets', () => {
    const c = sampleCompany();
    const a = analyze(c);
    const i = a.years.length - 1;
    const ta = a.metrics.total_assets;
    const cfo = c.data[String(a.years[i])].cfo as number;
    near(a.metrics.accruals[i], ((a.metrics.net_income[i] as number) - cfo) / (((ta[i] as number) + (ta[i - 1] as number)) / 2));
    expect(METRIC_BY_KEY.accruals).toBeDefined();
  });

  it('scores accruals as a lower is better factor, the last of the twelve', () => {
    expect(GEM_FACTORS).toHaveLength(12);
    expect(GEM_FACTORS[11].calc).toBe('gf12_v');
    expect(GEM_FACTORS[11].dir).toBe('low');
  });

  it('shows no terminal value when the discount rate is closer to growth than the minimum gap, and lets the gap be edited', () => {
    const c = tiny({ v: { ...FULL, tg: 0.115 }, text: {} }); // 12% against 11.5%
    expect(val(c).values.tv).toBeNull();
    expect(val(c).values.ck_wacc_g).toBe(0);
    expect(val(c, { v_gap: 0.002 }).values.tv).not.toBeNull();
    expect(val(c, { v_gap: 0.002 }).values.ck_wacc_g).toBe(1);
    // exactly the minimum gap is allowed (12% against 11%)
    expect(val(tiny({ v: { ...FULL, tg: 0.11 }, text: {} })).values.tv).not.toBeNull();
  });
});
