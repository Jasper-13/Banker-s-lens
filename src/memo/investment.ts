import { fmtCalc } from '../credit/format';
import { fmtMetric, fmtMoney } from '../engine/format';
import { latestIndex } from '../credit/run';
import { runAppraisal } from '../appraisal/run';
import { effective, INDICATOR_BY_KEY } from '../macro/indicators';
import { pendingCount } from '../extract/stage';
import { dcfMissing, GOV_FACTORS, N_PROJ, V_BY_KEY, valuationIssues } from '../valuation/inputs';
import { V_CALC_BY_KEY } from '../valuation/defs';
import { runValuation } from '../valuation/run';
import { runScreen, screenCompany } from '../valuation/screen';
import { EMPTY_NOTES, type MemoInput } from './build';
import { coverBlocks } from './cover';
import { financialChartBlocks, financialSummaryBlocks, incompleteLatestYear, interimYearNote, redFlagBlocks } from './shared';
import type { Align, Block, MemoDoc } from './types';

const TBD = '[To be completed by the analyst.]';
const NOT_ENTERED = 'Not entered';

function text(t: string): Block {
  return { kind: 'para', text: t.trim() ? t.trim() : TBD, muted: !t.trim() };
}

/**
 * Build the investment memo. Like the credit memo, every figure comes from the valuation and screening code the Valuation
 * and Screener tabs use, and the only words that are not generated are the analyst's own notes. The forecast drivers and the
 * discount rate are typed by the analyst. The application supplies none.
 */
