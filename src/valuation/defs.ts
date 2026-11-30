import { type CExpr, C, F, M, NM, P, add, cmp, div, iff, ifnum, max, min, mul, num, pow, ref, sub, sum, tbl } from '../credit/calc';
import type { CalcFmt } from '../credit/format';
import { N_GOV, N_PROJ } from './inputs';

/**
 * Every valuation and screening figure, defined once. Same idea as the credit calculations: the tree is
 * evaluated in TypeScript for the screen and rendered as an Excel formula for the Valuation sheet, so the two
 * cannot drift apart (scripts/parity.sh proves it against LibreOffice).
 *
 * Reference names:  vi.<key> valuation input   p.<key> parameter   m.<key> metric, latest year   mp.<key> metric, prior year
 *                   f.<key> input line, latest year   a.<stat>.<metric> statistic of a metric over the last three years
 *                   (avg, min, pos = years above zero, n = years with a figure)   x.hasdata, x.nyears   c.<key> an EARLIER calc
 *
 * Order matters: a calc may only use c. references to calcs defined above it (a test enforces this).
 * The valuation date is the end of the latest year with data. Cash flows are discounted from year ends.
 */
export type VGroup =
  | 'Market value'
  | 'Discount rate'
  | 'Forecast cash flows'
  | 'Value'
  | 'Return on capital'
  | 'Checks'
  | 'Sensitivity'
  | 'Screen factors'
  | 'Screen gates'
  | 'Screen score';

export const V_CALC_GROUPS: VGroup[] = ['Market value', 'Discount rate', 'Forecast cash flows', 'Value', 'Return on capital', 'Checks', 'Sensitivity', 'Screen factors', 'Screen gates', 'Screen score'];

/** Where a calculation sits in an Excel grid (years across, or the sensitivity table). */
export interface GridPos {
  block: string;
  r: number;
  c: number;
}

export interface VCalcDef {
  key: string;
  label: string;
  group: VGroup;
  fmt: CalcFmt;
  expr: CExpr;
  desc: string;
  grid?: GridPos;
}

export interface GemFactor {
  /** Calculation holding the value. */
  calc: string;
  dir: 'high' | 'low';
  fmt: CalcFmt;
  /** Short name used in the ranking reasons. */
  short: string;
}

/** Order must match the rows of the `gem` parameter table. */
export const GEM_FACTORS: GemFactor[] = [
  { calc: 'gf1_v', dir: 'high', fmt: 'pct', short: 'free cash flow yield' },
  { calc: 'gf2_v', dir: 'high', fmt: 'pct', short: 'free cash flow margin' },
  { calc: 'gf3_v', dir: 'high', fmt: 'pct', short: 'share of years with positive free cash flow' },
  { calc: 'gf4_v', dir: 'high', fmt: 'pct', short: 'cash conversion' },
  { calc: 'gf5_v', dir: 'high', fmt: 'pct', short: 'return on invested capital' },
  { calc: 'gf6_v', dir: 'high', fmt: 'pct', short: 'revenue growth' },
  { calc: 'gf7_v', dir: 'low', fmt: 'x', short: 'net debt to EBITDA' },
  { calc: 'gf8_v', dir: 'high', fmt: 'x', short: 'interest cover' },
  { calc: 'gf9_v', dir: 'high', fmt: 'score', short: "Altman Z'' score" },
  { calc: 'gf10_v', dir: 'high', fmt: 'pct', short: 'DCF margin of safety' },
  { calc: 'gf11_v', dir: 'high', fmt: 'score', short: 'governance score' },
  { calc: 'gf12_v', dir: 'low', fmt: 'pct', short: 'accruals ratio' },
];

export const GATES: { calc: string; short: string }[] = [
  { calc: 'gt_hist', short: 'enough years of data' },
  { calc: 'gt_fcf', short: 'positive free cash flow after interest' },
  { calc: 'gt_ebitda', short: 'positive EBITDA' },
  { calc: 'gt_lev', short: 'net debt to EBITDA within the limit' },
  { calc: 'gt_icr', short: 'interest cover above the minimum' },
  { calc: 'gt_z', short: "Altman Z'' above the minimum" },
  { calc: 'gt_bal', short: 'balance sheet balances' },
];

