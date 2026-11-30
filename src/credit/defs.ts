import {
  type CExpr,
  NM,
  add,
  cmp,
  div,
  I,
  iff,
  ifnum,
  max,
  min,
  mul,
  num,
  P,
  pow,
  ref,
  sub,
  sum,
  tbl,
  C,
  F,
  K,
  M,
} from './calc';
import type { CalcFmt } from './format';

/**
 * Every credit figure, defined once. Order matters: a calc may only use `c.` references to
 * calcs defined above it (a test enforces this). Screen, Excel and docs are all generated from
 * this list.
 */
export type CalcGroup =
  | 'Quantitative scorecard'
  | 'Qualitative scorecard'
  | 'Rating'
  | 'Exposure and loss'
  | 'ECL schedule'
  | 'IFRS 9'
  | 'CBN checks'
  | 'Pricing'
  | 'Pro-forma tests'
  | 'Covenants'
  | 'Policy checks';

export const CALC_GROUPS: CalcGroup[] = [
  'Quantitative scorecard',
  'Qualitative scorecard',
  'Rating',
  'Exposure and loss',
  'ECL schedule',
  'IFRS 9',
  'CBN checks',
  'Pricing',
  'Pro-forma tests',
  'Covenants',
  'Policy checks',
];

export interface CalcDef {
  key: string;
  label: string;
  group: CalcGroup;
  fmt: CalcFmt;
  expr: CExpr;
  desc: string;
}

export interface ScoreFactor {
  metric: string;
  dir: 'high' | 'low';
  fmt: CalcFmt;
}

/** Order must match the rows of the `scorecard` parameter table. */
export const SCORE_FACTORS: ScoreFactor[] = [
  { metric: 'net_debt_to_ebitda', dir: 'low', fmt: 'x' },
  { metric: 'equity_ratio', dir: 'high', fmt: 'pct' },
  { metric: 'interest_cover', dir: 'high', fmt: 'x' },
  { metric: 'dscr', dir: 'high', fmt: 'x' },
  { metric: 'current_ratio', dir: 'high', fmt: 'x' },
  { metric: 'ebitda_margin', dir: 'high', fmt: 'pct' },
  { metric: 'roe', dir: 'high', fmt: 'pct' },
  { metric: 'cfo_to_ebitda', dir: 'high', fmt: 'pct' },
  { metric: 'altman_z', dir: 'high', fmt: 'score' },
];

export const N_QUAL = 8;
export const N_YEARS = 10;
export const N_COLLATERAL = 4;

const T = (table: string, col: string, idx: number | CExpr): CExpr => tbl(table, col, typeof idx === 'number' ? num(idx) : idx);
const hasData = ref('x.hasdata');
const one = num(1);
const zero = num(0);

const calcs: CalcDef[] = [];
const def = (key: string, label: string, group: CalcGroup, fmt: CalcFmt, expr: CExpr, desc: string) => {
  calcs.push({ key, label, group, fmt, expr, desc });
};

/* ---------------------------- quantitative scorecard ---------------------------- */

def('sc_wsum', 'Sum of scorecard weights', 'Quantitative scorecard', 'int', sum(SCORE_FACTORS.map((_, i) => T('scorecard', 'w', i + 1))), 'Weights are relative. Each factor counts for its weight divided by this total.');

SCORE_FACTORS.forEach((f, i) => {
  const n = i + 1;
  const v = `sc${n}_v`;
  const op = f.dir === 'high' ? '>=' : '<=';
  const band = add(one, ...['t1', 't2', 't3', 't4'].map((t) => cmp(op, C(v), T('scorecard', t, n))));
  def(v, `Factor ${n} value`, 'Quantitative scorecard', f.fmt, M(f.metric), 'Latest year value from the Analysis.');
  def(
    `sc${n}_s`,
    `Factor ${n} score (1 to 5)`,
    'Quantitative scorecard',
    'int',
    ifnum(C(v), band, T('scorecard', 'nm', n)),
    f.dir === 'high'
      ? 'Starts at 1 and adds 1 for each band threshold (t1 to t4) that the value reaches. If the value is n.m. the n.m. score is used.'
      : 'Starts at 1 and adds 1 for each band threshold (t1 to t4) that the value is at or below. If the value is n.m. the n.m. score is used.',
  );
  def(`sc${n}_p`, `Factor ${n} weighted points`, 'Quantitative scorecard', 'score', mul(div(T('scorecard', 'w', n), C('sc_wsum')), C(`sc${n}_s`)), 'Score times weight share.');
});

