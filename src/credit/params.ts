import type { ParamFmt } from './format';

/**
 * Credit parameters. Every number the credit module uses that is not an input about the borrower.
 *
 * Each parameter says where it comes from:
 *   cbn         a rule in a CBN document (document, section and date given). Verify against the
 *               original before regulatory reporting.
 *   ifrs        a rule of IFRS 9.
 *   assumption  an illustrative starting value chosen by the author of this app. NOT calibrated to
 *               any bank's loss history. Replace with your own before relying on the output.
 *
 * The analyst can edit any value in the app. Only edits are stored (as an override map), so an
 * improved default in a later version reaches everything that has not been edited.
 */
export type Basis = 'cbn' | 'ifrs' | 'assumption';

export const BASIS_LABEL: Record<Basis, string> = {
  cbn: 'CBN rule',
  ifrs: 'IFRS 9 rule',
  assumption: 'Analyst assumption (illustrative)',
};

export const CBN_2019 = 'CBN Prudential Guidelines for Deposit Money Banks in Nigeria, August 2019, effective 1 January 2020';
export const CBN_CAP = 'CBN Guidelines on Regulatory Capital, September 2021';
const AS_CBN = '2019-08 (read 2026-11-08)';
const AS_CAP = '2021-09 (read 2026-11-08)';
const AS_ASSUME = 'Set 2026-11-09, review';
export const CBN_RW = 'CBN Guidance Notes on the Calculation of Capital Requirement for Credit Risk, Standardized Approach (file under /Out/2015/BSD/ at cbn.gov.ng)';
const AS_RW = '2015 file, read 2026-11-11';
const AS_P3 = 'Set 2026-11-11, review';
const AS_P5 = 'Set 2026-11-12, review';
const ASSUME = 'Illustrative starting value. Calibrate to your bank history.';

export interface ScalarDef {
  key: string;
  label: string;
  group: string;
  fmt: ParamFmt;
  value: number;
  basis: Basis;
  source: string;
  asOf: string;
  min?: number;
  max?: number;
}

export interface TableCol {
  key: string;
  label: string;
  fmt: ParamFmt;
  /** Limits for every cell in the column. Edits outside them are pulled back in. */
  min?: number;
  max?: number;
}

export interface TableRow {
  label: string;
  v: Record<string, number>;
  /** Overrides the table level provenance for this row. */
  basis?: Basis;
  source?: string;
}

export interface TableDef {
  key: string;
  title: string;
  group: string;
  note: string;
  cols: TableCol[];
  rows: TableRow[];
  basis: Basis;
  source: string;
  asOf: string;
}

export const PARAM_GROUPS = [
  'Scoring and rating',
  'Loss given default',
  'IFRS 9 staging',
  'Pricing and capital',
  'Covenants',
  'Bank policy tests',
  'CBN rules',
  'Macro links',
  'Scenarios',
  'Valuation',
  'Gem screen',
] as const;

/** The parameter groups shown on the Credit tab. The two Phase 5 groups are edited on the Valuation and Screener tabs. */
export const CREDIT_GROUPS = ['Scoring and rating', 'Loss given default', 'IFRS 9 staging', 'Pricing and capital', 'Covenants', 'Bank policy tests', 'CBN rules', 'Macro links', 'Scenarios'] as const;
export const VALUATION_GROUPS = ['Valuation'] as const;
export const SCREEN_GROUPS = ['Gem screen'] as const;

