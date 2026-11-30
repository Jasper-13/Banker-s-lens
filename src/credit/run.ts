import type { Analysis, Company } from '../engine/types';
import { annualised } from '../engine/company';
import { FIELD_BY_KEY } from '../engine/fields';
import { METRIC_BY_KEY } from '../engine/metrics';
import { INDICATOR_BY_KEY } from '../macro/indicators';
import { evaluate, type Env } from './calc';
import { CALCS } from './defs';
import { resolveInputs } from './inputs';
import { resolveParams, tableRows, type ParamOverrides } from './params';

export interface CreditResult {
  /** Latest year that has data, or null if none. The financial ratios used come from this year. */
  year: number | null;
  yearIndex: number;
  inputs: Record<string, number | null>;
  params: Record<string, number>;
  /** calc key -> value (null is n.m.) */
  values: Record<string, number | null>;
}

/** Index of the latest year that has any data, or -1. */
export function latestDataIndex(analysis: Analysis): number {
  for (let i = analysis.hasData.length - 1; i >= 0; i--) if (analysis.hasData[i]) return i;
  return -1;
}

/**
 * The year every other module assesses: the latest year with data AND a revenue figure, so a latest year that has only a balance
 * sheet (found on real data: Meyer Plc, December 2025) is not scored with most of its factors n.m. Falls back to the latest year
 * with any data when no year has revenue, and -1 when there is no data. The credit scorecard, pro-forma tests, scenarios, valuation,
 * the screen, the memos and the fixed Excel columns all use this one function.
 */
export function latestIndex(analysis: Analysis): number {
  const lastData = latestDataIndex(analysis);
  for (let i = lastData; i >= 0; i--) {
    if (analysis.hasData[i] && analysis.metrics.gross_profit?.[i] !== null && analysis.metrics.gross_profit?.[i] !== undefined) return i;
  }
  return lastData;
}

/**
 * macro: the value in use for each macro indicator (see macroValues in src/macro/indicators.ts).
 * Leave it out and every indicator is n.m., so the cost of funds parameter is used as in Phase 2.
 */
export function runCredit(company: Company, analysis: Analysis, overrides?: ParamOverrides, macro?: Record<string, number | null>): CreditResult {
  company = annualised(company);
  const yi = latestIndex(analysis);
  const year = yi >= 0 ? analysis.years[yi] : null;
  const inputs = resolveInputs(company.credit);
  const params = resolveParams(overrides);
  const values: Record<string, number | null> = {};

  const env: Env = {
    ref(name) {
      const dot = name.indexOf('.');
      const ns = name.slice(0, dot);
      const key = name.slice(dot + 1);
      switch (ns) {
        case 'in':
          if (!(key in inputs)) throw new Error(`Unknown credit input ${key}`);
          return inputs[key];
        case 'p':
          if (!(key in params)) throw new Error(`Unknown parameter ${key}`);
          return params[key];
        case 'm': {
          if (!METRIC_BY_KEY[key]) throw new Error(`Unknown metric ${key}`);
          return yi >= 0 ? (analysis.metrics[key]?.[yi] ?? null) : null;
        }
        case 'f': {
          if (!FIELD_BY_KEY[key]) throw new Error(`Unknown field ${key}`);
          return year === null ? null : (company.data[String(year)]?.[key] ?? 0);
        }
        case 'c':
          if (!(key in values)) throw new Error(`Calc ${key} used before it is defined`);
          return values[key];
        case 'k':
          if (!INDICATOR_BY_KEY[key]) throw new Error(`Unknown macro indicator ${key}`);
          return macro?.[key] ?? null;
        case 'x':
          if (key === 'hasdata') return yi >= 0 ? 1 : 0;
          throw new Error(`Unknown special ${key}`);
        default:
          throw new Error(`Bad reference ${name}`);
      }
    },
    tbl(table, col, idx) {
      if (idx < 1 || idx > tableRows(table)) return null;
      const v = params[`${table}.${idx}.${col}`];
      if (v === undefined) throw new Error(`Unknown table cell ${table}.${idx}.${col}`);
      return v;
    },
  };

  for (const c of CALCS) values[c.key] = evaluate(c.expr, env);
  return { year, yearIndex: yi, inputs, params, values };
}