def('quant', 'Quantitative score (1 to 5)', 'Quantitative scorecard', 'score', iff(hasData, sum(SCORE_FACTORS.map((_, i) => C(`sc${i + 1}_p`))), NM), 'Sum of weighted points. n.m. when the company has no financial data.');

/* ----------------------------- qualitative scorecard ---------------------------- */

const qIdx = Array.from({ length: N_QUAL }, (_, i) => i + 1);
def('ql_wsum', 'Sum of qualitative weights', 'Qualitative scorecard', 'int', sum(qIdx.map((n) => T('qual', 'w', n))), 'Weights are relative.');
qIdx.forEach((n) => {
  def(`q${n}_e`, `Qualitative factor ${n} score used`, 'Qualitative scorecard', 'score', ifnum(I(`q${n}`), I(`q${n}`), P('qual_default')), 'The analyst score, or the neutral default when the factor has not been scored.');
  def(`q${n}_p`, `Qualitative factor ${n} weighted points`, 'Qualitative scorecard', 'score', mul(div(T('qual', 'w', n), C('ql_wsum')), C(`q${n}_e`)), 'Score times weight share.');
});
def('qual', 'Qualitative score (1 to 5)', 'Qualitative scorecard', 'score', sum(qIdx.map((n) => C(`q${n}_p`))), 'Sum of weighted points.');
def('q_unscored', 'Qualitative factors not yet scored', 'Qualitative scorecard', 'int', sum(qIdx.map((n) => ifnum(I(`q${n}`), zero, one))), 'While this is above 0 the rating is provisional.');

/* ---------------------------------- rating ---------------------------------- */

def('combined', 'Combined score (1 to 5)', 'Rating', 'score', ifnum(C('quant'), add(mul(P('w_quant'), C('quant')), mul(sub(one, P('w_quant')), C('qual'))), NM), 'Quantitative score weighted with the qualitative score. Higher is stronger.');
def(
  'grade_model',
  'Grade from score (1 to 9)',
  'Rating',
  'grade',
  ifnum(C('combined'), add(one, ...Array.from({ length: 8 }, (_, i) => cmp('<', C('combined'), T('grades', 'cut', i + 1)))), NM),
  '1 plus the number of grade cut-offs (grades 1 to 8) that the combined score falls below. Grade 1 is strongest.',
);
def('grade_ovr', 'Grade after analyst override', 'Rating', 'grade', ifnum(C('grade_model'), min(num(9), max(one, add(C('grade_model'), I('override')))), NM), 'Model grade moved by the override notches, kept between 1 and 9.');
def('is_default', 'In default', 'Rating', 'yesno', max(cmp('>=', I('dpd'), P('dpd_default')), I('default_flag')), 'Yes when days past due reach the default threshold or the analyst has flagged the borrower as unlikely to pay.');
def('grade', 'Final internal grade', 'Rating', 'grade', iff(C('is_default'), num(10), C('grade_ovr')), 'Grade 10 when in default, otherwise the grade after override.');
def('pd12', '12-month probability of default', 'Rating', 'pct2', ifnum(C('grade'), min(one, mul(T('grades', 'pd', C('grade')), P('pd_mult'))), NM), 'PD for the grade, multiplied by the macro multiplier and capped at 100%.');

/* ----------------------------- exposure and loss ---------------------------- */