export const SCALARS: ScalarDef[] = [
  // Scoring and rating
  { key: 'w_quant', label: 'Weight of the quantitative score in the combined score', group: 'Scoring and rating', fmt: 'pct', value: 0.7, basis: 'assumption', source: 'Qualitative weight is one minus this. ' + ASSUME, asOf: AS_ASSUME, min: 0, max: 1 },
  { key: 'qual_default', label: 'Score used for a qualitative factor that has not been scored', group: 'Scoring and rating', fmt: 'score', value: 3, basis: 'assumption', source: 'Neutral midpoint on the 1 to 5 scale. The result is flagged provisional while any factor is unscored.', asOf: AS_ASSUME, min: 1, max: 5 },
  { key: 'pd_mult', label: 'PD macro multiplier', group: 'Scoring and rating', fmt: 'x', value: 1, basis: 'assumption', source: 'Scales every grade PD. 1.00x means no adjustment. The Scenarios tab scales it further for the downside and upside cases.', asOf: AS_ASSUME, min: 0, max: 10 },

  // Loss given default
  { key: 'unsecured_lgd', label: 'Loss given default on the unsecured part of an exposure', group: 'Loss given default', fmt: 'pct', value: 0.6, basis: 'assumption', source: ASSUME, asOf: AS_ASSUME, min: 0, max: 1 },
  { key: 'lgd_floor', label: 'Minimum loss given default (floor)', group: 'Loss given default', fmt: 'pct', value: 0.1, basis: 'assumption', source: 'Even a fully secured loan keeps some loss risk (legal cost, valuation error). ' + ASSUME, asOf: AS_ASSUME, min: 0, max: 1 },
  { key: 'rec_cost', label: 'Cost of recovering collateral (share of its realised value)', group: 'Loss given default', fmt: 'pct', value: 0.05, basis: 'assumption', source: ASSUME, asOf: AS_ASSUME, min: 0, max: 1 },

  // IFRS 9 staging
  { key: 'dpd_default', label: 'Days past due at which the borrower is treated as in default', group: 'IFRS 9 staging', fmt: 'days', value: 90, basis: 'ifrs', source: 'IFRS 9 paragraph B5.5.37: default no later than 90 days past due unless rebutted. CBN s. 6.01 also treats more than 90 days as non-performing.', asOf: '2018-01 (IFRS 9 effective)', min: 1 },
  { key: 'sicr_dpd', label: 'Days past due above which credit risk is treated as significantly increased (Stage 2)', group: 'IFRS 9 staging', fmt: 'days', value: 30, basis: 'ifrs', source: 'IFRS 9 paragraph 5.5.11: rebuttable presumption at more than 30 days past due.', asOf: '2018-01 (IFRS 9 effective)', min: 0 },
  { key: 'sicr_notches', label: 'Grade downgrade since origination that triggers Stage 2 (notches)', group: 'IFRS 9 staging', fmt: 'int', value: 3, basis: 'assumption', source: 'IFRS 9 requires a bank defined test. ' + ASSUME, asOf: AS_ASSUME, min: 1, max: 9 },
  { key: 'sicr_grade', label: 'Grade at or worse than which Stage 2 applies regardless of origination', group: 'IFRS 9 staging', fmt: 'int', value: 8, basis: 'assumption', source: ASSUME, asOf: AS_ASSUME, min: 1, max: 9 },

  // Pricing and capital
  { key: 'cof', label: 'Cost of funds (funds transfer price)', group: 'Pricing and capital', fmt: 'pct', value: 0.2, basis: 'assumption', source: 'Placeholder. Replace with your bank funds transfer price for the tenor and currency.', asOf: AS_ASSUME, min: 0, max: 1 },
  { key: 'opex', label: 'Operating cost of the facility (share of exposure per year)', group: 'Pricing and capital', fmt: 'pct2', value: 0.02, basis: 'assumption', source: ASSUME, asOf: AS_ASSUME, min: 0, max: 1 },
  { key: 'cap_ratio', label: 'Capital the bank holds per unit of risk-weighted exposure', group: 'Pricing and capital', fmt: 'pct', value: 0.16, basis: 'cbn', source: CBN_CAP + ': minimum 15% for international banks and D-SIBs (10% for national banks) plus 1% capital conservation buffer. Use your bank actual target.', asOf: AS_CAP, min: 0, max: 1 },
  { key: 'rw', label: 'Risk weight on this exposure', group: 'Pricing and capital', fmt: 'pct', value: 1, basis: 'cbn', source: CBN_RW + ', s. 3.6 and Table 4 (page 14): all corporate exposures are treated as unrated in the interim, and an unrated corporate carries 100%. Past due exposures (s. 3.10) carry 150% or 100% depending on provisions and are not modelled here. The 2015 file at the CBN site was read on 2026-11-11. Confirm that no later revision replaced it.', asOf: AS_RW, min: 0, max: 5 },
  { key: 'roe_target', label: 'Target return on equity (hurdle for RAROC)', group: 'Pricing and capital', fmt: 'pct', value: 0.25, basis: 'assumption', source: 'Set to your bank hurdle rate.', asOf: AS_ASSUME, min: 0, max: 2 },

  // Covenants
  { key: 'cov_headroom', label: 'Covenant headroom set against the pro-forma figure', group: 'Covenants', fmt: 'pct', value: 0.25, basis: 'assumption', source: ASSUME, asOf: AS_ASSUME, min: 0, max: 1 },
  { key: 'cov_lev_floor', label: 'Tightest net debt to EBITDA covenant considered', group: 'Covenants', fmt: 'x', value: 1, basis: 'assumption', source: ASSUME, asOf: AS_ASSUME, min: 0 },
  { key: 'cov_icr_floor', label: 'Lowest interest cover covenant considered', group: 'Covenants', fmt: 'x', value: 1.5, basis: 'assumption', source: ASSUME, asOf: AS_ASSUME, min: 0 },
  { key: 'cov_dscr_floor', label: 'Lowest DSCR covenant considered', group: 'Covenants', fmt: 'x', value: 1.1, basis: 'assumption', source: ASSUME, asOf: AS_ASSUME, min: 0 },

  // Bank policy tests
  { key: 'pol_max_grade', label: 'Worst grade the bank will approve', group: 'Bank policy tests', fmt: 'int', value: 7, basis: 'assumption', source: 'Bank policy. Replace with your credit policy.', asOf: AS_ASSUME, min: 1, max: 9 },
  { key: 'pol_max_lev', label: 'Highest pro-forma net debt to EBITDA', group: 'Bank policy tests', fmt: 'x', value: 4, basis: 'assumption', source: 'Bank policy. Replace with your credit policy.', asOf: AS_ASSUME, min: 0 },
  { key: 'pol_min_icr', label: 'Lowest pro-forma interest cover (EBIT)', group: 'Bank policy tests', fmt: 'x', value: 1.5, basis: 'assumption', source: 'Bank policy. Replace with your credit policy.', asOf: AS_ASSUME, min: 0 },
  { key: 'pol_min_dscr', label: 'Lowest pro-forma DSCR (EBITDA basis)', group: 'Bank policy tests', fmt: 'x', value: 1.2, basis: 'assumption', source: 'Bank policy. Replace with your credit policy.', asOf: AS_ASSUME, min: 0 },

  // CBN rules
  { key: 'cbn_sol', label: 'Single obligor limit (share of shareholders funds unimpaired by losses)', group: 'CBN rules', fmt: 'pct', value: 0.2, basis: 'cbn', source: CBN_2019 + ', s. 3.02(a). Applies to a single obligor or group.', asOf: AS_CBN, min: 0, max: 1 },
  { key: 'cbn_obs', label: 'Share of off-balance sheet engagements counted toward the limit', group: 'CBN rules', fmt: 'pct', value: 0.5, basis: 'cbn', source: CBN_2019 + ', s. 3.02(b).', asOf: AS_CBN, min: 0, max: 1 },
  { key: 'cbn_large', label: 'Large exposure threshold (share of shareholders funds)', group: 'CBN rules', fmt: 'pct', value: 0.1, basis: 'cbn', source: CBN_2019 + ', s. 3.02(d). Aggregate large exposures are limited to 8 times shareholders funds (s. 3.02(e)).', asOf: AS_CBN, min: 0, max: 1 },
  { key: 'cbn_sector', label: 'Sector share of the loan book above which the sector risk weight rises', group: 'CBN rules', fmt: 'pct', value: 0.3, basis: 'cbn', source: CBN_2019 + ', s. 3.03(g). This is a risk weight trigger, not a hard cap. Any hard sector cap is bank policy. Note that ' + CBN_RW + ', s. 3.11(d), sets a trigger of 20% of total credit facilities for one industry within a sector, also at 150%. Confirm which applies to your reporting.', asOf: AS_CBN, min: 0, max: 1 },
  { key: 'cbn_sector_rw', label: 'Risk weight applied to the sector portfolio once the trigger is hit', group: 'CBN rules', fmt: 'pct', value: 1.5, basis: 'cbn', source: CBN_2019 + ', s. 3.03(g).', asOf: AS_CBN, min: 0, max: 5 },
  { key: 'cbn_wl_dpd', label: 'Performing up to this many days past due', group: 'CBN rules', fmt: 'days', value: 30, basis: 'cbn', source: CBN_2019 + ', s. 6.01 (non-specialised loans). Watchlist is 31 to 90 days.', asOf: AS_CBN, min: 0 },
  { key: 'cbn_ns_dpd', label: 'Watchlist up to this many days past due (sub-standard follows)', group: 'CBN rules', fmt: 'days', value: 90, basis: 'cbn', source: CBN_2019 + ', s. 6.01. Sub-standard is 91 to 180 days.', asOf: AS_CBN, min: 0 },
  { key: 'cbn_dbt_dpd', label: 'Sub-standard up to this many days past due (doubtful follows)', group: 'CBN rules', fmt: 'days', value: 180, basis: 'cbn', source: CBN_2019 + ', s. 6.01. Doubtful is 181 to 360 days.', asOf: AS_CBN, min: 0 },
  { key: 'cbn_lost_dpd', label: 'Doubtful up to this many days past due (lost follows)', group: 'CBN rules', fmt: 'days', value: 360, basis: 'cbn', source: CBN_2019 + ', s. 6.01. Lost is more than 360 days.', asOf: AS_CBN, min: 0 },
  { key: 'cbn_cev', label: 'Credit conversion factor for off-balance sheet engagements (credit equivalent value)', group: 'CBN rules', fmt: 'pct', value: 0.5, basis: 'cbn', source: CBN_2019 + ', s. 6.13(f): 50% applied to all off-balance sheet categories.', asOf: AS_CBN, min: 0, max: 1 },
  { key: 'cbn_obs_prov', label: 'General provision on the credit equivalent of off-balance sheet engagements', group: 'CBN rules', fmt: 'pct', value: 0.02, basis: 'cbn', source: CBN_2019 + ', s. 6.13(e).', asOf: AS_CBN, min: 0, max: 1 },

  // Macro links
  { key: 'cof_link', label: 'Take the cost of funds from a macro indicator (1 yes, 0 no)', group: 'Macro links', fmt: 'int', value: 0, basis: 'assumption', source: 'When on and the indicator has a value on the Macro tab, the cost of funds is the indicator plus the spread below. Otherwise the cost of funds parameter is used. Off by default.', asOf: AS_P3, min: 0, max: 1 },
  { key: 'cof_src', label: 'Indicator used for the cost of funds (1 Monetary Policy Rate, 2 364-day Treasury bill yield)', group: 'Macro links', fmt: 'int', value: 1, basis: 'assumption', source: 'Choose the rate your funds transfer price follows most closely.', asOf: AS_P3, min: 1, max: 2 },
  { key: 'cof_spread', label: 'Spread added to the indicator to reach the cost of funds', group: 'Macro links', fmt: 'pct2', value: 0.02, basis: 'assumption', source: ASSUME, asOf: AS_P3, min: 0, max: 1 },
  { key: 'cof_shift', label: 'Change added to the cost of funds, in percentage points (scenarios set this, leave at 0 for the base case)', group: 'Macro links', fmt: 'pct2', value: 0, basis: 'assumption', source: 'A what-if on funding cost. The downside and upside scenarios apply their own change on top of this figure.', asOf: AS_P3, min: -1, max: 1 },

  // Valuation (Phase 5)
  { key: 'v_sens_w', label: 'Step between discount rates in the DCF sensitivity grid', group: 'Valuation', fmt: 'pct2', value: 0.01, basis: 'assumption', source: 'Only sets how far apart the rows of the grid are. The grid shows the base discount rate in the middle and two steps either side. ' + ASSUME, asOf: AS_P5, min: 0.0005, max: 0.1 },
  { key: 'v_sens_g', label: 'Step between terminal growth rates in the DCF sensitivity grid', group: 'Valuation', fmt: 'pct2', value: 0.005, basis: 'assumption', source: 'Only sets how far apart the columns of the grid are. ' + ASSUME, asOf: AS_P5, min: 0.0005, max: 0.05 },
  { key: 'v_tv_warn', label: 'Share of enterprise value from the terminal value above which the DCF is flagged', group: 'Valuation', fmt: 'pct', value: 0.75, basis: 'assumption', source: 'A common rule of thumb: when most of the value sits beyond the explicit forecast, the answer depends mainly on the discount rate and terminal growth. ' + ASSUME, asOf: AS_P5, min: 0.1, max: 1 },
  { key: 'v_gap', label: 'Smallest gap between the discount rate and terminal growth', group: 'Valuation', fmt: 'pct2', value: 0.01, basis: 'assumption', source: 'Below this gap the terminal value is not reliable, so the DCF shows n.m. rather than an inflated figure. ' + ASSUME, asOf: AS_P5, min: 0, max: 0.1 },

  // Gem screen (Phase 5)
  { key: 'gem_qual_default', label: 'Score used for a governance factor that has not been scored', group: 'Gem screen', fmt: 'score', value: 3, basis: 'assumption', source: 'Neutral midpoint on the 1 to 5 scale. The result is flagged provisional while any factor is unscored.', asOf: AS_P5, min: 1, max: 5 },
  { key: 'gem_min_years', label: 'Years of data needed before a company is ranked', group: 'Gem screen', fmt: 'int', value: 2, basis: 'assumption', source: 'Averages and trends from a single year are not reliable. ' + ASSUME, asOf: AS_P5, min: 1, max: 10 },
  { key: 'gate_hard', label: 'List a company that fails a gate below the ones that pass them all (1 yes, 0 no)', group: 'Gem screen', fmt: 'int', value: 1, basis: 'assumption', source: 'With 0 the gates are still shown but the ranking follows the score alone.', asOf: AS_P5, min: 0, max: 1 },
  { key: 'gate_fcf_years', label: 'Gate: years of positive free cash flow after interest needed, out of the last three', group: 'Gem screen', fmt: 'int', value: 2, basis: 'assumption', source: ASSUME, asOf: AS_P5, min: 0, max: 3 },
  { key: 'gate_nd_ebitda', label: 'Gate: highest net debt to EBITDA', group: 'Gem screen', fmt: 'x', value: 3.5, basis: 'assumption', source: 'Same level as the Net debt above 3.5x EBITDA red flag. A screening level, not bank policy.', asOf: AS_P5, min: 0 },
  { key: 'gate_icr', label: 'Gate: lowest interest cover (EBIT)', group: 'Gem screen', fmt: 'x', value: 1.5, basis: 'assumption', source: 'Same level as the EBIT interest cover red flag. A screening level, not bank policy.', asOf: AS_P5, min: 0 },
  { key: 'gate_z', label: "Gate: lowest Altman Z'' score", group: 'Gem screen', fmt: 'score', value: 1.1, basis: 'assumption', source: "Below 1.1 is the distress zone of the Z'' model. A screen, not a verdict.", asOf: AS_P5, min: -10, max: 20 },
  { key: 'gate_bal', label: 'Gate: highest balance sheet gap as a share of assets', group: 'Gem screen', fmt: 'pct2', value: 0.005, basis: 'assumption', source: 'Same level as the balance sheet red flag. A company whose statements do not balance has probably been entered wrongly, so it should not be ranked on those numbers.', asOf: AS_P5, min: 0, max: 0.2 },
];