/* ------------------------------- builders ------------------------------- */

export const VI = (key: string): CExpr => ref('vi.' + key);
export const MP = (key: string): CExpr => ref('mp.' + key);
/** Statistic of a metric over the last three years (see windowRange): avg, min, pos (years above zero) or n (years with a figure). */
export const A = (stat: 'avg' | 'min' | 'pos' | 'n', metric: string): CExpr => ref(`a.${stat}.${metric}`);
export const X = (name: 'hasdata' | 'nyears'): CExpr => ref('x.' + name);

const T = (table: string, col: string, idx: number): CExpr => tbl(table, col, num(idx));
const one = num(1);
const zero = num(0);
const hasData = X('hasdata');

export const V_CALCS: VCalcDef[] = [];
function def(key: string, label: string, group: VGroup, fmt: CalcFmt, expr: CExpr, desc: string, grid?: GridPos) {
  V_CALCS.push({ key, label, group, fmt, expr, desc, grid });
}

const yearsAll = Array.from({ length: N_PROJ + 1 }, (_, t) => t);
const yearsFwd = Array.from({ length: N_PROJ }, (_, t) => t + 1);
const at = (name: string, t: number): CExpr => C(`${name}_${t}`);

/** Define one calculation per forecast year. The block name is the row of the Excel grid. */
function series(name: string, label: string, fmt: CalcFmt, from: number, build: (t: number) => CExpr, desc: string, group: VGroup = 'Forecast cash flows') {
  for (let t = from; t <= N_PROJ; t++) def(`${name}_${t}`, `${label}, ${t === 0 ? 'latest year' : `year ${t}`}`, group, fmt, build(t), desc, { block: name, r: 0, c: t });
}

/* ------------------------------- market value ------------------------------ */

def('mkt_cap', 'Market value of equity', 'Market value', 'money', iff(cmp('>', mul(VI('price'), VI('shares')), zero), mul(VI('price'), VI('shares')), NM), 'Share price times shares in issue. n.m. until both are entered and positive.');
def('claims', 'Other claims on the business', 'Market value', 'money', ifnum(VI('other_claims'), VI('other_claims'), zero), 'The amount you entered, or 0 when blank.');
def('xassets', 'Non-operating assets', 'Market value', 'money', ifnum(VI('other_assets'), VI('other_assets'), zero), 'The amount you entered, or 0 when blank.');
def('ev_mkt', 'Enterprise value at market', 'Market value', 'money', sub(add(C('mkt_cap'), M('net_debt'), C('claims')), C('xassets')), 'Market value of equity plus net debt plus other claims less non-operating assets.');
def('pe', 'Price to earnings', 'Market value', 'x', iff(cmp('>', M('net_income'), zero), div(C('mkt_cap'), M('net_income')), NM), 'Market value over latest profit after tax. n.m. when profit is not positive.');
def('pb', 'Price to book', 'Market value', 'x', iff(cmp('>', F('equity'), zero), div(C('mkt_cap'), F('equity')), NM), 'Market value over latest equity. n.m. when equity is not positive.');
def('ev_ebitda_mkt', 'Enterprise value to EBITDA at market', 'Market value', 'x', iff(cmp('>', M('ebitda'), zero), div(C('ev_mkt'), M('ebitda')), NM), 'Enterprise value at market over latest EBITDA. n.m. when EBITDA is not positive.');
def('div_yield', 'Dividend yield', 'Market value', 'pct', div(F('dividends'), C('mkt_cap')), 'Dividends paid in the latest year over market value.');
def('fcf_yield', 'Free cash flow yield, latest year', 'Market value', 'pct', div(M('fcf_ai'), C('mkt_cap')), 'Free cash flow after interest in the latest year over market value of equity.');
def('fcf_yield_avg', 'Free cash flow yield, three year average', 'Market value', 'pct', div(A('avg', 'fcf_ai'), C('mkt_cap')), 'Average free cash flow after interest over the last three years, over market value of equity. Smooths a single year of heavy or light capex.');

