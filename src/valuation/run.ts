import { evaluate, type Env } from '../credit/calc';
import { annualised } from '../engine/company';
import { FIELD_BY_KEY } from '../engine/fields';
import { METRIC_BY_KEY } from '../engine/metrics';
import type { Analysis, Company } from '../engine/types';
import { latestIndex } from '../credit/run';
import { resolveParams, tableRows, type ParamOverrides } from '../credit/params';
import { V_CALCS } from './defs';
import { resolveValuation, windowRange } from './inputs';

export interface ValuationResult {
  /** Latest year that has data, or null. The valuation date is the end of this year. */
  year: number | null;
  yearIndex: number;
  inputs: Record<string, number | null>;
  params: Record<string, number>;
  /** calc key -> value (null is n.m.) */
  values: Record<string, number | null>;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** One statistic of a metric over the last three years (see windowRange). Years with no figure are left out. */
export function windowStat(analysis: Analysis, metric: string, stat: string): number | null {
  const { start, end } = windowRange(analysis);
  const vals: number[] = [];
  for (let i = start; i <= end; i++) {
    const v = analysis.metrics[metric]?.[i];
    if (isNum(v)) vals.push(v);
  }
  switch (stat) {
    case 'n':
      return vals.length;
    case 'avg':
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    case 'min':
      return vals.length ? Math.min(...vals) : null;
    case 'pos':
      return vals.length ? vals.filter((v) => v > 0).length : null;
    default:
      throw new Error(`Unknown statistic ${stat}`);
  }
}

/** Number of years that have any data. */
export function yearsWithData(analysis: Analysis): number {
  return analysis.hasData.filter(Boolean).length;
}

/** The evaluation environment for one company: how every reference name resolves to a number or n.m. */
export function valuationEnv(company: Company, analysis: Analysis, overrides?: ParamOverrides) {
  company = annualised(company);
  const yi = latestIndex(analysis);
  const year = yi >= 0 ? analysis.years[yi] : null;
  const inputs = resolveValuation(company.valuation);
  const params = resolveParams(overrides);
  const values: Record<string, number | null> = {};

  const env: Env = {
    ref(name) {
      const dot = name.indexOf('.');
      const ns = name.slice(0, dot);
      const key = name.slice(dot + 1);
      switch (ns) {
        case 'vi':
          if (!(key in inputs)) throw new Error(`Unknown valuation input ${key}`);
          return inputs[key];
        case 'p':
          if (!(key in params)) throw new Error(`Unknown parameter ${key}`);
          return params[key];
        case 'm': {
          if (!METRIC_BY_KEY[key]) throw new Error(`Unknown metric ${key}`);
          return yi >= 0 ? (analysis.metrics[key]?.[yi] ?? null) : null;
        }
        case 'mp': {
          if (!METRIC_BY_KEY[key]) throw new Error(`Unknown metric ${key}`);
          return yi >= 1 ? (analysis.metrics[key]?.[yi - 1] ?? null) : null;
        }
        case 'f': {
          if (!FIELD_BY_KEY[key]) throw new Error(`Unknown field ${key}`);
          return year === null ? null : (company.data[String(year)]?.[key] ?? 0);
        }
        case 'a': {
          const d = key.indexOf('.');
          const stat = key.slice(0, d);
          const metric = key.slice(d + 1);
          if (!METRIC_BY_KEY[metric]) throw new Error(`Unknown metric ${metric}`);
          return windowStat(analysis, metric, stat);
        }
        case 'c':
          if (!(key in values)) throw new Error(`Calc ${key} used before it is defined`);
          return values[key];
        case 'x':
          if (key === 'hasdata') return yi >= 0 ? 1 : 0;
          if (key === 'nyears') return yearsWithData(analysis);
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
  return { env, inputs, params, values, year, yearIndex: yi };
}

/** Evaluate every valuation and screen calculation for one company. Pure and deterministic. */
export function runValuation(company: Company, analysis: Analysis, overrides?: ParamOverrides): ValuationResult {
  const { env, inputs, params, values, year, yearIndex } = valuationEnv(company, analysis, overrides);
  for (const c of V_CALCS) values[c.key] = evaluate(c.expr, env);
  return { year, yearIndex, inputs, params, values };
}

/** The value of each named reference for one company, after every calculation has been worked out. */
export function leafValues(company: Company, analysis: Analysis, overrides: ParamOverrides | undefined, names: string[]): Record<string, number | null> {
  const { env, values } = valuationEnv(company, analysis, overrides);
  for (const c of V_CALCS) values[c.key] = evaluate(c.expr, env);
  return Object.fromEntries(names.map((n) => [n, env.ref(n)]));
}