/* --------------------------------- tables --------------------------------- */

export const TABLES: TableDef[] = [
  {
    key: 'grades',
    title: 'Internal grades: score cut-offs and 12-month probability of default',
    group: 'Scoring and rating',
    note: 'A combined score at or above the cut-off earns that grade (checked from grade 1 downwards). Grade 10 is default and is set by days past due or the default flag, not by score. PDs are illustrative, not calibrated.',
    basis: 'assumption',
    source: ASSUME,
    asOf: AS_ASSUME,
    cols: [
      { key: 'cut', label: 'Score cut-off', fmt: 'score' },
      { key: 'pd', label: '12-month PD', fmt: 'pct2' },
    ],
    rows: [
      { label: '1 Exceptional', v: { cut: 4.5, pd: 0.0025 } },
      { label: '2 Very strong', v: { cut: 4.0, pd: 0.005 } },
      { label: '3 Strong', v: { cut: 3.6, pd: 0.01 } },
      { label: '4 Good', v: { cut: 3.2, pd: 0.0175 } },
      { label: '5 Satisfactory', v: { cut: 2.8, pd: 0.03 } },
      { label: '6 Acceptable, watch', v: { cut: 2.4, pd: 0.05 } },
      { label: '7 Weak', v: { cut: 2.0, pd: 0.09 } },
      { label: '8 Poor', v: { cut: 1.6, pd: 0.16 } },
      { label: '9 Very poor', v: { cut: 0, pd: 0.3 } },
      { label: '10 Default', v: { cut: 0, pd: 1 } },
    ],
  },
  {
    key: 'ftypes',
    title: 'Credit conversion factor by facility type (share of the undrawn part expected to be drawn at default)',
    group: 'Loss given default',
    note: 'Basel style factors used as a starting point.',
    basis: 'assumption',
    source: ASSUME,
    asOf: AS_ASSUME,
    cols: [{ key: 'ccf', label: 'Conversion factor', fmt: 'pct' }],
    rows: [
      { label: 'Term loan', v: { ccf: 1 } },
      { label: 'Revolving credit or overdraft', v: { ccf: 0.75 } },
      { label: 'Trade finance (letters of credit, bills)', v: { ccf: 0.2 } },
      { label: 'Financial guarantee', v: { ccf: 1 } },
      { label: 'Performance bond', v: { ccf: 0.5 } },
    ],
  },
  {
    key: 'collateral',
    title: 'Collateral: haircut and time to realise',
    group: 'Loss given default',
    note: 'The haircut is taken off market value. Recovery is then reduced by the recovery cost and discounted at the facility rate over the time to realise. The CBN haircuts in s. 6.05 are set for facilities classified as lost. They are used here as the starting haircut for the loss estimate, which is an analyst choice. The other rows and all times to realise are assumptions.',
    basis: 'assumption',
    source: ASSUME,
    asOf: AS_ASSUME,
    cols: [
      { key: 'hc', label: 'Haircut', fmt: 'pct' },
      { key: 'yrs', label: 'Years to realise', fmt: 'years' },
    ],
    rows: [
      { label: 'Cash or lien over deposits', v: { hc: 0, yrs: 0.25 }, basis: 'cbn', source: CBN_2019 + ', s. 6.05(6): haircut for facilities classified as lost, cash and government securities 0%. Time to realise is an assumption.' },
      { label: 'Federal government securities', v: { hc: 0, yrs: 0.25 }, basis: 'cbn', source: CBN_2019 + ', s. 6.05(6): haircut for facilities classified as lost, cash and government securities 0%. Time to realise is an assumption.' },
      { label: 'Quoted shares or blue-chip guarantee', v: { hc: 0.2, yrs: 1 }, basis: 'cbn', source: CBN_2019 + ', s. 6.05(6): haircut for facilities classified as lost, quoted equities and blue-chip guarantees 20%. Time to realise is an assumption.' },
      { label: 'Residential mortgage', v: { hc: 0.5, yrs: 3 }, basis: 'cbn', source: CBN_2019 + ', s. 6.05(6): haircut for facilities classified as lost, residential and commercial mortgages 50%. Time to realise is an assumption.' },
      { label: 'Commercial or industrial property mortgage', v: { hc: 0.5, yrs: 3 }, basis: 'cbn', source: CBN_2019 + ', s. 6.05(6): haircut for facilities classified as lost, residential and commercial mortgages 50%. Time to realise is an assumption.' },
      { label: 'Debenture over fixed and floating assets', v: { hc: 0.6, yrs: 2 } },
      { label: 'Stock, receivables, plant and vehicles', v: { hc: 0.7, yrs: 1.5 } },
    ],
  },
  {
    key: 'scorecard',
    title: 'Quantitative scorecard: weights and score bands',
    group: 'Scoring and rating',
    note: 'Each factor is scored 1 to 5 from the latest year of the financials. For a higher-is-better factor the score is 1 plus the number of thresholds t1 to t4 the value reaches. For a lower-is-better factor it is 1 plus the number of thresholds the value is at or below. Keep t1 to t4 ascending. n.m. score is used when the metric is not meaningful (for example interest cover when there is no interest).',
    basis: 'assumption',
    source: ASSUME,
    asOf: AS_ASSUME,
    cols: [
      { key: 'w', label: 'Weight', fmt: 'int' },
      { key: 't1', label: 't1', fmt: 'score' },
      { key: 't2', label: 't2', fmt: 'score' },
      { key: 't3', label: 't3', fmt: 'score' },
      { key: 't4', label: 't4', fmt: 'score' },
      { key: 'nm', label: 'n.m. score', fmt: 'int' },
    ],
    rows: [
      { label: 'Net debt to EBITDA (lower is better)', v: { w: 15, t1: 1.5, t2: 2.5, t3: 3.5, t4: 5, nm: 1 } },
      { label: 'Equity to assets (higher is better)', v: { w: 8, t1: 0.1, t2: 0.2, t3: 0.3, t4: 0.45, nm: 1 } },
      { label: 'Interest cover, EBIT (higher is better)', v: { w: 15, t1: 1, t2: 1.5, t3: 2.5, t4: 4, nm: 5 } },
      { label: 'DSCR, EBITDA basis (higher is better)', v: { w: 15, t1: 1, t2: 1.2, t3: 1.5, t4: 2, nm: 5 } },
      { label: 'Current ratio (higher is better)', v: { w: 8, t1: 0.8, t2: 1, t3: 1.3, t4: 1.8, nm: 5 } },
      { label: 'EBITDA margin (higher is better)', v: { w: 10, t1: 0.05, t2: 0.1, t3: 0.18, t4: 0.28, nm: 1 } },
      { label: 'Return on equity (higher is better)', v: { w: 7, t1: 0, t2: 0.08, t3: 0.15, t4: 0.25, nm: 1 } },
      { label: 'Cash conversion, CFO / EBITDA (higher is better)', v: { w: 10, t1: 0.3, t2: 0.6, t3: 0.8, t4: 1, nm: 1 } },
      { label: "Altman Z'' score (higher is better)", v: { w: 12, t1: 1.1, t2: 1.8, t3: 2.6, t4: 4, nm: 1 } },
    ],
  },
  {
    key: 'qual',
    title: 'Qualitative scorecard: weights',
    group: 'Scoring and rating',
    note: 'Each factor is scored 1 (weak) to 5 (strong) by the analyst on the Credit tab. Weights are relative and need not add to 100.',
    basis: 'assumption',
    source: ASSUME,
    asOf: AS_ASSUME,
    cols: [{ key: 'w', label: 'Weight', fmt: 'int' }],
    rows: [
      { label: 'Management quality and succession', v: { w: 20 } },
      { label: 'Industry outlook and cyclicality', v: { w: 15 } },
      { label: 'Market position and competition', v: { w: 15 } },
      { label: 'Governance, audit quality and transparency', v: { w: 15 } },
      { label: 'Conduct on existing banking relationships', v: { w: 10 } },
      { label: 'Sponsor or group support', v: { w: 10 } },
      { label: 'FX, regulatory and operating exposure', v: { w: 10 } },
      { label: 'Customer and supplier concentration', v: { w: 5 } },
    ],
  },
  {
    key: 'cbn_prov',
    title: 'CBN prudential provision rates by classification (non-specialised loans)',
    group: 'CBN rules',
    note: 'Applied to the outstanding funded balance. The part of principal that is already past due is provided at 100% once the loan is non-performing. Collateral offsets that the guidelines allow are not modelled, so this is conservative.',
    basis: 'cbn',
    source: CBN_2019 + ', s. 6.02(c): performing 2%, watchlist 5%, sub-standard 20%, doubtful 50%, lost 100%',
    asOf: AS_CBN,
    cols: [{ key: 'rate', label: 'Provision rate', fmt: 'pct' }],
    rows: [
      { label: '1 Performing (general provision)', v: { rate: 0.02 } },
      { label: '2 Watchlist', v: { rate: 0.05 } },
      { label: '3 Sub-standard', v: { rate: 0.2 } },
      { label: '4 Doubtful', v: { rate: 0.5 } },
      { label: '5 Lost', v: { rate: 1 } },
    ],
  },
  {
    key: 'scn',
    title: 'Scenario shocks: base, downside and upside',
    group: 'Scenarios',
    note: 'Each column is one scenario, applied to the latest year of the company by the Scenarios tab. Positive depreciation means a weaker naira. Rate and cost of funds changes are in percentage points. The change in probabilities of default is relative: 50% means every PD rises by half. The base case is zero by default, so the other two columns show the move from today. The values are illustrative scenarios, not forecasts. Row order is part of the Excel layout, so rows are only ever added at the end.',
    basis: 'assumption',
    source: 'Illustrative stress sizes chosen by the author of this app. Set shocks that fit your own view of the economy and the borrower. They are not a forecast and not a CBN stress test.',
    asOf: AS_P3,
    cols: [
      { key: 'base', label: 'Base', fmt: 'pct', min: -0.9, max: 5 },
      { key: 'down', label: 'Downside', fmt: 'pct', min: -0.9, max: 5 },
      { key: 'up', label: 'Upside', fmt: 'pct', min: -0.9, max: 5 },
    ],
    rows: [
      { label: 'Naira depreciation against the US dollar', v: { base: 0, down: 0.3, up: -0.1 } },
      { label: 'Change in interest rates on floating rate debt', v: { base: 0, down: 0.04, up: -0.02 } },
      { label: 'Change in sales volume', v: { base: 0, down: -0.1, up: 0.05 } },
      { label: 'Change in selling prices', v: { base: 0, down: 0.05, up: 0.02 } },
      { label: 'Inflation in local currency costs', v: { base: 0, down: 0.1, up: -0.03 } },
      { label: 'Change in probabilities of default (relative)', v: { base: 0, down: 0.5, up: -0.15 } },
      { label: 'Change in the bank cost of funds', v: { base: 0, down: 0.04, up: -0.02 } },
    ],
  },

  {
    key: 'gem',
    title: 'Gem screen: weights and score bands',
    group: 'Gem screen',
    note: 'Each factor is scored from 1 to 5 on a straight line, so a small change in a figure never moves the score by a whole point. For a higher is better factor, t1 to t4 earn 2, 3, 4 and 5 points, the score moves in a straight line between them, and below t1 it slides to 1 over one more band width. For a lower is better factor, t1 to t4 earn 5, 4, 3 and 2 points, and above t4 it slides to 1. Keep t1 to t4 ascending. Percentages are fractions: 0.05 means 5%. The n.m. score is used when the value cannot be worked out (no market price, no prior year, EBITDA not positive). Weights are relative and need not add to 100. The bands are illustrative. In a high inflation economy, growth bands in naira terms need to sit higher than they would elsewhere.',
    basis: 'assumption',
    source: ASSUME,
    asOf: AS_P5,
    cols: [
      { key: 'w', label: 'Weight', fmt: 'int', min: 0 },
      { key: 't1', label: 't1', fmt: 'score' },
      { key: 't2', label: 't2', fmt: 'score' },
      { key: 't3', label: 't3', fmt: 'score' },
      { key: 't4', label: 't4', fmt: 'score' },
      { key: 'nm', label: 'n.m. score', fmt: 'int', min: 1, max: 5 },
    ],
    rows: [
      { label: 'Free cash flow yield on market value, three year average (higher is better)', v: { w: 18, t1: 0.02, t2: 0.05, t3: 0.08, t4: 0.12, nm: 3 } },
      { label: 'Free cash flow after interest, % of revenue, three year average (higher is better)', v: { w: 14, t1: 0, t2: 0.03, t3: 0.07, t4: 0.12, nm: 1 } },
      { label: 'Share of the last three years with positive free cash flow after interest (higher is better)', v: { w: 7, t1: 0.3, t2: 0.6, t3: 0.9, t4: 1, nm: 1 } },
      { label: 'Cash conversion, CFO / EBITDA, three year average (higher is better)', v: { w: 7, t1: 0.3, t2: 0.6, t3: 0.8, t4: 1, nm: 1 } },
      { label: 'Return on invested capital before tax, three year average (higher is better)', v: { w: 12, t1: 0.05, t2: 0.1, t3: 0.15, t4: 0.25, nm: 1 } },
      { label: 'Revenue growth, three year average (higher is better)', v: { w: 6, t1: 0, t2: 0.05, t3: 0.1, t4: 0.2, nm: 1 } },
      { label: 'Net debt to EBITDA (lower is better)', v: { w: 10, t1: 1.5, t2: 2.5, t3: 3.5, t4: 5, nm: 1 } },
      { label: 'Interest cover, EBIT (higher is better)', v: { w: 4, t1: 1, t2: 1.5, t3: 2.5, t4: 4, nm: 5 } },
      { label: "Altman Z'' score (higher is better)", v: { w: 4, t1: 1.1, t2: 1.8, t3: 2.6, t4: 4, nm: 1 } },
      { label: 'DCF equity value against market value, margin of safety (higher is better)', v: { w: 6, t1: 0, t2: 0.15, t3: 0.3, t4: 0.5, nm: 3 } },
      { label: 'Governance and management, average analyst score 1 to 5 (higher is better)', v: { w: 6, t1: 2, t2: 3, t3: 4, t4: 4.5, nm: 3 } },
      { label: 'Accruals ratio, three year average (lower is better)', v: { w: 6, t1: 0, t2: 0.02, t3: 0.04, t4: 0.08, nm: 3 } },
    ],
  },
];