/* ------------------------------- discount rate ----------------------------- */

def('ke', 'Cost of equity', 'Discount rate', 'pct2', add(VI('rf'), mul(VI('beta'), VI('erp')), ifnum(VI('csp'), VI('csp'), zero)), 'Risk-free rate plus beta times the equity risk premium plus any company or country premium. n.m. until the first three are entered.');
def('kd_at', 'Cost of borrowing after tax', 'Discount rate', 'pct2', mul(VI('kd'), sub(one, VI('tax'))), 'Pre-tax cost of borrowing times one less the tax rate.');
def('wacc_build', 'Discount rate built from its pieces', 'Discount rate', 'pct2', add(mul(sub(one, VI('wd')), C('ke')), mul(VI('wd'), C('kd_at'))), 'Equity share times cost of equity plus debt share times the after tax cost of borrowing.');
def('wacc', 'Discount rate used', 'Discount rate', 'pct2', ifnum(VI('wacc_in'), VI('wacc_in'), C('wacc_build')), 'The rate you typed in directly, or else the one built from its pieces.');

/* ----------------------------- forecast cash flows ------------------------- */

series('rev', 'Revenue', 'money', 0, (t) => (t === 0 ? F('revenue') : mul(at('rev', t - 1), add(one, VI(`g${t}`)))), 'Latest year as reported, then the year before times one plus the growth rate.');
series('ebit', 'EBIT', 'money', 0, (t) => (t === 0 ? M('ebit') : mul(at('rev', t), VI(`m${t}`))), 'Latest year as reported, then revenue times the EBIT margin.');
series('da', 'Depreciation and amortisation', 'money', 0, (t) => (t === 0 ? F('da') : mul(at('rev', t), VI('da_pct'))), 'Latest year as reported, then revenue times the depreciation percentage.');
series('ebitda', 'EBITDA', 'money', 0, (t) => (t === 0 ? M('ebitda') : add(at('ebit', t), at('da', t))), 'EBIT plus depreciation and amortisation.');
series('taxop', 'Tax on EBIT', 'money', 1, (t) => mul(max(zero, at('ebit', t)), VI('tax')), 'EBIT times the tax rate, and nothing when EBIT is negative (no tax credit is assumed).');
series('nopat', 'EBIT after tax', 'money', 1, (t) => sub(at('ebit', t), at('taxop', t)), 'EBIT less tax on EBIT.');
series('capex', 'Capital expenditure', 'money', 0, (t) => (t === 0 ? F('capex') : mul(at('rev', t), VI('capex_pct'))), 'Latest year as reported, then revenue times the capex percentage.');
series('dnwc', 'Increase in operating working capital', 'money', 1, (t) => mul(sub(at('rev', t), at('rev', t - 1)), VI('nwc_pct')), 'The change in revenue times the working capital percentage.');
series('fcff', 'Free cash flow to the firm', 'money', 1, (t) => sub(add(at('nopat', t), at('da', t)), add(at('capex', t), at('dnwc', t))), 'EBIT after tax plus depreciation, less capex and the increase in working capital. Cash available to lenders and shareholders together.');
series('df', 'Discount factor', 'score', 1, (t) => pow(add(one, C('wacc')), num(-t)), 'One over (one plus the discount rate) to the power of the year number. Cash flows are taken at year end.');
series('pv', 'Present value of free cash flow', 'money', 1, (t) => mul(at('fcff', t), at('df', t)), 'Free cash flow times the discount factor.');

/* ------------------------------------ value -------------------------------- */