export function buildInvestmentMemo(input: MemoInput): MemoDoc {
  const { company, analysis, today } = input;
  const notes = { ...EMPTY_NOTES, ...(company.memo ?? {}) };
  const yi = latestIndex(analysis);
  const year = yi >= 0 ? analysis.years[yi] : null;
  const blocks: Block[] = [];
  const doc: MemoDoc = {
    title: `Investment memorandum: ${company.name || 'Unnamed company'}`,
    subtitle: `DRAFT for review. Prepared ${today}${notes.preparedBy.trim() ? ' by ' + notes.preparedBy.trim() : ''}. Valuation date: end of ${year ?? 'n.m.'}.`,
    blocks,
  };
  if (yi < 0 || year === null) {
    blocks.push({ kind: 'para', text: 'No financial figures have been entered for this company, so there is nothing to value. Enter the statements in the Financials tab first.' });
    return doc;
  }

  blocks.push(...coverBlocks({ kind: 'investment', company, notes, today, year }));

  const r = runValuation(company, analysis, input.overrides);
  const v = r.values;
  const inp = r.inputs;
  const unitNote = `Amounts are in ${company.currency} ${company.unit}.`;
  const f = (key: string): string => fmtCalc(V_CALC_BY_KEY[key].fmt, v[key] ?? null);
  const label = (key: string): string => V_CALC_BY_KEY[key].label;
  const i = (key: string): string => {
    const x = inp[key];
    if (x === null || x === undefined) return NOT_ENTERED;
    const k = V_BY_KEY[key].kind;
    return k === 'pct' ? `${+(x * 100).toFixed(2)}%` : k === 'money' ? fmtMoney(x) : k === 'score' ? x.toFixed(1) : x.toFixed(2);
  };

  const screenRows = runScreen(input.companies && input.companies.some((c) => c.id === company.id) ? input.companies : [company, ...(input.companies ?? [])], input.overrides);
  const row = screenRows.find((x) => x.id === company.id) ?? { ...screenCompany(company, input.overrides), rank: null, tied: false };
  const ranked = screenRows.filter((x) => x.status === 'ranked').length;

  /* ------------------------------ 1. Summary ------------------------------ */
  const gaps: string[] = [];
  const incomplete = incompleteLatestYear(company, analysis);
  if (incomplete) gaps.push(incomplete);
  const interim = interimYearNote(company, analysis);
  if (interim) gaps.push(interim);
  const missing = dcfMissing(inp);
  if (missing.length) gaps.push(`The DCF is not complete, so its value is not meaningful. Still needed: ${missing.slice(0, 6).join('; ')}${missing.length > 6 ? `; and ${missing.length - 6} more` : ''}.`);
  gaps.push(...valuationIssues(company.valuation, today));
  if (v.mkt_cap === null) gaps.push('No share price and share count have been entered, so the market comparison, the margin of safety and the yields are not meaningful.');
  const gov = v.gov_unscored;
  if (gov !== null && gov > 0) gaps.push(`${gov} of the ${GOV_FACTORS.length} governance factors have not been scored, so the neutral score is used for them.`);
  if (v.ck_fail !== null && v.ck_fail > 0) gaps.push(`${v.ck_fail} of the DCF checks failed. See section 6.`);
  const waiting = pendingCount(company);
  if (waiting > 0) gaps.push(`${waiting} figures read from a PDF are still waiting for review and are not included anywhere in this memo.`);

  const px = company.valuation?.text;
  blocks.push({ kind: 'heading', level: 1, text: '1. Summary and recommendation' });
  blocks.push({
    kind: 'table',
    head: ['Item', 'Result'],
    widths: [2, 1],
    align: ['l', 'r'],
    rows: [
      ['Company', company.name || 'Unnamed company'],
      ['Sector', company.sector || NOT_ENTERED],
      ['Share price', inp.price === null ? NOT_ENTERED : `${fmtMoney(inp.price, 2)}${px?.px_asof ? ` (as of ${px.px_asof})` : ''}`],
      ['Market value of equity', f('mkt_cap')],
      [label('eq_value'), f('eq_value')],
      [label('per_share'), f('per_share')],
      [label('mos'), f('mos')],
      [label('roic_spread'), f('roic_spread')],
      ['Screen score (0 to 100)', row.score === null ? 'n.m.' : row.score.toFixed(1)],
      ['Place in the screen', row.status === 'ranked' && row.rank !== null ? `${row.rank}${row.tied ? '=' : ''} of ${ranked} ranked` : row.status === 'gated' ? 'Not ranked: failed a hard gate' : 'Not ranked'],
      ['Screen gates failed', `${row.gatesFailed} of ${row.gatesTested} tested`],
    ],
    note: unitNote,
  });
  blocks.push({ kind: 'heading', level: 2, text: 'Investment thesis' });
  blocks.push(text(notes.thesis));
  blocks.push({ kind: 'heading', level: 2, text: 'Recommendation' });
  blocks.push(text(notes.invRecommendation));
  if (gaps.length) {
    blocks.push({ kind: 'heading', level: 2, text: 'Read this first' });
    blocks.push({ kind: 'bullets', items: gaps });
  }

  /* ------------------------------ 2. Financials ------------------------------ */
  blocks.push(...financialSummaryBlocks(company, analysis, '2. Financial summary'));
  blocks.push(...financialChartBlocks(company, analysis));

  /* ------------------------------ 3. Assumptions ------------------------------ */
  const yrs = Array.from({ length: N_PROJ }, (_, n) => n + 1);
  blocks.push({ kind: 'heading', level: 1, text: '3. Valuation assumptions' });
  blocks.push({ kind: 'para', text: 'These are the analyst\'s own inputs from the Valuation tab. The application supplies none of them.', muted: true });
  blocks.push({
    kind: 'table',
    head: ['Forecast driver', ...yrs.map((n) => `${year + n}`)],
    align: ['l', ...yrs.map((): Align => 'r')],
    rows: [['Revenue growth', ...yrs.map((n) => i(`g${n}`))], ['EBIT margin', ...yrs.map((n) => i(`m${n}`))]],
  });
  blocks.push({
    kind: 'table',
    head: ['Other driver', 'Value'],
    align: ['l', 'r'],
    widths: [2, 1],
    rows: ['tax', 'da_pct', 'capex_pct', 'nwc_pct', 'tg'].map((k) => [V_BY_KEY[k].label, i(k)]),
  });
  const typedRate = inp.wacc_in !== null;
  blocks.push({
    kind: 'table',
    head: ['Discount rate', 'Value'],
    align: ['l', 'r'],
    widths: [2, 1],
    rows: [
      ...(typedRate ? [[V_BY_KEY.wacc_in.label, i('wacc_in')]] : [['Risk-free rate', i('rf')], ['Equity risk premium', i('erp')], ['Beta', i('beta')], [V_BY_KEY.csp.label, i('csp')], [V_BY_KEY.kd.label, i('kd')], [V_BY_KEY.wd.label, i('wd')], ['Cost of equity', f('ke')], ['Cost of borrowing after tax', f('kd_at')]]),
      ['Discount rate in use', f('wacc')],
    ],
    note: typedRate ? 'The discount rate was typed in directly.' : px?.rf_source ? `Risk-free rate source: ${px.rf_source}${px.rf_asof ? `, as of ${px.rf_asof}` : ''}.` : undefined,
  });

  /* ------------------------------ 4. DCF ------------------------------ */
  const idx = [0, ...yrs];
  const line = (name: string, prefix: string): string[] => [name, ...idx.map((n) => (V_CALC_BY_KEY[`${prefix}_${n}`] ? f(`${prefix}_${n}`) : ''))];
  blocks.push({ kind: 'heading', level: 1, text: '4. Discounted cash flow' });
  blocks.push({
    kind: 'table',
    head: [`${company.currency} ${company.unit}`, `${year} actual`, ...yrs.map((n) => `${year + n}F`)],
    align: ['l', ...idx.map((): Align => 'r')],
    widths: [2.4, 1, 1, 1, 1, 1, 1],
    rows: [line('Revenue', 'rev'), line('EBIT', 'ebit'), line('Depreciation and amortisation', 'da'), line('EBITDA', 'ebitda'), line('Tax on EBIT', 'taxop'), line('Capital expenditure', 'capex'), line('Increase in working capital', 'dnwc'), line('Free cash flow to the firm', 'fcff'), line('Discount factor', 'df'), line('Present value', 'pv')],
    note: 'Cash flows are discounted from the end of each year to the valuation date.',
  });
  blocks.push({ kind: 'heading', level: 2, text: 'From cash flows to equity value' });
  blocks.push({
    kind: 'table',
    head: ['Item', 'Result'],
    align: ['l', 'r'],
    widths: [2, 1],
    rows: [
      [label('sum_pv'), f('sum_pv')],
      [label('pv_tv'), f('pv_tv')],
      [label('ev'), f('ev')],
      ['Less net debt', fmtMetric('money', analysis.metrics.net_debt?.[yi] ?? null)],
      ['Less other claims', f('claims')],
      ['Plus non-operating assets', f('xassets')],
      ...['eq_value', 'per_share', 'tv_share', 'tv_mult', 'ev_ebitda_dcf'].map((k) => [label(k), f(k)]),
    ],
    note: 'A terminal value that is a large share of enterprise value means most of the value rests on the long-run assumptions.',
  });

  /* ------------------------------ 5. Sensitivity ------------------------------ */
  const g5 = Array.from({ length: 5 }, (_, n) => n);
  const grid = (prefix: 'se' | 'sp', title: string): Block[] => [
    { kind: 'heading', level: 2, text: title },
    {
      kind: 'table',
      head: ['Discount rate / terminal growth', ...g5.map((c) => f(`sg_${c}`))],
      align: ['l', ...g5.map((): Align => 'r')],
      widths: [2.2, 1, 1, 1, 1, 1],
      rows: g5.map((rw) => [f(`sw_${rw}`), ...g5.map((c) => f(`${prefix}_${rw}_${c}`))]),
    },
  ];
  blocks.push({ kind: 'heading', level: 1, text: '5. Sensitivity' });
  blocks.push(...grid('se', `Equity value (${company.currency} ${company.unit})`));
  {
    // The same equity values as the grid above, one line for each terminal growth rate.
    const series = g5.map((c) => ({ name: `Terminal growth ${f(`sg_${c}`)}`, values: g5.map((rw) => (typeof v[`se_${rw}_${c}`] === 'number' ? (v[`se_${rw}_${c}`] as number) : null)) }));
    if (series.some((s) => s.values.some((x) => x !== null)))
      blocks.push({ kind: 'chart', spec: { type: 'lines', title: `Equity value by discount rate (${company.currency} ${company.unit})`, categories: g5.map((rw) => f(`sw_${rw}`)), fmt: 'money', series } });
  }
  if (v.sp_2_2 !== null) blocks.push(...grid('sp', `Equity value per share (${company.currency})`));
  blocks.push({ kind: 'para', text: 'The middle cell is the base case. n.m. appears where the discount rate is less than the minimum gap above terminal growth.', muted: true });

  /* ------------------------------ 6. Returns and checks ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '6. Return on capital and DCF checks' });
  blocks.push({ kind: 'table', head: ['Measure', 'Result'], align: ['l', 'r'], widths: [2, 1], rows: ['ic_avg', 'roic_post', 'roic_spread'].map((k) => [label(k), f(k)]) });
  blocks.push({
    kind: 'table',
    head: ['Check', 'Result'],
    align: ['l', 'r'],
    widths: [3, 1],
    rows: ['ck_wacc_g', 'ck_tg_rf', 'ck_tv_share', 'ck_capex_da', 'ck_eq_pos'].map((k) => [label(k), v[k] === null ? 'Not tested' : f(k)]),
    note: 'A check that cannot be tested yet is shown as not tested and is not counted as a failure.',
  });

  /* ------------------------------ 7. Market ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '7. Market comparison' });
  blocks.push({
    kind: 'table',
    head: ['Measure', 'Result'],
    align: ['l', 'r'],
    widths: [2, 1],
    rows: [...['mkt_cap', 'ev_mkt', 'pe', 'pb', 'ev_ebitda_mkt'].map((k) => [label(k), f(k)]), ['EV to EBITDA implied by the DCF', f('ev_ebitda_dcf')], ...['div_yield', 'fcf_yield', 'fcf_yield_avg'].map((k) => [label(k), f(k)])],
    note: 'Market figures use the share price and share count entered on the Valuation tab.',
  });

  /* ------------------------------ 8. Screen ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: '8. Cash flow screen' });
  blocks.push({
    kind: 'para',
    text: `Score ${row.score === null ? 'n.m.' : row.score.toFixed(1)} out of 100${row.status === 'ranked' && row.rank !== null ? `, place ${row.rank}${row.tied ? ' (shared)' : ''} of ${ranked} ranked companies in this app` : ''}. ${row.failedGates.length ? `Failed gates: ${row.failedGates.join('; ')}.` : 'No gate failed.'}`,
  });
  if (row.strengths.length) blocks.push({ kind: 'bullets', items: row.strengths.map((s) => `Helps: ${s}`) });
  if (row.concerns.length) blocks.push({ kind: 'bullets', items: row.concerns.map((s) => `Holds back: ${s}`) });
  if (row.notes.length) blocks.push({ kind: 'bullets', items: row.notes });
  blocks.push({
    kind: 'table',
    head: ['Factor', 'Value', 'Score (1 to 5)', 'Weight', 'Points'],
    align: ['l', 'r', 'r', 'r', 'r'],
    widths: [3.2, 1, 1.1, 0.9, 0.9],
    rows: row.factors.map((x) => [x.label, x.shown, x.score === null ? 'n.m.' : x.score.toFixed(2), `${Math.round(x.weight * 100)}%`, x.points === null ? 'n.m.' : x.points.toFixed(2)]),
    note: 'A ranking aid, not a forecast. Scores compare companies on the figures and thresholds entered and do not predict returns.',
  });

  /* ------------------------------ 9. Treasury bills (only when cash flows were entered) ------------------------------ */
  let n = 9;
  const ap = runAppraisal(company.appraisal, effective(INDICATOR_BY_KEY.tbill_364, input.macro?.tbill_364, today), today, { wacc: v.wacc ?? null, ke: v.ke ?? null });
  if (ap.hasFlows) {
    const pc = (x: number | null, d = 1) => (x === null || !Number.isFinite(x) ? 'n.m.' : `${(x * 100).toFixed(d)}%`);
    const mn = (x: number | null) => (x === null || !Number.isFinite(x) ? 'n.m.' : fmtMoney(x, 0));
    blocks.push({ kind: 'heading', level: 1, text: `${n}. Return against Treasury bills` });
    blocks.push({
      kind: 'table',
      head: ['Item', 'Result'],
      align: ['l', 'r'],
      widths: [2, 1],
      rows: [
        ['Treasury bill return, after tax', pc(ap.benchmark, 2)],
        ['Treasury bill return after inflation', pc(ap.benchmarkReal, 2)],
        ['Business IRR', ap.irr?.value != null ? pc(ap.irr.value, 2) : 'n.m.'],
        ['IRR less the Treasury bill return', ap.spread === null ? 'n.m.' : `${ap.spread >= 0 ? '+' : '-'}${(Math.abs(ap.spread) * 100).toFixed(2)} points`],
        ['NPV against Treasury bills', mn(ap.npvBills)],
        [`NPV at the required return${ap.hurdle === null ? '' : ` of ${pc(ap.hurdle, 2)}`}`, mn(ap.npvHurdle)],
        ['MIRR', pc(ap.mirr, 2)],
        ['Payback', ap.payback === null ? 'Not within the years' : `${ap.payback.toFixed(1)} years`],
        ['Money out and money back, carried to the last year at the bill return', ap.wealth ? `${mn(ap.wealth.out)} out, ${mn(ap.wealth.back)} back` : 'n.m.'],
        ['How far every inflow can fall before the business only matches bills', pc(ap.cushion, 1)],
      ],
      note: unitNote,
    });
    blocks.push({ kind: 'heading', level: 2, text: 'Cash flows used' });
    blocks.push({
      kind: 'table',
      head: ['Year', 'Cash flow'],
      align: ['l', 'r'],
      widths: [1, 1],
      rows: ap.flows.map((f, t) => [t === 0 ? 'Year 0 (today)' : `Year ${t}`, mn(f)]),
      note: ap.bill.rate === null ? undefined : `Treasury bill rate ${pc(ap.bill.rate, 2)} (${ap.bill.basis === 'yield' ? 'true yield' : 'discount rate'}), ${ap.bill.tenor} day bills${ap.bill.source ? `. Source: ${ap.bill.source}` : ''}${ap.bill.asOf ? `, as of ${ap.bill.asOf}` : ''}.`,
    });
    if (ap.lines.length) blocks.push({ kind: 'bullets', items: ap.lines });
    if (ap.issues.length) {
      blocks.push({ kind: 'heading', level: 2, text: 'Read this first' });
      blocks.push({ kind: 'bullets', items: ap.issues });
    }
    n++;
  }

  /* ------------------------------ Red flags ------------------------------ */
  blocks.push(...redFlagBlocks(analysis, (y) => `${n}. Red flags for ${y}`));
  n++;

  /* ------------------------------ 10. Commentary ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: `${n}. Analyst commentary` });
  n++;
  blocks.push({ kind: 'heading', level: 2, text: 'View on the valuation' });
  blocks.push(text(notes.valuationView));
  blocks.push({ kind: 'heading', level: 2, text: 'Key risks' });
  blocks.push(text(notes.invRisks));

  /* ------------------------------ 11. Basis ------------------------------ */
  blocks.push({ kind: 'heading', level: 1, text: `${n}. Basis of preparation` });
  blocks.push({
    kind: 'para',
    text: `This draft was generated by BankerLens on ${today} from the figures and inputs entered for ${company.name || 'the company'}. Every number is calculated by the application's own code and has not been independently verified. The DCF value rests entirely on the forecast drivers and discount rate entered by the analyst, and moves a great deal with them (see the sensitivity tables). It is not a price target and not investment advice. The screen is a ranking aid. The analyst's commentary is the analyst's own.`,
    muted: true,
  });
  return doc;
}