export const TABLE_BY_KEY: Record<string, TableDef> = Object.fromEntries(TABLES.map((t) => [t.key, t]));
export const SCALAR_BY_KEY: Record<string, ScalarDef> = Object.fromEntries(SCALARS.map((s) => [s.key, s]));

/** Keys of the rows of the scn table, in row order. Permanent: they are tied to the row numbers saved in backups. */
export const SHOCK_KEYS = ['fx', 'rate', 'vol', 'price', 'infl', 'pdf', 'cofd'] as const;
export type ShockKey = (typeof SHOCK_KEYS)[number];
export const SCENARIO_COLS = ['base', 'down', 'up'] as const;
export type ScenarioCol = (typeof SCENARIO_COLS)[number];

/* ---------------------------- flat id handling ---------------------------- */

/** Id of one table cell. Rows are numbered from 1. */
export const cellId = (table: string, row: number, col: string) => `${table}.${row}.${col}`;

export interface LeafDef {
  id: string;
  label: string;
  fmt: ParamFmt;
  value: number;
  min?: number;
  max?: number;
}

/** Every editable number, flat. */
export const LEAVES: LeafDef[] = [
  ...SCALARS.map<LeafDef>((s) => ({ id: s.key, label: s.label, fmt: s.fmt, value: s.value, min: s.min, max: s.max })),
  ...TABLES.flatMap((t) =>
    t.rows.flatMap((r, i) =>
      t.cols.map<LeafDef>((c) => ({ id: cellId(t.key, i + 1, c.key), label: `${t.title}: ${r.label}, ${c.label}`, fmt: c.fmt, value: r.v[c.key], min: c.min, max: c.max })),
    ),
  ),
];