def('undrawn', 'Undrawn commitment', 'Exposure and loss', 'money', max(zero, sub(I('f_amount'), I('f_funded'))), 'Limit less funded amount, never below zero.');
def('ccf', 'Credit conversion factor', 'Exposure and loss', 'pct', T('ftypes', 'ccf', I('f_type')), 'Share of the undrawn part expected to be drawn by the time of default, by facility type.');
def('ead', 'Exposure at default (EAD)', 'Exposure and loss', 'money', add(I('f_funded'), mul(C('ccf'), C('undrawn'))), 'Funded amount plus conversion factor times the undrawn part.');

for (let n = 1; n <= N_COLLATERAL; n++) {
  const type = I(`col${n}_type`);
  def(
    `col${n}_net`,
    `Collateral ${n} recoverable value`,
    'Exposure and loss',
    'money',
    iff(
      cmp('>=', type, one),
      mul(mul(I(`col${n}_value`), sub(one, T('collateral', 'hc', type))), mul(sub(one, P('rec_cost')), pow(add(one, I('f_rate')), mul(num(-1), T('collateral', 'yrs', type))))),
      zero,
    ),
    'Market value, less haircut, less recovery cost, discounted at the facility rate over the time to realise. Zero when no collateral is selected.',
  );
}
def('col_value', 'Collateral market value counted', 'Exposure and loss', 'money', sum(Array.from({ length: N_COLLATERAL }, (_, i) => iff(cmp('>=', I(`col${i + 1}_type`), one), I(`col${i + 1}_value`), zero))), 'Sum of the market values of the collateral slots that have a type selected.');
def('col_net', 'Total recoverable collateral value', 'Exposure and loss', 'money', sum(Array.from({ length: N_COLLATERAL }, (_, i) => C(`col${i + 1}_net`))), 'Sum of the recoverable values above.');
def('unsec', 'Unsecured part of exposure', 'Exposure and loss', 'money', max(zero, sub(C('ead'), C('col_net'))), 'EAD not covered by recoverable collateral.');
def('cover', 'Collateral cover after haircuts', 'Exposure and loss', 'pct', div(C('col_net'), C('ead')), 'Recoverable collateral as a share of EAD.');
def('lgd', 'Loss given default (LGD)', 'Exposure and loss', 'pct', max(P('lgd_floor'), div(mul(C('unsec'), P('unsecured_lgd')), C('ead'))), 'Unsecured part times the unsecured LGD, over EAD, never below the floor.');
def('el_rate', 'Expected loss rate (PD x LGD)', 'Exposure and loss', 'pct2', mul(C('pd12'), C('lgd')), 'Annual expected loss as a share of exposure.');
def('el12', '12-month expected loss', 'Exposure and loss', 'money', mul(C('el_rate'), C('ead')), 'PD times LGD times EAD.');

/* ------------------------------- ECL schedule ------------------------------- */

for (let t = 1; t <= N_YEARS; t++) {
  const surv = sub(one, C('pd12'));
  def(
    `e${t}_pd`,
    `Year ${t} marginal PD`,
    'ECL schedule',
    'pct2',
    t === 1 ? C('pd12') : sub(pow(surv, num(t - 1)), pow(surv, num(t))),
    'Probability of defaulting in this year given survival to its start, using a constant yearly default rate equal to the 12-month PD.',
  );
  def(
    `e${t}_ead`,
    `Year ${t} exposure`,
    'ECL schedule',
    'money',
    iff(cmp('<=', num(t), I('f_tenor')), iff(I('f_amort'), mul(C('ead'), sub(one, div(num(t - 1), I('f_tenor')))), C('ead')), zero),
    'Balance at the start of the year. Bullet stays at EAD until maturity. Amortising falls in equal steps. Zero after maturity.',
  );
  def(`e${t}_df`, `Year ${t} discount factor`, 'ECL schedule', 'score', pow(add(one, I('f_rate')), num(-(t - 0.5))), 'Mid-year discounting at the facility rate.');
  def(`e${t}_ecl`, `Year ${t} expected credit loss`, 'ECL schedule', 'money', mul(mul(mul(C(`e${t}_pd`), C('lgd')), C(`e${t}_ead`)), C(`e${t}_df`)), 'Marginal PD times LGD times exposure times discount factor.');
}
def('ecl12', '12-month ECL', 'ECL schedule', 'money', C('e1_ecl'), 'Year 1 expected credit loss.');
def('ecl_life', 'Lifetime ECL', 'ECL schedule', 'money', sum(Array.from({ length: N_YEARS }, (_, i) => C(`e${i + 1}_ecl`))), 'Sum of the yearly expected credit losses to maturity.');