def('sum_pv', 'Present value of the forecast years', 'Value', 'money', sum(yearsFwd.map((t) => at('pv', t))), 'Sum of the five present values.');
const GAP = sub(P('v_gap'), num(0.000001));
def('tv', 'Terminal value at the end of year 5', 'Value', 'money', iff(cmp('>=', sub(C('wacc'), VI('tg')), GAP), div(mul(at('fcff', N_PROJ), add(one, VI('tg'))), sub(C('wacc'), VI('tg'))), NM), 'Year 5 free cash flow grown one year, over the discount rate less terminal growth. n.m. unless the discount rate is at least the minimum gap (Valuation parameters) above terminal growth, because the value is not reliable when the two are close.');
def('pv_tv', 'Present value of the terminal value', 'Value', 'money', mul(C('tv'), at('df', N_PROJ)), 'Terminal value times the year 5 discount factor.');
def('ev', 'Enterprise value (DCF)', 'Value', 'money', add(C('sum_pv'), C('pv_tv')), 'Present value of the forecast years plus the present value of the terminal value.');
def('tv_share', 'Share of enterprise value from the terminal value', 'Value', 'pct', iff(cmp('>', C('ev'), zero), div(C('pv_tv'), C('ev')), NM), 'Present value of the terminal value over enterprise value. n.m. when enterprise value is not positive.');
def('eq_value', 'Equity value (DCF)', 'Value', 'money', add(sub(sub(C('ev'), M('net_debt')), C('claims')), C('xassets')), 'Enterprise value less net debt and other claims, plus non-operating assets. Net debt is from the latest year.');
def('per_share', 'Equity value per share (DCF)', 'Value', 'money', div(C('eq_value'), VI('shares')), 'Equity value over shares in issue. n.m. until shares are entered.');
def('mos', 'DCF equity value against market value', 'Value', 'pct', iff(cmp('>', C('mkt_cap'), zero), sub(div(C('eq_value'), C('mkt_cap')), one), NM), 'Equity value over market value, less one. Positive means the DCF is above the market, which is only as good as the assumptions behind it.');
def('ev_ebitda_dcf', 'Enterprise value to EBITDA implied by the DCF', 'Value', 'x', iff(cmp('>', M('ebitda'), zero), div(C('ev'), M('ebitda')), NM), 'DCF enterprise value over latest EBITDA.');
def('tv_mult', 'Terminal value to year 5 EBITDA', 'Value', 'x', iff(cmp('>', at('ebitda', N_PROJ), zero), div(C('tv'), at('ebitda', N_PROJ)), NM), 'The exit multiple that the terminal growth assumption implies. Compare it with what similar companies trade at.');

/* ----------------------------- return on capital --------------------------- */

def('ic_avg', 'Average invested capital', 'Return on capital', 'money', ifnum(MP('invested_capital'), div(add(M('invested_capital'), MP('invested_capital')), num(2)), M('invested_capital')), 'Average of the latest and prior year invested capital, or the latest alone when there is no prior year.');
def('nopat_act', 'Latest EBIT after tax', 'Return on capital', 'money', mul(M('ebit'), sub(one, VI('tax'))), 'Latest EBIT times one less the tax rate you entered.');
def('roic_post', 'Return on invested capital, after tax', 'Return on capital', 'pct', iff(cmp('>', C('ic_avg'), zero), div(C('nopat_act'), C('ic_avg')), NM), 'Latest EBIT after tax over average invested capital. n.m. when invested capital is not positive.');
def('roic_spread', 'Return on invested capital less the discount rate', 'Return on capital', 'pct', sub(C('roic_post'), C('wacc')), 'Above zero the business earns more than its cost of capital, so growth adds value. Below zero, growth destroys it.');

/* ------------------------------------ checks ------------------------------- */

