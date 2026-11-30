/**
 * Developer utility: writes the sample company workbook and the engine's expected
 * values to a folder, so an independent spreadsheet engine (LibreOffice) can
 * recalculate the formulas and be compared with the TypeScript results.
 *
 * Usage: npx tsx scripts/exportSample.ts <outputDir> [normal|edge|stage3|revolver|nodata|macro|valpartial|valwacc|partialyear|cashquality|interim]
 */
import { FIELDS } from '../src/engine/fields';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyze } from '../src/engine/analyze';
import { emptyCompany } from '../src/engine/company';
import { sampleCompany, samplePeers } from '../src/engine/sample';
import { runCredit } from '../src/credit/run';
import { runValuation } from '../src/valuation/run';
import { valuationLayout } from '../src/io/valuationLayout';
import { macroValues, type MacroState } from '../src/macro/indicators';
import { macroLayout } from '../src/io/macroLayout';
import { scenarioCreditLayout, scenarioLayout } from '../src/io/scenarioLayout';
import { runScenarios } from '../src/scenario/run';
import { SUMMARY, summaryValue } from '../src/scenario/summary';
import { allEffective } from '../src/macro/indicators';
import type { ParamOverrides } from '../src/credit/params';
import { creditLayout } from '../src/io/creditLayout';
import { buildWorkbook, workbookToBytes } from '../src/io/excelExport';
import { analysisLayout } from '../src/io/layout';
import { flagsLayout } from '../src/io/layout';