/* ----------------------------------- IFRS 9 --------------------------------- */

def('sicr_dpd_f', 'Test: more than the Stage 2 days past due', 'IFRS 9', 'yesno', cmp('>', I('dpd'), P('sicr_dpd')), 'IFRS 9 presumption of a significant increase in credit risk.');
def('sicr_notch_f', 'Test: downgraded enough notches since origination', 'IFRS 9', 'yesno', ifnum(I('o_grade'), ifnum(C('grade_ovr'), cmp('>=', sub(C('grade_ovr'), I('o_grade')), P('sicr_notches')), zero), zero), 'Needs the grade at origination. No if it was not entered.');
def('sicr_abs_f', 'Test: grade at or worse than the Stage 2 grade', 'IFRS 9', 'yesno', ifnum(C('grade_ovr'), cmp('>=', C('grade_ovr'), P('sicr_grade')), zero), 'Absolute grade test.');
def('sicr', 'Significant increase in credit risk', 'IFRS 9', 'yesno', max(C('sicr_dpd_f'), C('sicr_notch_f'), C('sicr_abs_f')), 'Yes when any of the three tests is met.');
def('stage', 'IFRS 9 stage', 'IFRS 9', 'stage', iff(C('is_default'), num(3), iff(C('sicr'), num(2), one)), 'Stage 3 in default, Stage 2 on a significant increase in credit risk, otherwise Stage 1.');
def('ecl', 'IFRS 9 expected credit loss', 'IFRS 9', 'money', iff(cmp('>=', C('stage'), num(2)), C('ecl_life'), C('ecl12')), 'Stage 1 uses the 12-month ECL. Stages 2 and 3 use the lifetime ECL.');
def('ecl_rate', 'ECL as a share of EAD', 'IFRS 9', 'pct2', div(C('ecl'), C('ead')), 'Coverage ratio.');

/* --------------------------------- CBN checks -------------------------------- */

