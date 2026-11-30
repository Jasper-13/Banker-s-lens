import type { CalcFmt } from '../credit/format';
import type { ScenarioRun } from './run';

/**
 * The comparison table shown on the Scenarios tab and at the top of the Scenarios sheet. One list for
 * both, so the screen and the workbook always show the same lines in the same order.
 * better: which direction is an improvement, used for the colour of the change against Base.
 */
export interface SummaryRow {
  key: string;
  label: string;
  src: 'stress' | 'metric' | 'credit';
  /** Key in the stress calcs, the metric list or the credit calcs, depending on src. */
  ref: string;
  fmt: CalcFmt;
  better: 'high' | 'low' | null;
}

export const SUMMARY: SummaryRow[] = [
  { key: 'revenue', label: 'Revenue', src: 'stress', ref: 'revenue_s', fmt: 'money', better: 'high' },
  { key: 'ebitda', label: 'EBITDA', src: 'metric', ref: 'ebitda', fmt: 'money', better: 'high' },
  { key: 'ebitda_margin', label: 'EBITDA margin', src: 'metric', ref: 'ebitda_margin', fmt: 'pct', better: 'high' },
  { key: 'net_income', label: 'Profit after tax', src: 'metric', ref: 'net_income', fmt: 'money', better: 'high' },
  { key: 'cash', label: 'Cash and cash equivalents (negative is a funding gap)', src: 'stress', ref: 'cash_s', fmt: 'money', better: 'high' },
  { key: 'nd_ebitda', label: 'Net debt to EBITDA', src: 'metric', ref: 'net_debt_to_ebitda', fmt: 'x', better: 'low' },
  { key: 'icr', label: 'Interest cover (EBIT)', src: 'metric', ref: 'interest_cover', fmt: 'x', better: 'high' },
  { key: 'dscr', label: 'DSCR (EBITDA basis)', src: 'metric', ref: 'dscr', fmt: 'x', better: 'high' },
  { key: 'grade', label: 'Internal grade', src: 'credit', ref: 'grade', fmt: 'grade', better: 'low' },
  { key: 'pd12', label: '12-month PD', src: 'credit', ref: 'pd12', fmt: 'pct2', better: 'low' },
  { key: 'stage', label: 'IFRS 9 stage', src: 'credit', ref: 'stage', fmt: 'stage', better: 'low' },
  { key: 'ecl', label: 'IFRS 9 expected credit loss', src: 'credit', ref: 'ecl', fmt: 'money', better: 'low' },
  { key: 'min_rate', label: 'Minimum rate to meet the return target', src: 'credit', ref: 'min_rate', fmt: 'pct2', better: 'low' },
  { key: 'raroc', label: 'RAROC at the proposed rate', src: 'credit', ref: 'raroc', fmt: 'pct', better: 'high' },
  { key: 'pf_lev', label: 'Pro-forma net debt to EBITDA with the new facility', src: 'credit', ref: 'pf_lev', fmt: 'x', better: 'low' },
  { key: 'ck_fail', label: 'Policy and CBN checks failed', src: 'credit', ref: 'ck_fail', fmt: 'int', better: 'low' },
];

export function summaryValue(row: SummaryRow, run: ScenarioRun): number | null {
  if (row.src === 'stress') return run.values[row.ref] ?? null;
  if (row.src === 'credit') return run.credit.values[row.ref] ?? null;
  return run.yearIndex < 0 ? null : (run.analysis.metrics[row.ref]?.[run.yearIndex] ?? null);
}