const out = process.argv[2];
if (!out) {
  console.error('Usage: npx tsx scripts/exportSample.ts <outputDir> [normal|edge|stage3|revolver|nodata|macro|valpartial|valwacc|partialyear|cashquality|interim]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const variant = process.argv[3] ?? 'normal';
let company = sampleCompany();
let overrides: ParamOverrides = {};
let macro: MacroState = {};
const EXPOSURE = { fx_cost: 0.4, fx_rev: 0.1, fx_debt: 0.3, float: 0.5 };
const withCredit = (v: Record<string, number>) => ({ ...company, credit: { v: { ...company.credit!.v, ...v }, reason: '' } });
if (variant === 'macro') {
  // Macro link on (cost of funds follows the T-bill yield plus a spread), exposures entered, edited downside shocks,
  // one manual value that beats a live one, and a live-only value.
  company = { ...company, exposure: { v: EXPOSURE } };
  overrides = { cof_link: 1, cof_src: 2, cof_spread: 0.015, cof_shift: 0.005, 'scn.1.down': 0.45, 'scn.2.down': 0.06, 'scn.3.up': 0.08, 'scn.6.down': 0.8 };
  macro = {
    tbill_364: { manual: { value: 0.185, asOf: '2026-11-03', source: 'Hand entered for the parity test' } },
    mpr: { manual: { value: 0.27, asOf: '2026-09-22', source: 'Hand entered for the parity test' }, live: { value: 0.3, asOf: '2026-11-01', source: 'Live test value', fetchedAt: '2026-11-10T08:00:00Z' } },
    brent: { live: { value: 80.5, asOf: '2026-11-09', source: 'Live test value', fetchedAt: '2026-11-10T08:00:00Z' } },
  };
} else if (variant === 'stage3') {
  // 120 days past due: default, Stage 3, CBN sub-standard, no collateral, origination grade entered.
  company = withCredit({ dpd: 120, past_due: 1000, col1_type: 0, col2_type: 0, o_grade: 4 });
} else if (variant === 'revolver') {
  // Undrawn revolver, bullet over 3 years, partly refinancing, override, limit and sector breaches, unscored factors,
  // no TIN, and edited parameters.
  company = withCredit({ f_type: 2, f_amount: 10000, f_funded: 4000, f_refinanced: 2000, f_tenor: 3, f_amort: 0, f_rate: 0.28, override: 2, b_existing: 75000, b_sector: 400000, tin: 0, dpd: 45, col1_type: 3, col1_value: 2500, col3_type: 1, col3_value: 500 });
  delete company.credit!.v.q3;
  delete company.credit!.v.q6;
  overrides = { pd_mult: 1.5, cof: 0.18, w_quant: 0.6, 'grades.6.pd': 0.06, 'scorecard.1.t2': 2.2, 'collateral.3.hc': 0.25 };
} else if (variant === 'valpartial') {
  // Valuation inputs partly blank so n.m. has to flow: no share price, one growth rate missing, no company premium,
  // two governance factors unscored. Edited screen and valuation parameters, including gates that are not hard.
  const { price: _p, g3: _g, csp: _c, gv2: _g2, gv4: _g4, ...kept } = company.valuation!.v;
  void [_p, _g, _c, _g2, _g4];
  company = { ...company, valuation: { v: kept, text: { rf_source: 'Hand entered for the parity test' } } };
  overrides = { 'gem.1.w': 25, 'gem.7.t2': 2, 'gem.2.nm': 2, gate_icr: 2, gate_hard: 0, gate_fcf_years: 1, v_sens_w: 0.02, v_sens_g: 0.01, v_tv_warn: 0.5, gem_qual_default: 4, gem_min_years: 3 };
} else if (variant === 'valwacc') {
  // A net cash, cash generating company with a discount rate typed in directly (no risk-free rate), other claims and
  // non-operating assets, and a terminal growth rate that is too close to the discount rate for the checks.
  company = {
    ...samplePeers()[0],
    valuation: {
      v: {
        price: 62, shares: 1900, g1: 0.16, g2: 0.14, g3: 0.12, g4: 0.1, g5: 0.09, m1: 0.27, m2: 0.27, m3: 0.28, m4: 0.28, m5: 0.28,
        tax: 0.3, da_pct: 0.05, capex_pct: 0.04, nwc_pct: 0.1, tg: 0.13, wacc_in: 0.14, other_claims: 3500, other_assets: 12000, gv1: 4, gv2: 5, gv3: 4, gv4: 4,
      },
      text: {},
    },
  };
} else if (variant === 'nodata') {
  company = { ...emptyCompany('No data Ltd'), credit: { v: { f_amount: 1000, f_funded: 1000, f_rate: 0.3, f_tenor: 2 }, reason: '' } };
}
if (variant === 'edge') {
  // Stress the blank / n.m. semantics: partial first year, empty last year,
  // missing reported profit, negative equity, zero denominators.
  company = {
    ...company,
    years: [2021, 2022, 2023, 2024, 2025, 2026],
    data: {
      '2021': { revenue: 40000, cogs: 28000 }, // partial year
      '2022': { ...company.data['2022'] },
      '2023': { ...company.data['2023'], equity: -500, retained: -3000 }, // negative equity, deliberately unbalanced
      '2024': (() => {
        const { ni_reported: _drop, ...rest } = company.data['2024'];
        void _drop;
        return { ...rest, finance_costs: 0, principal_repaid: 0 }; // zero debt service
      })(),
      '2025': { ...company.data['2025'], da: 0, inventory: 0 },
      '2026': {}, // empty year
    },
  };
}
if (variant === 'partialyear') {
  // Found on real data (Meyer Plc, December 2025): a last year with a balance sheet and some cash flow lines but no
  // income statement lines. Revenue-dependent profit figures must be n.m. here, in the app and in the workbook alike.
  const last = String(company.years[company.years.length - 1]);
  const keep = { ...company.data[last] };
  for (const k of ['revenue', 'cogs', 'opex', 'other_op_income', 'tax', 'ni_reported']) delete keep[k];
  keep.finance_income = 345300;
  keep.finance_costs = 171;
  company = { ...company, data: { ...company.data, [last]: keep } };
}
if (variant === 'cashquality') {
  // Cash held with related parties or non-banks (new in the Meyer Plc follow-up): over half in the last year (flag), under half
  // before it, blank earlier, plus finance income above half of profit before tax in the last year (flag).
  const ys = company.years;
  const lastY = String(ys[ys.length - 1]);
  const prevY = String(ys[ys.length - 2]);
  const dl = { ...company.data[lastY] };
  dl.cash_related = Math.round((dl.cash ?? 0) * 0.8);
  dl.finance_income = 30000;
  const dp = { ...company.data[prevY] };
  dp.cash_related = Math.round((dp.cash ?? 0) * 0.3);
  company = { ...company, data: { ...company.data, [lastY]: dl, [prevY]: dp } };
}
if (variant === 'interim') {
  // Nine months in the last year (new in the Meyer Plc follow-up). The workbook is written annualised, so it must recalculate to
  // exactly what the app shows for the same company.
  const lastY = String(company.years[company.years.length - 1]);
  const row = { ...company.data[lastY] };
  for (const f of FIELDS) if (f.flow && typeof row[f.key] === 'number') row[f.key] = Math.round(row[f.key] * 0.75);
  company = { ...company, data: { ...company.data, [lastY]: row }, months: { [lastY]: 9 } };
}
if (variant !== 'macro') company = { ...company, exposure: { v: EXPOSURE } };
const analysis = analyze(company);
const credit = runCredit(company, analysis, overrides, macroValues(macro));
const runs = runScenarios(company, analysis, overrides, macro);
const valuation = runValuation(company, analysis, overrides);
const sl = scenarioLayout();
const scl = scenarioCreditLayout();
const bytes = await workbookToBytes(await buildWorkbook(company, overrides, macro));
writeFileSync(join(out, 'sample.xlsx'), Buffer.from(bytes));
writeFileSync(
  join(out, 'expected.json'),
  JSON.stringify(
    {
      years: company.years,
      metrics: analysis.metrics,
      flags: analysis.flags,
      analysisRows: analysisLayout().rows,
      flagRows: flagsLayout().rows,
      credit: { year: credit.year, values: credit.values, calcRows: creditLayout().calcRows },
      valuation: { year: valuation.year, values: valuation.values, cells: valuationLayout().cells },
      macro: { rows: macroLayout().rows, values: Object.fromEntries(allEffective(macro, '2026-11-10').map((e) => [e.key, { value: e.value, mode: e.mode }])) },
      scenarios: {
        yearIndex: runs[0].yearIndex,
        stressRows: sl.stressRows,
        fieldRows: sl.fieldRows,
        metricRows: sl.metricRows,
        summaryRows: sl.summaryRows,
        creditRows: scl.calcRows,
        summary: SUMMARY.map((r) => ({ key: r.key, values: runs.map((x) => summaryValue(r, x)) })),
        runs: runs.map((r) => ({
          id: r.id,
          values: r.values,
          fields: r.yearIndex >= 0 ? r.stressed.data[String(r.stressed.years[r.yearIndex])] : {},
          metrics: Object.fromEntries(Object.entries(r.analysis.metrics).map(([k, v]) => [k, r.yearIndex >= 0 ? v[r.yearIndex] : null])),
          credit: r.credit.values,
        })),
      },
    },
    null,
    2,
  ),
);
console.log('wrote', join(out, 'sample.xlsx'));