def('new_cbn', 'New facility counted for CBN limits', 'CBN checks', 'money', add(I('f_funded'), mul(P('cbn_obs'), C('undrawn'))), 'Funded amount plus 50% of the off-balance sheet (undrawn) part, as s. 3.02(b) requires.');
def('obligor', 'Total obligor exposure after this facility', 'CBN checks', 'money', add(I('b_existing'), C('new_cbn')), 'Existing exposure to the obligor and group plus the new facility.');
def('sol_limit', 'Single obligor limit', 'CBN checks', 'money', iff(cmp('>', I('b_sf'), zero), mul(P('cbn_sol'), I('b_sf')), NM), 'Limit share times shareholders funds. n.m. until shareholders funds are entered.');
def('sol_use', 'Use of single obligor limit', 'CBN checks', 'pct', div(C('obligor'), C('sol_limit')), 'Total obligor exposure over the limit.');
def('sol_room', 'Room under the single obligor limit', 'CBN checks', 'money', sub(C('sol_limit'), C('obligor')), 'Negative means the limit is breached by this amount.');
def('sol_pass', 'Within single obligor limit', 'CBN checks', 'passfail', ifnum(C('sol_limit'), cmp('<=', C('obligor'), C('sol_limit')), NM), 'Pass when the total is at or under the limit.');
def('large_exp', 'Large exposure (at or above threshold)', 'CBN checks', 'yesno', iff(cmp('>', I('b_sf'), zero), cmp('>=', C('obligor'), mul(P('cbn_large'), I('b_sf'))), NM), 'Large exposures are reported and capped in aggregate at 8 times shareholders funds.');
def('sector_exp', 'Sector exposure after this facility', 'CBN checks', 'money', add(I('b_sector'), C('new_cbn')), 'Existing sector exposure plus the new facility.');
def('sector_share', 'Sector share of the loan book', 'CBN checks', 'pct', div(C('sector_exp'), add(I('b_portfolio'), C('new_cbn'))), 'Sector exposure over the whole loan book including this facility.');
def('sector_hit', 'Sector above the risk weight trigger', 'CBN checks', 'yesno', ifnum(C('sector_share'), cmp('>', C('sector_share'), P('cbn_sector')), zero), 'Above the trigger the CBN risk weight on the whole sector portfolio rises.');
def('tin_pass', 'Valid TIN on file', 'CBN checks', 'passfail', cmp('=', I('tin'), one), 'No lending to a corporate without a TIN.');
def(
  'cbn_class',
  'CBN classification (1 performing to 5 lost)',
  'CBN checks',
  'class',
  max(iff(I('default_flag'), num(3), one), add(one, cmp('>', I('dpd'), P('cbn_wl_dpd')), cmp('>', I('dpd'), P('cbn_ns_dpd')), cmp('>', I('dpd'), P('cbn_dbt_dpd')), cmp('>', I('dpd'), P('cbn_lost_dpd')))),
  'By days past due: 1 performing, 2 watchlist, 3 sub-standard, 4 doubtful, 5 lost. A borrower flagged as unlikely to pay is at least sub-standard (analyst rule).',
);
def('cbn_rate', 'CBN provision rate for the class', 'CBN checks', 'pct', T('cbn_prov', 'rate', C('cbn_class')), 'From the CBN provision table.');
def('past_due_eff', 'Past due principal provided at 100%', 'CBN checks', 'money', iff(cmp('>=', C('cbn_class'), num(3)), min(I('past_due'), I('f_funded')), zero), 'Applies once the facility is non-performing.');
def('cbn_prov_funded', 'CBN provision on the funded balance', 'CBN checks', 'money', add(C('past_due_eff'), mul(sub(I('f_funded'), C('past_due_eff')), C('cbn_rate'))), 'Past due principal at 100% plus the class rate on the rest.');
def('cbn_prov_obs', 'CBN general provision on off-balance sheet part', 'CBN checks', 'money', mul(mul(C('undrawn'), P('cbn_cev')), P('cbn_obs_prov')), 'Undrawn part times the credit conversion factor times the general provision rate.');
def('cbn_prov', 'CBN prudential provision', 'CBN checks', 'money', add(C('cbn_prov_funded'), C('cbn_prov_obs')), 'Total prudential provision under the 2019 guidelines.');
def('rrr', 'Regulatory risk reserve transfer', 'CBN checks', 'money', max(zero, sub(C('cbn_prov'), C('ecl'))), 'When the prudential provision exceeds the IFRS 9 ECL, the difference is moved from general reserve to a non-distributable regulatory risk reserve (s. 6.06).');

/* ---------------------------------- pricing --------------------------------- */

def('rw_eff', 'Risk weight used', 'Pricing', 'pct', iff(C('sector_hit'), max(P('rw'), P('cbn_sector_rw')), P('rw')), 'The higher CBN sector risk weight when the sector trigger is hit.');
def('k', 'Capital held per unit of exposure', 'Pricing', 'pct2', mul(P('cap_ratio'), C('rw_eff')), 'Capital ratio times risk weight.');
def('cof_ind', 'Macro indicator chosen for the cost of funds', 'Pricing', 'pct2', iff(cmp('=', P('cof_src'), num(2)), K('tbill_364'), K('mpr')), 'The Monetary Policy Rate or the 364-day Treasury bill yield from the Macro tab, as chosen in the parameters. n.m. until a value is entered.');
def('cof_eff', 'Cost of funds used', 'Pricing', 'pct2', max(zero, add(iff(cmp('=', P('cof_link'), one), ifnum(C('cof_ind'), add(C('cof_ind'), P('cof_spread')), P('cof')), P('cof')), P('cof_shift'))), 'The macro indicator plus the spread when the link is on and the indicator has a value, otherwise the cost of funds parameter. The scenario or what-if change is then added. Never below zero.');
def('min_rate', 'Minimum rate to meet the return target', 'Pricing', 'pct2', iff(C('is_default'), NM, add(C('cof_eff'), C('el_rate'), P('opex'), mul(C('k'), sub(P('roe_target'), C('cof_eff'))))), 'Cost of funds + expected loss + operating cost + capital held x (target return less cost of funds).');
def('raroc', 'RAROC at the proposed rate', 'Pricing', 'pct', iff(C('is_default'), NM, div(sub(sub(sub(I('f_rate'), mul(C('cof_eff'), sub(one, C('k')))), P('opex')), C('el_rate')), C('k'))), 'Risk adjusted return on capital: (rate less funding cost on the borrowed part, operating cost and expected loss) over capital held.');
def('rate_gap', 'Proposed rate less minimum rate', 'Pricing', 'pct2', sub(I('f_rate'), C('min_rate')), 'Positive means the proposed rate clears the target.');

