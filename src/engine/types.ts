import type { MemoLog } from '../memo/changelog';
import type { MemoNotes } from '../memo/types';
import type { ExtractionBatch } from '../extract/types';
/**
 * Core types for the BankerLens calculation engine.
 *
 * Design rule: every number the app shows is produced by a Metric whose
 * definition is an Expr tree. The same tree is (a) evaluated in TypeScript for
 * the screen and (b) rendered into a live Excel formula for export. One
 * definition, two outputs, so the two can never drift apart.
 */

/** 'xnc' is a multiple where a negative value reads "Net cash" (net debt to EBITDA). */
export type Fmt = 'money' | 'pct' | 'x' | 'xnc' | 'days' | 'score';

export interface SectionDef {
  id: string;
  title: string;
}

export interface FieldDef {
  /** Stable code. Used in storage, Excel import and formulas. Never rename. */
  key: string;
  label: string;
  section: string;
  /** Short entry guidance shown as a tooltip and in the Excel template. */
  hint?: string;
  /** True for a figure earned over the period (income statement and cash flow lines). A year shorter than 12 months is annualised for these. */
  flow?: boolean;
}

export type Expr =
  | { k: 'num'; v: number }
  /** Input field. Blank counts as 0 in a year that has data. strict = blank gives n.m. */
  | { k: 'field'; key: string; lag: 0 | 1; strict?: boolean }
  /** Another metric (must be defined earlier in the metric list). */
  | { k: 'metric'; key: string; lag: 0 | 1 }
  /** Average of opening and closing balance. Falls back to closing when no prior year. */
  | { k: 'avg'; src: 'field' | 'metric'; key: string }
  | { k: 'bin'; op: '+' | '-' | '*' | '/'; a: Expr; b: Expr }
  /** a / b only when b is strictly positive, otherwise n.m. */
  | { k: 'divp'; a: Expr; b: Expr }
  | { k: 'abs'; a: Expr }
  /** The amount when it is above zero, otherwise 0. n.m. stays n.m. */
  | { k: 'pos'; a: Expr };

export interface MetricDef {
  key: string;
  label: string;
  group: string;
  fmt: Fmt;
  expr: Expr;
  /** Plain-language meaning, shown in the app and on the Definitions sheet. */
  desc: string;
}

export type Severity = 'high' | 'medium' | 'low';

export interface FlagRule {
  id: string;
  label: string;
  metric: string;
  op: '<' | '>';
  threshold: number;
  /** Optional inclusive lower bound, used to carve out a band (for example a grey zone). */
  lo?: number;
  severity: Severity;
}

export interface FlagHit {
  ruleId: string;
  label: string;
  severity: Severity;
  metric: string;
  year: number;
  value: number;
}

/** Credit assessment inputs for one company (see src/credit/inputs.ts). Only entered values are stored. */
export interface CreditData {
  v: Record<string, number>;
  /** Why the analyst override was applied, or any other note for the file. */
  reason: string;
}

/** Phase 5: valuation inputs for one company (see src/valuation/inputs.ts). Only entered values are stored. */
export interface ValuationData {
  v: Record<string, number>;
  /** Source and as-of date of the risk-free rate and of the share price. Empty when not entered. */
  text: Record<string, string>;
}

/** Phase 7: appraisal inputs for one company (see src/appraisal/inputs.ts). Only entered values are stored. */
export interface AppraisalData {
  /** Typed numbers: horizon, hurdle and Treasury bill assumptions. */
  v: Record<string, number>;
  /** Cash flow by year, keyed "0", "1", and so on. Year 0 is today. Missing means nothing entered. */
  flows: Record<string, number>;
  /** Source and as-of date of a typed Treasury bill rate. */
  text: Record<string, string>;
}

export interface Company {
  id: string;
  name: string;
  sector: string;
  currency: string;
  unit: string;
  notes: string;
  /** Consecutive fiscal years, ascending. */
  years: number[];
  /** year (as string) -> field key -> value. Missing key means blank. */
  data: Record<string, Record<string, number>>;
  /** Months covered by a year that is not a full 12 (an interim). year (as string) -> 1 to 11. Absent means every year is 12 months. */
  months?: Record<string, number>;
  /** Set only on the annualised view made by annualised(). Never stored. */
  annualised?: boolean;
  /** Phase 2: credit inputs. Absent until the analyst opens the Credit tab. */
  credit?: CreditData;
  /** Phase 3: exposure to the scenario shocks (dollar linked costs and revenue, foreign and floating rate debt). */
  exposure?: { v: Record<string, number> };
  /** Phase 5: valuation inputs (market data, forecast drivers, discount rate, governance scores). */
  valuation?: ValuationData;
  /** Phase 6: figures read from a PDF that are waiting for the user to accept them. Not used by any calculation. */
  extraction?: ExtractionBatch;
  /** Phase 6: the analyst's own words for the credit memo. */
  memo?: MemoNotes;
  /** Phase 7 polish: the recorded versions of the memos and what changed in the inputs between them. */
  memoLog?: MemoLog;
  /** Phase 7: investment appraisal and the Treasury bill comparison. */
  appraisal?: AppraisalData;
}

export interface Analysis {
  years: number[];
  /** Months covered by each year (12 unless the company has an interim year). The figures are annualised to 12 months. */
  months: number[];
  hasData: boolean[];
  /** metric key -> value per year (null means not meaningful or no data). */
  metrics: Record<string, (number | null)[]>;
  flags: FlagHit[];
}