def('ck_wacc_g', 'Discount rate is clear of terminal growth', 'Checks', 'passfail', cmp('>=', sub(C('wacc'), VI('tg')), GAP), 'The discount rate must exceed terminal growth by at least the minimum gap in the Valuation parameters. Below that the terminal value is not reliable.');
def('ck_tg_rf', 'Terminal growth is at or below the risk-free rate', 'Checks', 'passfail', cmp('<=', VI('tg'), VI('rf')), 'A common sanity check: growth forever should not outrun the risk-free rate in the same currency. Not tested when a discount rate is typed in without a risk-free rate.');
def('ck_tv_share', 'Terminal value is not too large a share of value', 'Checks', 'passfail', cmp('<=', C('tv_share'), P('v_tv_warn')), 'Tested against the share set in the Valuation parameters.');
def('ck_capex_da', 'Year 5 capex covers depreciation', 'Checks', 'passfail', cmp('>=', at('capex', N_PROJ), at('da', N_PROJ)), 'A business that lasts has to keep replacing its assets.');
def('ck_eq_pos', 'Equity value is positive', 'Checks', 'passfail', cmp('>', C('eq_value'), zero), 'A negative equity value means the forecast cash flows do not cover net debt.');
const CHECKS = ['ck_wacc_g', 'ck_tg_rf', 'ck_tv_share', 'ck_capex_da', 'ck_eq_pos'];
def('ck_fail', 'Checks breached', 'Checks', 'int', sum(CHECKS.map((k) => ifnum(C(k), sub(one, C(k)), zero))), 'Number of the checks above that are breached. A check that cannot be tested is not counted.');
export const V_CHECKS = CHECKS;

/* -------------------------------- sensitivity ------------------------------ */

const SENS = [0, 1, 2, 3, 4];
SENS.forEach((i) => def(`sw_${i}`, `Discount rate, grid row ${i + 1}`, 'Sensitivity', 'pct2', add(C('wacc'), mul(num(i - 2), P('v_sens_w'))), 'The base discount rate moved by whole steps (the step is in the Valuation parameters).'));
SENS.forEach((j) => def(`sg_${j}`, `Terminal growth, grid column ${j + 1}`, 'Sensitivity', 'pct2', add(VI('tg'), mul(num(j - 2), P('v_sens_g'))), 'The base terminal growth moved by whole steps (the step is in the Valuation parameters).'));
SENS.forEach((i) =>
  SENS.forEach((j) => {
    const w = C(`sw_${i}`);
    const g = C(`sg_${j}`);
    const pvs = yearsFwd.map((t) => mul(at('fcff', t), pow(add(one, w), num(-t))));
    const tvPv = mul(div(mul(at('fcff', N_PROJ), add(one, g)), sub(w, g)), pow(add(one, w), num(-N_PROJ)));
    const ev = add(sum(pvs), tvPv);
    def(`se_${i}_${j}`, `Equity value, grid row ${i + 1} column ${j + 1}`, 'Sensitivity', 'money', iff(cmp('>=', sub(w, g), GAP), add(sub(sub(ev, M('net_debt')), C('claims')), C('xassets')), NM), 'Equity value at this discount rate and terminal growth. n.m. when the rate is less than the minimum gap above growth.', { block: 'sens_eq', r: i, c: j });
  }),
);
SENS.forEach((i) => SENS.forEach((j) => def(`sp_${i}_${j}`, `Equity value per share, grid row ${i + 1} column ${j + 1}`, 'Sensitivity', 'money', div(C(`se_${i}_${j}`), VI('shares')), 'The equity value in the same cell of the grid above, over shares in issue.', { block: 'sens_ps', r: i, c: j })));

/* ------------------------------- screen factors ---------------------------- */

for (let n = 1; n <= N_GOV; n++) def(`gv${n}_e`, `Governance factor ${n} score used`, 'Screen factors', 'score', ifnum(VI(`gv${n}`), VI(`gv${n}`), P('gem_qual_default')), 'The analyst score, or the neutral default when the factor has not been scored.');
def('gov_avg', 'Governance and management score', 'Screen factors', 'score', div(sum(Array.from({ length: N_GOV }, (_, i) => C(`gv${i + 1}_e`))), num(N_GOV)), 'Average of the governance factor scores used.');
def('gov_unscored', 'Governance factors not yet scored', 'Screen factors', 'int', sum(Array.from({ length: N_GOV }, (_, i) => ifnum(VI(`gv${i + 1}`), zero, one))), 'While this is above 0 the screen result is provisional.');
def('gw_sum', 'Sum of screen weights', 'Screen factors', 'int', sum(GEM_FACTORS.map((_, i) => T('gem', 'w', i + 1))), 'Weights are relative. Each factor counts for its weight divided by this total.');