/* ------------------------------- pro-forma tests ----------------------------- */

def('cur_lev', 'Net debt to EBITDA, latest year', 'Pro-forma tests', 'x', M('net_debt_to_ebitda'), 'Before the facility.');
def('cur_icr', 'Interest cover (EBIT), latest year', 'Pro-forma tests', 'x', M('interest_cover'), 'Before the facility.');
def('cur_dscr', 'DSCR (EBITDA basis), latest year', 'Pro-forma tests', 'x', M('dscr'), 'Before the facility.');
def('cur_tnw', 'Tangible net worth, latest year', 'Pro-forma tests', 'money', M('tnw'), 'Before the facility.');
def('new_debt', 'Net new borrowings from this facility', 'Pro-forma tests', 'money', max(zero, sub(C('ead'), I('f_refinanced'))), 'EAD less the part that refinances existing debt. Contingent items count in full, which is conservative.');
def('pf_net_debt', 'Pro-forma net debt', 'Pro-forma tests', 'money', add(M('net_debt'), C('new_debt')), 'Latest net debt plus net new borrowings. Cash proceeds are assumed spent.');
def('pf_lev', 'Pro-forma net debt to EBITDA', 'Pro-forma tests', 'x', iff(cmp('>', M('ebitda'), zero), div(C('pf_net_debt'), M('ebitda')), NM), 'On latest year EBITDA. n.m. when EBITDA is not positive.');
def('pf_interest_add', 'Extra yearly interest', 'Pro-forma tests', 'money', mul(C('new_debt'), I('f_rate')), 'Net new borrowings times the proposed rate.');
def('pf_int_cover', 'Pro-forma interest cover (EBIT)', 'Pro-forma tests', 'x', iff(cmp('>', add(F('finance_costs'), C('pf_interest_add')), zero), div(M('ebit'), add(F('finance_costs'), C('pf_interest_add'))), NM), 'Latest EBIT over latest finance costs plus the extra interest.');
def('y1_prin_frac', 'Share of principal repaid in year 1', 'Pro-forma tests', 'pct', iff(I('f_amort'), div(one, I('f_tenor')), iff(cmp('<=', I('f_tenor'), one), one, zero)), 'Amortising repays equal steps. A bullet repays in year 1 only if the tenor is one year.');
def('pf_service_add', 'Extra yearly debt service', 'Pro-forma tests', 'money', mul(C('new_debt'), add(I('f_rate'), C('y1_prin_frac'))), 'Interest plus year 1 principal on the net new borrowings.');
def('pf_service', 'Pro-forma debt service', 'Pro-forma tests', 'money', add(F('finance_costs'), F('principal_repaid'), C('pf_service_add')), 'Latest finance costs and principal repaid, plus the extra service.');
def('pf_dscr', 'Pro-forma DSCR (EBITDA basis)', 'Pro-forma tests', 'x', iff(cmp('>', C('pf_service'), zero), div(M('ebitda'), C('pf_service')), NM), 'Latest EBITDA over pro-forma debt service.');

/* --------------------------------- covenants -------------------------------- */

