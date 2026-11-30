import { yearLabel } from '../engine/company';
import { fmtMetric, fmtMoney } from '../engine/format';
import { METRIC_BY_KEY } from '../engine/metrics';
import { latestDataIndex, latestIndex } from '../credit/run';
import type { Analysis, Company } from '../engine/types';
import type { ChartSpec } from './chart';
import type { Align, Block } from './types';

const SEVERITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The last four years of the main lines and ratios. Used by every memo so they cannot disagree. */
export function financialSummaryBlocks(company: Company, analysis: Analysis, heading: string): Block[] {
  const blocks: Block[] = [];
  const unitNote = `Amounts are in ${company.currency} ${company.unit}.`;
  const idx = analysis.hasData.map((h, i) => (h ? i : -1)).filter((i) => i >= 0).slice(-4);
  const fld = (k: string) => (i: number) => fmtMoney(company.data[String(analysis.years[i])]?.[k] ?? null);
  const met = (k: string) => (i: number) => fmtMetric(METRIC_BY_KEY[k].fmt, analysis.metrics[k]?.[i] ?? null);
  const lines: [string, (i: number) => string][] = [
    ['Revenue', fld('revenue')],
    ['Revenue growth', met('revenue_growth')],
    ['EBITDA', met('ebitda')],
    ['EBITDA margin', met('ebitda_margin')],
    ['Profit after tax', met('net_income')],
    ['Net margin', met('net_margin')],
    ['Operating cash flow', fld('cfo')],
    ['Free cash flow', met('fcf')],
    ['Total assets', met('total_assets')],
    ['Net debt', met('net_debt')],
    ['Net debt to EBITDA', met('net_debt_to_ebitda')],
    ['Interest cover (EBIT)', met('interest_cover')],
    ['DSCR (EBITDA basis)', met('dscr')],
    ['Current ratio', met('current_ratio')],
    ['Altman Z score', met('altman_z')],
  ];
  blocks.push({ kind: 'heading', level: 1, text: heading });
  blocks.push({
    kind: 'table',
    head: ['', ...idx.map((i) => yearLabel(analysis.years[i], analysis.months[i]))],
    align: ['l', ...idx.map((): Align => 'r')],
    rows: lines.map(([name, f]) => [name, ...idx.map(f)]),
    note: `${unitNote} Ratios are worked out by the Analysis tab from the figures entered. n.m. means not meaningful or not enough data.`,
  });
  return blocks;
}

/** The red flags raised for one year, worst first, with a count of those in earlier years. */
export function redFlagBlocks(analysis: Analysis, heading: (year: number) => string): Block[] {
  const blocks: Block[] = [];
  const yi = latestIndex(analysis);
  if (yi < 0) return blocks;
  const year = analysis.years[yi];
  const hits = analysis.flags.filter((f) => f.year === year).sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9));
  const earlier = analysis.flags.length - hits.length;
  blocks.push({ kind: 'heading', level: 1, text: heading(year) });
  blocks.push(
    hits.length
      ? { kind: 'table', head: ['Severity', 'Flag', 'Value'], align: ['l', 'l', 'r'], widths: [1, 3.5, 1], rows: hits.map((h) => [cap(h.severity), h.label, fmtMetric(METRIC_BY_KEY[h.metric]?.fmt ?? 'score', h.value)]), note: earlier > 0 ? `${earlier} further flag${earlier === 1 ? '' : 's'} in earlier years are on the Red flags tab.` : undefined }
      : { kind: 'para', text: `No red flag rule was triggered for ${year}.${earlier > 0 ? ` ${earlier} flag${earlier === 1 ? '' : 's'} in earlier years are on the Red flags tab.` : ''}` },
  );
  return blocks;
}

/**
 * Charts of the same figures the financial summary table shows, but for up to the last six years with data.
 * Left out when there are fewer than two years, or when a chart would have no figure to draw.
 */
export function financialChartBlocks(company: Company, analysis: Analysis): Block[] {
  const idx = analysis.hasData.map((h, i) => (h ? i : -1)).filter((i) => i >= 0).slice(-6);
  if (idx.length < 2) return [];
  const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const cats = idx.map((i) => yearLabel(analysis.years[i], analysis.months[i]));
  const metric = (k: string) => idx.map((i) => num(analysis.metrics[k]?.[i]));
  const specs: ChartSpec[] = [
    {
      type: 'bars',
      title: `Revenue and EBITDA (${company.currency} ${company.unit})`,
      categories: cats,
      fmt: 'money',
      series: [
        { name: 'Revenue', values: idx.map((i) => num(company.data[String(analysis.years[i])]?.revenue)) },
        { name: 'EBITDA', values: metric('ebitda') },
      ],
    },
    { type: 'lines', title: 'EBITDA margin and net margin', categories: cats, fmt: 'pct', series: [{ name: 'EBITDA margin', values: metric('ebitda_margin') }, { name: 'Net margin', values: metric('net_margin') }] },
    { type: 'bars', title: 'Net debt to EBITDA (times; below zero means net cash)', categories: cats, fmt: 'x', series: [{ name: 'Net debt to EBITDA', values: metric('net_debt_to_ebitda') }] },
  ];
  return specs.filter((s) => s.series.some((x) => x.values.some((v) => v !== null))).map((spec): Block => ({ kind: 'chart', spec }));
}

/**
 * Found on real data (Meyer Plc, December 2025): a latest year with a balance sheet but no income statement. The rating, the pro-forma
 * tests, the scenarios, the valuation and the screen use the latest year that has revenue instead, and the profit figures of the later
 * year stay n.m. Returns a plain-language note for the "Read this first" list, or null when the latest year with data is the one used.
 */
export function incompleteLatestYear(company: Company, analysis: Analysis): string | null {
  const lastData = latestDataIndex(analysis);
  const used = latestIndex(analysis);
  if (lastData < 0 || used < 0 || used === lastData) return null;
  const late = company.years[lastData];
  const base = company.years[used];
  const hasRevenue = typeof company.data[String(base)]?.revenue === 'number';
  if (!hasRevenue) return null;
  return `The latest year with figures (${late}) has no revenue entered, so its profit, margin, return and cash conversion figures are n.m. The rating, the pro-forma tests, the scenarios, the valuation and the screen use ${base}, the latest year with an income statement. Enter the full ${late} income statement to use ${late}.`;
}

/**
 * A year shorter than 12 months is annualised in every figure of the memo (ratios, the summary table, the charts, the rating, the
 * scenarios and the valuation). Returns a note for the "Read this first" list, or null when every year is a full year.
 */
export function interimYearNote(company: Company, analysis: Analysis): string | null {
  const parts: string[] = [];
  analysis.years.forEach((y, i) => {
    const m = analysis.months[i];
    if (m < 12 && analysis.hasData[i]) parts.push(`${y} covers ${m} months`);
  });
  if (parts.length === 0) return null;
  void company;
  return `${parts.join('; ')}. Its income statement and cash flow figures are annualised (multiplied by 12 over the months) in every ratio and table in this memo, and in the rating, scenarios and valuation. Balance sheet figures are as reported. No allowance is made for seasonality, so treat annualised growth with care.`;
}