export const LEAF_BY_ID: Record<string, LeafDef> = Object.fromEntries(LEAVES.map((l) => [l.id, l]));

/** Group of every editable number, so a screen can show and reset only its own groups. */
export const LEAF_GROUP: Record<string, string> = {
  ...Object.fromEntries(SCALARS.map((s) => [s.key, s.group])),
  ...Object.fromEntries(TABLES.flatMap((t) => t.rows.flatMap((_, i) => t.cols.map((c) => [cellId(t.key, i + 1, c.key), t.group] as const)))),
};

/** The edited values that belong to the given groups. */
export function overridesInGroups(overrides: ParamOverrides, groups: readonly string[]): ParamOverrides {
  return Object.fromEntries(Object.entries(overrides).filter(([id]) => groups.includes(LEAF_GROUP[id])));
}

/** Only the values the analyst has changed. Stored in the app store and in backups. */
export type ParamOverrides = Record<string, number>;

export function defaultParams(): Record<string, number> {
  return Object.fromEntries(LEAVES.map((l) => [l.id, l.value]));
}

export function resolveParams(overrides: ParamOverrides | undefined): Record<string, number> {
  const out = defaultParams();
  if (overrides) {
    for (const [id, v] of Object.entries(overrides)) {
      if (id in out && typeof v === 'number' && Number.isFinite(v)) out[id] = v;
    }
  }
  return out;
}

/** Drop unknown ids and bad numbers, and drop values equal to the default. */
export function sanitizeOverrides(raw: unknown): ParamOverrides {
  const out: ParamOverrides = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const leaf = LEAF_BY_ID[id];
    if (!leaf || typeof v !== 'number' || !Number.isFinite(v)) continue;
    let x = v;
    if (leaf.min !== undefined && x < leaf.min) x = leaf.min;
    if (leaf.max !== undefined && x > leaf.max) x = leaf.max;
    if (x !== leaf.value) out[id] = x;
  }
  return out;
}

export function tableRows(table: string): number {
  return TABLE_BY_KEY[table]?.rows.length ?? 0;
}