const FACTOR_VALUES: [string, CExpr, string][] = [
  ['Free cash flow yield, three year average', C('fcf_yield_avg'), 'Average free cash flow after interest over market value. n.m. without a market value.'],
  ['Free cash flow after interest, % of revenue, three year average', A('avg', 'fcf_ai_margin'), 'Average of the yearly margins over the last three years.'],
  ['Share of years with positive free cash flow', div(A('pos', 'fcf_ai'), A('n', 'fcf_ai')), 'Years above zero over years with a figure, in the last three years.'],
  ['Cash conversion, three year average', A('avg', 'cfo_to_ebitda'), 'Average of operating cash flow over EBITDA across the last three years.'],
  ['Return on invested capital before tax, three year average', A('avg', 'roic_pre'), 'Average of the yearly figures over the last three years.'],
  ['Revenue growth, three year average', A('avg', 'revenue_growth'), 'Average of the yearly growth rates over the last three years. In naira terms, so it includes inflation.'],
  ['Net debt to EBITDA, latest year', M('net_debt_to_ebitda'), 'From the Analysis. n.m. when EBITDA is not positive.'],
  ['Interest cover (EBIT), latest year', M('interest_cover'), 'From the Analysis. n.m. when there are no finance costs.'],
  ["Altman Z'' score, latest year", M('altman_z'), 'From the Analysis.'],
  ['DCF equity value against market value', C('mos'), 'From the DCF. n.m. without a market value or a complete set of forecast inputs.'],
  ['Governance and management score', C('gov_avg'), 'Average analyst score, 1 to 5.'],
  ['Accruals ratio, three year average', A('avg', 'accruals'), 'Average of (profit after tax less operating cash flow) over average assets across the last three years. Lower is better: persistently high values mean profit is not turning into cash.'],
];
/** Smallest band width used in the score formulas, so two equal thresholds act as a step and never divide by zero. */
const FLOOR = num(0.000001);
/** Rises from 0 to 1 over the width w, reaching 1 at h and staying there. */
const up = (x: CExpr, h: CExpr, w: CExpr): CExpr => min(one, max(zero, add(one, div(sub(x, h), max(w, FLOOR)))));
/** Falls from 1 to 0 over the width w, starting from 1 at a. */
const down = (x: CExpr, a: CExpr, w: CExpr): CExpr => min(one, max(zero, sub(one, div(sub(x, a), max(w, FLOOR)))));

GEM_FACTORS.forEach((f, i) => {
  const n = i + 1;
  const [label, expr, desc] = FACTOR_VALUES[i];
  const x = C(f.calc);
  def(f.calc, `Factor ${n} value: ${label}`, 'Screen factors', f.fmt, expr, desc);
  // The four thresholds are read once into their own cells so that the score formula stays short.
  const [t1, t2, t3, t4] = ['t1', 't2', 't3', 't4'].map((t) => {
    def(`gf${n}_${t}`, `Factor ${n} threshold ${t}`, 'Screen factors', f.fmt, T('gem', t, n), 'The threshold from the Gem screen table.');
    return C(`gf${n}_${t}`);
  });
  // Each threshold earns a whole number of points and the score moves in a straight line between them. Beyond the
  // outer threshold it slides to 1 over one more band width (the width of the band next to it).
  const w1 = sub(t2, t1);
  const w2 = sub(t3, t2);
  const w3 = sub(t4, t3);
  const body = f.dir === 'high' ? add(one, up(x, t1, w1), up(x, t2, w1), up(x, t3, w2), up(x, t4, w3)) : add(one, down(x, t1, w1), down(x, t2, w2), down(x, t3, w3), down(x, t4, w3));
  def(`gf${n}_s`, `Factor ${n} score (1 to 5)`, 'Screen factors', 'score', ifnum(C(f.calc), body, T('gem', 'nm', n)), f.dir === 'high' ? 'Between 1 and 5. t1 to t4 earn 2, 3, 4 and 5 points, the score moves in a straight line between them, and below t1 it slides to 1 over one more band width. If the value is n.m. the n.m. score is used.' : 'Between 1 and 5. t1 to t4 earn 5, 4, 3 and 2 points, the score moves in a straight line between them, and above t4 it slides to 1 over one more band width. If the value is n.m. the n.m. score is used.');
  def(`gf${n}_p`, `Factor ${n} weighted points`, 'Screen factors', 'score', mul(div(T('gem', 'w', n), C('gw_sum')), C(`gf${n}_s`)), 'Score times weight share.');
});