def('cov_lev', 'Suggested maximum net debt to EBITDA', 'Covenants', 'x', mul(max(C('pf_lev'), P('cov_lev_floor')), add(one, P('cov_headroom'))), 'Pro-forma figure (not below the floor) with headroom added.');
def('cov_lev_room', 'EBITDA could fall by this much before breach', 'Covenants', 'pct', sub(one, div(max(C('pf_lev'), zero), C('cov_lev'))), 'Leverage covenant headroom expressed as a fall in EBITDA.');
def('cov_icr', 'Suggested minimum interest cover', 'Covenants', 'x', max(P('cov_icr_floor'), mul(C('pf_int_cover'), sub(one, P('cov_headroom')))), 'Pro-forma figure less headroom, not below the floor.');
def('cov_icr_room', 'EBIT could fall by this much before breach', 'Covenants', 'pct', sub(one, div(C('cov_icr'), C('pf_int_cover'))), 'Interest cover covenant headroom expressed as a fall in EBIT.');
def('cov_dscr', 'Suggested minimum DSCR', 'Covenants', 'x', max(P('cov_dscr_floor'), mul(C('pf_dscr'), sub(one, P('cov_headroom')))), 'Pro-forma figure less headroom, not below the floor.');
def('cov_dscr_room', 'EBITDA could fall by this much before breach', 'Covenants', 'pct', sub(one, div(C('cov_dscr'), C('pf_dscr'))), 'DSCR covenant headroom expressed as a fall in EBITDA.');
def('cov_tnw', 'Suggested minimum tangible net worth', 'Covenants', 'money', ifnum(M('tnw'), max(zero, mul(M('tnw'), sub(one, P('cov_headroom')))), NM), 'Latest tangible net worth less headroom.');

/* ------------------------------- policy checks ------------------------------ */

def('ck_sol', 'Single obligor limit', 'Policy checks', 'passfail', C('sol_pass'), 'CBN s. 3.02(a).');
def('ck_tin', 'TIN on file', 'Policy checks', 'passfail', C('tin_pass'), 'CBN s. 3.23.');
def('ck_sector', 'Sector below the risk weight trigger', 'Policy checks', 'passfail', sub(one, C('sector_hit')), 'CBN s. 3.03(g).');
def('ck_grade', 'Grade within policy', 'Policy checks', 'passfail', ifnum(C('grade'), cmp('<=', C('grade'), P('pol_max_grade')), NM), 'Bank policy.');
def('ck_lev', 'Pro-forma leverage within policy', 'Policy checks', 'passfail', iff(hasData, ifnum(C('pf_lev'), cmp('<=', C('pf_lev'), P('pol_max_lev')), zero), NM), 'Bank policy. EBITDA that is not positive fails.');
def('ck_icr', 'Pro-forma interest cover within policy', 'Policy checks', 'passfail', iff(hasData, ifnum(C('pf_int_cover'), cmp('>=', C('pf_int_cover'), P('pol_min_icr')), one), NM), 'Bank policy. Passes when there is no interest at all.');
def('ck_dscr', 'Pro-forma DSCR within policy', 'Policy checks', 'passfail', iff(hasData, ifnum(C('pf_dscr'), cmp('>=', C('pf_dscr'), P('pol_min_dscr')), one), NM), 'Bank policy. Passes when there is no debt service at all.');
def('ck_raroc', 'RAROC at or above target', 'Policy checks', 'passfail', ifnum(C('raroc'), cmp('>=', C('raroc'), P('roe_target')), NM), 'Bank policy.');
def(
  'ck_fail',
  'Number of failed checks',
  'Policy checks',
  'int',
  sum(['ck_sol', 'ck_tin', 'ck_sector', 'ck_grade', 'ck_lev', 'ck_icr', 'ck_dscr', 'ck_raroc'].map((k) => ifnum(C(k), sub(one, C(k)), zero))),
  'Checks that could not be tested (n.m.) are not counted.',
);

export const CALCS: CalcDef[] = calcs;
export const CALC_BY_KEY: Record<string, CalcDef> = Object.fromEntries(calcs.map((c) => [c.key, c]));
