import { fmtMetric, fmtMoney, NM } from '../engine/format';
import { yearLabel } from '../engine/company';
import { METRIC_BY_KEY } from '../engine/metrics';
import type { Analysis, Company } from '../engine/types';
import { pendingCount } from '../extract/stage';
import { CALC_BY_KEY } from '../credit/defs';
import { fmtCalc } from '../credit/format';
import { resolveInputs } from '../credit/inputs';
import { CREDIT_GROUPS, SCALARS, TABLE_BY_KEY, type ParamOverrides } from '../credit/params';
import { latestIndex, runCredit } from '../credit/run';
import { lenderView } from '../appraisal/lender';
import { runAppraisal } from '../appraisal/run';
import { INDICATOR_BY_KEY, INDICATORS, effective, macroValues, type MacroState } from '../macro/indicators';
import { runScenarios } from '../scenario/run';
import { summaryValue, SUMMARY } from '../scenario/summary';
import { coverBlocks } from './cover';
import { financialChartBlocks, financialSummaryBlocks, incompleteLatestYear, interimYearNote, redFlagBlocks } from './shared';
import type { Align, Block, MemoDoc, MemoNotes } from './types';

export interface MemoInput {
  company: Company;
  analysis: Analysis;
  overrides?: ParamOverrides;
  macro?: MacroState;
  /** YYYY-MM-DD */
  today: string;
  /** Every company in the app. The investment memo uses them to place this company in the screen. */
  companies?: Company[];
}

export const EMPTY_NOTES: MemoNotes = { preparedBy: '', reviewedBy: '', approvedBy: '', version: '', purpose: '', strengths: '', risks: '', conditions: '', recommendation: '', thesis: '', valuationView: '', invRisks: '', invRecommendation: '' };
const TBD = '[To be completed by the analyst.]';
const NOT_ENTERED = 'Not entered';
const SEVERITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };

const calc = (values: Record<string, number | null>, key: string): string => fmtCalc(CALC_BY_KEY[key].fmt, values[key] ?? null);
const label = (key: string): string => CALC_BY_KEY[key].label;
const rowLabel = (table: string, i: number): string => TABLE_BY_KEY[table]?.rows[i]?.label ?? `${table} ${i + 1}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function choice(table: string, v: number | null): string {
  if (v === null) return 'Not entered';
  return TABLE_BY_KEY[table]?.rows[v - 1]?.label ?? String(v);
}

function text(t: string): Block {
  return { kind: 'para', text: t.trim() ? t.trim() : TBD, muted: !t.trim() };
}

function macroText(d: (typeof INDICATORS)[number], v: number): string {
  return d.fmt === 'pct2' ? `${+(v * 100).toFixed(2)}%` : `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}${d.unit ? ' ' + d.unit : ''}`;
}

/**
 * Build the credit memo. Every figure comes from the same engine, credit and scenario code the tabs use, and is formatted
 * the same way. The only words that are not generated are the analyst's own notes, which are copied across unchanged.
 */
export function buildCreditMemo(input: MemoInput): MemoDoc {
  const { company, analysis, today } = input;
  const notes = { ...EMPTY_NOTES, ...(company.memo ?? {}) };
  const yi = latestIndex(analysis);
  const year = yi >= 0 ? analysis.years[yi] : null;
  const macro = input.macro ?? {};
  const unitNote = `Amounts are in ${company.currency} ${company.unit}.`;
  const blocks: Block[] = [];
  const doc: MemoDoc = {
    title: `Credit memorandum: ${company.name || 'Unnamed company'}`,
    subtitle: `DRAFT for review. Prepared ${today}${notes.preparedBy.trim() ? ' by ' + notes.preparedBy.trim() : ''}. Financial year ${year === null ? 'n.m.' : yearLabel(year, analysis.months[yi])}.`,
    blocks,
  };
  if (yi < 0 || year === null) {
    blocks.push({ kind: 'para', text: 'No financial figures have been entered for this company, so there is nothing to report. Enter the statements in the Financials tab first.' });
    return doc;
  }

  blocks.push(...coverBlocks({ kind: 'credit', company, notes, today, year }));

  const credit = runCredit(company, analysis, input.overrides, macroValues(macro));
  const v = credit.values;
  const inp = resolveInputs(company.credit);
  const scenarios = runScenarios(company, analysis, input.overrides ?? {}, macro);

  /* ------------------------------ 1. Completeness ------------------------------ */
  const gaps: string[] = [];
  const incomplete = incompleteLatestYear(company, analysis);
  if (incomplete) gaps.push(incomplete);
  const interim = interimYearNote(company, analysis);
  if (interim) gaps.push(interim);
  // The credit inputs default to 0, so a zero limit means no facility has been entered.
  const hasFacility = (inp.f_amount ?? 0) > 0;
  if (!hasFacility) gaps.push('No facility limit has been entered, so the facility, pro-forma, pricing and loss figures below are not meaningful.');
  const unscored = v.q_unscored;
  if (unscored !== null && unscored > 0) gaps.push(`${unscored} of the 8 qualitative factors have not been scored, so the neutral score set on the Credit tab is used for them.`);
  if (!inp.b_sf) gaps.push("The bank's shareholders' funds have not been entered, so the single obligor limit test is not meaningful.");
  if (!inp.b_portfolio) gaps.push('The bank loan book has not been entered, so the sector concentration figure is not meaningful.');
  const bal = analysis.metrics.balance_gap_pct?.[yi];
  if (bal !== null && bal !== undefined && bal > 0.005) gaps.push(`The ${year} balance sheet does not balance (gap ${(bal * 100).toFixed(1)}% of assets). Check the figures before relying on the ratios.`);
  const waiting = pendingCount(company);
  if (waiting > 0) gaps.push(`${waiting} figures read from a PDF are still waiting for review and are not included anywhere in this memo.`);
  const illustrative = SCALARS.filter((s) => (CREDIT_GROUPS as readonly string[]).includes(s.group) && s.basis === 'assumption').length;
  const total = SCALARS.filter((s) => (CREDIT_GROUPS as readonly string[]).includes(s.group)).length;
  if (illustrative > 0) gaps.push(`${illustrative} of the ${total} credit parameters in use are illustrative analyst assumptions, not bank policy. Replace them with the bank's own before using the rating, pricing or provisions.`);

  blocks.push({ kind: 'heading', level: 1, text: '1. Request and recommendation' });
  blocks.push({
    kind: 'table',
    head: ['Item', 'Detail'],
    widths: [1, 2],
    rows: [
      ['Borrower', company.name || 'Unnamed company'],
      ['Sector', company.sector || 'Not entered'],
      ['Facility type', hasFacility ? choice('ftypes', inp.f_type) : NOT_ENTERED],
      ['Facility limit', hasFacility ? fmtMoney(inp.f_amount) : NOT_ENTERED],
      ['Funded at start', hasFacility ? fmtMoney(inp.f_funded ?? 0) : NOT_ENTERED],
      ['Tenor', hasFacility && inp.f_tenor !== null ? `${inp.f_tenor} year${inp.f_tenor === 1 ? '' : 's'}` : NOT_ENTERED],
      ['Repayment', hasFacility ? (inp.f_amort === 0 ? 'Bullet (repaid at maturity)' : 'Amortising (equal principal instalments)') : NOT_ENTERED],
      ['Proposed all-in rate', hasFacility && (inp.f_rate ?? 0) > 0 ? `${+((inp.f_rate as number) * 100).toFixed(2)}%` : NOT_ENTERED],
    ],
    note: unitNote,
  });
  blocks.push({ kind: 'heading', level: 2, text: 'Purpose of the facility' });
  blocks.push(text(notes.purpose));
  blocks.push({ kind: 'heading', level: 2, text: 'Analyst recommendation' });
  blocks.push(text(notes.recommendation));
  if (gaps.length) {
    blocks.push({ kind: 'heading', level: 2, text: 'Read this first' });
    blocks.push({ kind: 'bullets', items: gaps });
  }

  blocks.push(...financialSummaryBlocks(company, analysis, '2. Financial summary'));
  blocks.push(...financialChartBlocks(company, analysis));

  /* ------------------------------ 3. Rating ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '3. Internal rating' });
  blocks.push({
    kind: 'table',
    head: ['Item', 'Result'],
    widths: [2, 1],
    align: ['l', 'r'],
    rows: ['quant', 'qual', 'combined', 'grade_model', 'grade_ovr', 'grade', 'pd12'].map((k) => [label(k), calc(v, k)]),
    note: v.is_default === 1 ? 'The borrower is flagged as defaulted, so the grade is the default grade.' : undefined,
  });
  blocks.push({ kind: 'heading', level: 2, text: 'Quantitative scorecard' });
  blocks.push({
    kind: 'table',
    head: ['Factor', 'Value', 'Score', 'Points'],
    align: ['l', 'r', 'r', 'r'],
    widths: [3, 1, 1, 1],
    rows: Array.from({ length: 9 }, (_, i) => [rowLabel('scorecard', i), calc(v, `sc${i + 1}_v`), calc(v, `sc${i + 1}_s`), calc(v, `sc${i + 1}_p`)]),
  });
  blocks.push({ kind: 'heading', level: 2, text: 'Qualitative assessment' });
  blocks.push({
    kind: 'table',
    head: ['Factor', 'Analyst score'],
    align: ['l', 'r'],
    widths: [3, 1],
    rows: Array.from({ length: 8 }, (_, i) => [rowLabel('qual', i), inp[`q${i + 1}`] === null ? `Not scored (${calc(v, `q${i + 1}_e`)} used)` : calc(v, `q${i + 1}_e`)]),
  });
  if (company.credit?.reason?.trim()) blocks.push({ kind: 'para', text: `Analyst note on the rating: ${company.credit.reason.trim()}` });

  /* ------------------------------ 4. Capacity ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '4. Repayment capacity with the new facility' });
  blocks.push({
    kind: 'table',
    head: ['Measure', 'Today', 'With the new facility', 'Covenant', 'Room to covenant'],
    align: ['l', 'r', 'r', 'r', 'r'],
    widths: [2, 1, 1.3, 1, 1.3],
    rows: [
      ['Net debt to EBITDA', calc(v, 'cur_lev'), calc(v, 'pf_lev'), calc(v, 'cov_lev'), calc(v, 'cov_lev_room')],
      ['Interest cover', calc(v, 'cur_icr'), calc(v, 'pf_int_cover'), calc(v, 'cov_icr'), calc(v, 'cov_icr_room')],
      ['DSCR', calc(v, 'cur_dscr'), calc(v, 'pf_dscr'), calc(v, 'cov_dscr'), calc(v, 'cov_dscr_room')],
      ['Tangible net worth', calc(v, 'cur_tnw'), '', calc(v, 'cov_tnw'), ''],
    ],
    note: 'Covenant levels come from the parameters on the Credit tab. Room is how far the pro-forma figure is from the covenant.',
  });

  /* ------------------------------ 5. Security and loss ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '5. Security, expected loss and IFRS 9' });
  const colRows: string[][] = [];
  for (let i = 1; i <= 4; i++) {
    const t = inp[`col${i}_type`];
    const val = inp[`col${i}_value`];
    if (t !== null && t !== 0 && val !== null) colRows.push([`Collateral ${i}: ${choice('collateral', t)}`, fmtMoney(val), fmtCalc('money', v[`col${i}_net`] ?? null)]);
  }
  blocks.push({ kind: 'heading', level: 2, text: 'Security offered' });
  blocks.push({ kind: 'para', text: 'Collateral entered in the Credit tab, after the haircuts in the collateral table.', muted: true });
  blocks.push(
    colRows.length
      ? { kind: 'table', head: ['Collateral', 'Value', 'After haircut'], align: ['l', 'r', 'r'], widths: [3, 1, 1], rows: colRows, note: `Total after haircuts: ${calc(v, 'col_net')}. Cover of the exposure: ${calc(v, 'cover')}.` }
      : { kind: 'para', text: 'No collateral has been entered.', muted: true },
  );
  blocks.push({
    kind: 'table',
    head: ['Measure', 'Result'],
    align: ['l', 'r'],
    widths: [2, 1],
    rows: ['ead', 'lgd', 'el_rate', 'el12', 'stage', 'ecl', 'ecl_rate', 'cbn_class', 'cbn_prov'].map((k) => [label(k), calc(v, k)]),
    note: 'Expected loss and IFRS 9 figures use the parameters on the Credit tab. CBN provision is the larger of the prudential minimum and the funded amount where the rules apply.',
  });

  /* ------------------------------ 6. Regulatory and policy ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '6. CBN rules and bank policy checks' });
  blocks.push({
    kind: 'table',
    head: ['Check', 'Result'],
    align: ['l', 'r'],
    widths: [3, 1],
    rows: [
      ...['sol_limit', 'sol_use', 'sol_room', 'sector_share'].map((k) => [label(k), calc(v, k)]),
      ...['ck_sol', 'ck_tin', 'ck_sector', 'ck_grade', 'ck_lev', 'ck_icr', 'ck_dscr', 'ck_raroc'].map((k) => [k === 'ck_sol' ? 'Test: within the single obligor limit' : label(k), calc(v, k)]),
    ],
    note: `${calc(v, 'ck_fail')} check${v.ck_fail === 1 ? '' : 's'} failed. A blank or n.m. result means an input needed for that check has not been entered.`,
  });

  /* ------------------------------ 7. Pricing ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '7. Pricing and return' });
  blocks.push({ kind: 'table', head: ['Measure', 'Result'], align: ['l', 'r'], widths: [2, 1], rows: ['min_rate', 'raroc', 'rate_gap'].map((k) => [label(k), calc(v, k)]) });

  // The lender's view: the same pricing set beside the Treasury bill yield. Nothing in the pricing above is changed.
  if (hasFacility) {
    const lv = lenderView(
      { proposedRate: inp.f_rate, minRate: v.min_rate, expectedLoss: v.el_rate, costOfFunds: v.cof_eff },
      runAppraisal(company.appraisal, effective(INDICATOR_BY_KEY.tbill_364, macro.tbill_364, today), today),
    );
    const p2 = (x: number | null) => (x === null || !Number.isFinite(x) ? NM : `${(x * 100).toFixed(2)}%`);
    const pts = (x: number | null) => (x === null || !Number.isFinite(x) ? NM : `${x >= 0 ? '+' : '-'}${(Math.abs(x) * 100).toFixed(2)} points`);
    blocks.push({ kind: 'heading', level: 2, text: 'Against Treasury bills' });
    if (!lv.available) {
      blocks.push({ kind: 'para', text: 'No Treasury bill yield is available, so the pricing is not compared with Treasury bills. Enter a rate on the Business or T-bills tab, or the 364-day yield on the Macro tab.', muted: true });
    } else {
      const from = lv.mode === 'typed' ? 'Typed in' : 'The 364-day yield on the Macro tab';
      blocks.push({
        kind: 'table',
        head: ['Measure', 'Result'],
        align: ['l', 'r'],
        widths: [2, 1],
        rows: [
          ['Treasury bill yield, effective annual, before tax', p2(lv.billYield)],
          ['Proposed all-in rate', lv.proposedRate === null ? NOT_ENTERED : p2(lv.proposedRate)],
          ['Proposed rate less the bill yield', pts(lv.overBills)],
          ['Expected loss rate a year', p2(lv.expectedLoss)],
          ['Proposed rate less expected loss and the bill yield', pts(lv.afterLoss)],
          ['Minimum rate to meet the return target', p2(lv.minRate)],
          ['Minimum rate less the bill yield', pts(lv.minOverBills)],
          ['Cost of funds used', p2(lv.costOfFunds)],
        ],
        note: `${from}${lv.source ? `. Source: ${lv.source}` : ''}${lv.asOf ? `, as of ${lv.asOf}` : ''}. Both rates are before tax. The proposed rate is taken as an annual rate, as in the pricing above. Treasury bills carry almost no credit risk, while the minimum rate includes expected loss, operating cost and the cost of the capital held.`,
      });
      blocks.push({ kind: 'bullets', items: lv.lines });
    }
    if (lv.issues.length) {
      blocks.push({ kind: 'para', text: 'Read before relying on this comparison:', muted: true });
      blocks.push({ kind: 'bullets', items: lv.issues });
    }
  }

  blocks.push(...redFlagBlocks(analysis, (y) => `8. Red flags for ${y}`));

  /* ------------------------------ 9. Stress ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '9. Stress scenarios' });
  blocks.push({
    kind: 'table',
    head: ['Measure', ...scenarios.map((s) => s.label)],
    align: ['l', ...scenarios.map((): Align => 'r')],
    widths: [3, 1, 1, 1],
    rows: SUMMARY.map((r) => [r.label, ...scenarios.map((s) => fmtCalc(r.fmt, summaryValue(r, s)))]),
    note: 'The scenarios shock the latest year using the shock table on the Credit tab. They are what-if figures, not forecasts.',
  });

  /* ------------------------------ 10. Macro ------------------------------ */
  const eff = INDICATORS.map((d) => ({ d, e: effective(d, macro[d.key], today) })).filter((x) => x.e.value !== null);
  blocks.push({ kind: 'heading', level: 1, text: '10. Economic backdrop' });
  blocks.push(
    eff.length
      ? { kind: 'table', head: ['Indicator', 'Value', 'As of', 'Source'], align: ['l', 'r', 'l', 'l'], widths: [3, 1.2, 1.3, 2.5], rows: eff.map(({ d, e }) => [d.label + (e.stale ? ' (stale)' : ''), macroText(d, e.value as number), e.asOf || NM, e.source || NM]) }
      : { kind: 'para', text: 'No macro indicators have been entered in the Macro tab.', muted: true },
  );

  /* ------------------------------ 11. Analyst commentary ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '11. Analyst commentary' });
  blocks.push({ kind: 'heading', level: 2, text: 'Strengths' });
  blocks.push(text(notes.strengths));
  blocks.push({ kind: 'heading', level: 2, text: 'Risks and mitigants' });
  blocks.push(text(notes.risks));
  blocks.push({ kind: 'heading', level: 2, text: 'Conditions and covenants proposed' });
  blocks.push(text(notes.conditions));

  /* ------------------------------ 12. Basis ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '12. Basis of preparation' });
  blocks.push({
    kind: 'para',
    text: `This draft was generated by BankerLens on ${today} from the figures and inputs entered for ${company.name || 'the company'}. Every number is calculated by the application's own code and has not been independently verified. The analyst's commentary is the analyst's own. This document supports, and does not replace, the credit officer's judgment and the bank's approval process.`,
    muted: true,
  });
  return doc;
}