/* -------------------------------- screen gates ----------------------------- */

def('gt_hist', 'Gate: enough years of data', 'Screen gates', 'passfail', cmp('>=', X('nyears'), P('gem_min_years')), 'Years with data against the minimum set in the Gem screen parameters.');
def('gt_fcf', 'Gate: positive free cash flow after interest', 'Screen gates', 'passfail', cmp('>=', A('pos', 'fcf_ai'), min(P('gate_fcf_years'), A('n', 'fcf_ai'))), 'Years above zero in the last three against the number required, and never more than the years that have a figure.');
def('gt_ebitda', 'Gate: EBITDA is positive', 'Screen gates', 'passfail', cmp('>', M('ebitda'), zero), 'Latest EBITDA above zero.');
def('gt_lev', 'Gate: net debt to EBITDA within the limit', 'Screen gates', 'passfail', cmp('<=', M('net_debt_to_ebitda'), P('gate_nd_ebitda')), 'Not tested when EBITDA is not positive, because the EBITDA gate already fails then.');
def('gt_icr', 'Gate: interest cover above the minimum', 'Screen gates', 'passfail', ifnum(M('interest_cover'), cmp('>=', M('interest_cover'), P('gate_icr')), one), 'A company with no finance costs passes.');
def('gt_z', "Gate: Altman Z'' above the minimum", 'Screen gates', 'passfail', cmp('>=', M('altman_z'), P('gate_z')), 'Latest score against the minimum.');
def('gt_bal', 'Gate: balance sheet balances', 'Screen gates', 'passfail', cmp('<=', M('balance_gap_pct'), P('gate_bal')), 'Latest gap as a share of assets against the maximum. A company whose statements do not balance has probably been entered wrongly.');
def('gates_failed', 'Gates failed', 'Screen gates', 'int', sum(GATES.map((g) => ifnum(C(g.calc), sub(one, C(g.calc)), zero))), 'Number of gates that fail. A gate that cannot be tested is not counted.');
def('gates_tested', 'Gates tested', 'Screen gates', 'int', sum(GATES.map((g) => ifnum(C(g.calc), one, zero))), 'Number of gates that could be tested.');

/* -------------------------------- screen score ----------------------------- */

def('gem_avg', 'Screen score (1 to 5)', 'Screen score', 'score', iff(hasData, sum(GEM_FACTORS.map((_, i) => C(`gf${i + 1}_p`))), NM), 'Sum of weighted points. n.m. when the company has no financial data.');
def('gem_score', 'Screen score (0 to 100)', 'Screen score', 'score', mul(div(sub(C('gem_avg'), one), num(4)), num(100)), 'The 1 to 5 score rescaled so that 1 is 0 and 5 is 100.');
def('gem_pass', 'Passes every gate', 'Screen score', 'yesno', ifnum(C('gem_avg'), mul(cmp('=', C('gates_failed'), zero), C('gt_hist')), NM), 'Yes when no gate fails and the company has enough years of data.');
def('prov_mkt', 'No market value for the cash flow yield', 'Screen score', 'int', ifnum(C('fcf_yield_avg'), zero, one), '1 when the free cash flow yield could not be worked out, so the neutral n.m. score was used.');
def('prov_dcf', 'No DCF comparison', 'Screen score', 'int', ifnum(C('mos'), zero, one), '1 when the DCF margin of safety could not be worked out, so the neutral n.m. score was used.');
def('prov_n', 'Provisional items', 'Screen score', 'int', add(C('prov_mkt'), C('prov_dcf'), C('gov_unscored')), 'Count of the inputs behind the score that are missing. While it is above 0 the score is provisional.');

export const V_CALC_BY_KEY: Record<string, VCalcDef> = Object.fromEntries(V_CALCS.map((c) => [c.key, c]));
