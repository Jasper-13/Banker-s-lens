import { defaultYears, FIELDS } from './fields';
import type { Company } from './types';

export function newId(): string {
  return 'c_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

export function emptyCompany(name = 'New company'): Company {
  const years = defaultYears();
  return {
    id: newId(),
    name,
    sector: '',
    currency: 'NGN',
    unit: 'millions',
    notes: '',
    years,
    data: Object.fromEntries(years.map((y) => [String(y), {}])),
  };
}

export function setValue(company: Company, year: number, key: string, value: number | null): Company {
  const row = { ...(company.data[String(year)] ?? {}) };
  if (value === null) delete row[key];
  else row[key] = value;
  return { ...company, data: { ...company.data, [String(year)]: row } };
}

export function addYearAfter(company: Company): Company {
  const y = company.years[company.years.length - 1] + 1;
  return { ...company, years: [...company.years, y], data: { ...company.data, [String(y)]: company.data[String(y)] ?? {} } };
}

export function addYearBefore(company: Company): Company {
  const y = company.years[0] - 1;
  return { ...company, years: [y, ...company.years], data: { ...company.data, [String(y)]: company.data[String(y)] ?? {} } };
}

/** Remove the oldest or latest year (keeps the range consecutive). At least one year always remains. */
export function removeEdgeYear(company: Company, edge: 'first' | 'last'): Company {
  if (company.years.length <= 1) return company;
  const years = edge === 'first' ? company.years.slice(1) : company.years.slice(0, -1);
  const removed = edge === 'first' ? company.years[0] : company.years[company.years.length - 1];
  const data = { ...company.data };
  delete data[String(removed)];
  return { ...company, years, data };
}

/** A full year. */
export const FULL_YEAR_MONTHS = 12;

/** Months covered by one year: 12 unless the company says it is an interim. */
export function monthsOf(company: Pick<Company, 'months'>, year: number): number {
  const m = company.months?.[String(year)];
  return typeof m === 'number' && Number.isInteger(m) && m >= 1 && m < FULL_YEAR_MONTHS ? m : FULL_YEAR_MONTHS;
}

/** Clean a stored months map: whole numbers from 1 to 11 for years the company has. Returns undefined when nothing is left. */
export function sanitizeMonths(raw: unknown, years: number[]): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const y of years) {
    const m = (raw as Record<string, unknown>)[String(y)];
    if (typeof m === 'number' && Number.isInteger(m) && m >= 1 && m < FULL_YEAR_MONTHS) out[String(y)] = m;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Set the months for one year. 12 (or null) clears it. Returns a new company. */
export function setMonths(company: Company, year: number, months: number | null): Company {
  const next: Record<string, number> = { ...(company.months ?? {}) };
  if (months === null || months >= FULL_YEAR_MONTHS) delete next[String(year)];
  else if (Number.isInteger(months) && months >= 1) next[String(year)] = months;
  const clean = sanitizeMonths(next, company.years);
  const out = { ...company };
  if (clean) out.months = clean;
  else delete out.months;
  return out;
}

/**
 * The company as the analysis sees it: every income statement and cash flow figure of a year shorter than 12 months is scaled by
 * 12 / months, so ratios, days, returns, coverage, the rating, the scenarios, the valuation and the screen all work on a full-year
 * basis. Balance sheet figures are left alone. This is a straight annualisation: it does not adjust for seasonality. Returns the
 * same object when there is nothing to scale, and is safe to call twice (the result is marked and returned as it is).
 */
export function annualised(company: Company): Company {
  if (company.annualised) return company;
  if (!company.months || !company.years.some((y) => monthsOf(company, y) < FULL_YEAR_MONTHS)) return company;
  const flowKeys = FIELDS.filter((f) => f.flow).map((f) => f.key);
  const data: Record<string, Record<string, number>> = { ...company.data };
  for (const y of company.years) {
    const m = monthsOf(company, y);
    if (m >= FULL_YEAR_MONTHS) continue;
    const factor = FULL_YEAR_MONTHS / m;
    const row = { ...(company.data[String(y)] ?? {}) };
    for (const k of flowKeys) if (typeof row[k] === 'number') row[k] = row[k] * factor;
    data[String(y)] = row;
  }
  return { ...company, data, annualised: true };
}

/** "2026 (9M)" for an interim year, otherwise the year. */
export function yearLabel(year: number, months: number): string {
  return months < FULL_YEAR_MONTHS ? `${year} (${months}M)` : String(year);
}
