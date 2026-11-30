import { annualised, monthsOf } from './company';
import { evaluate, type EvalCtx } from './expr';
import { evaluateFlags, FLAG_RULES } from './flags';
import { METRICS } from './metrics';
import type { Analysis, Company, FlagRule } from './types';

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function yearHasData(company: Company, year: number): boolean {
  const row = company.data[String(year)];
  return !!row && Object.values(row).some(isNum);
}

/** Run every metric and flag rule over a company. Pure and deterministic. */
export function analyze(input: Company, rules: FlagRule[] = FLAG_RULES): Analysis {
  const company = annualised(input); // a year shorter than 12 months is scaled to a full year first (see annualised)
  const years = company.years;
  const hasData = years.map((y) => yearHasData(company, y));
  const metrics: Record<string, (number | null)[]> = {};

  const raw = (key: string, yi: number): number | null => {
    if (yi < 0 || yi >= years.length || !hasData[yi]) return null;
    const v = company.data[String(years[yi])]?.[key];
    return isNum(v) ? v : null;
  };

  const ctx: EvalCtx = {
    field: (key, yi) => {
      if (yi < 0 || yi >= years.length || !hasData[yi]) return null;
      return raw(key, yi) ?? 0;
    },
    fieldStrict: (key, yi) => raw(key, yi),
    metric: (key, yi) => {
      if (yi < 0 || yi >= years.length) return null;
      return metrics[key]?.[yi] ?? null;
    },
  };

  for (const def of METRICS) {
    metrics[def.key] = years.map((_, yi) => (hasData[yi] ? evaluate(def.expr, ctx, yi) : null));
  }

  return { years, months: years.map((y) => monthsOf(company, y)), hasData, metrics, flags: evaluateFlags(years, metrics, rules) };
}
