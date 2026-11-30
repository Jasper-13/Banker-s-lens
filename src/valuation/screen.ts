import { analyze } from '../engine/analyze';
import { annualised } from '../engine/company';
import type { Company } from '../engine/types';
import { fmtCalc } from '../credit/format';
import type { ParamOverrides } from '../credit/params';
import { GATES, GEM_FACTORS, V_CALC_BY_KEY } from './defs';
import { runValuation, type ValuationResult } from './run';

/**
 * The cash flow screen across companies. Every number comes from the same calculation list as the Valuation tab
 * (src/valuation/defs.ts), so a score here is the score on the company's own Valuation sheet. This file only sorts,
 * labels and words the reasons. It is a ranking aid: it says which companies look strongest on the numbers entered,
 * not what will happen to a share price.
 */
export type ScreenStatus = 'ranked' | 'gated' | 'not_ranked';

export interface FactorLine {
  n: number;
  short: string;
  label: string;
  value: number | null;
  score: number | null;
  points: number | null;
  /** Share of the total weight, 0 to 1. */
  weight: number;
  shown: string;
}

export interface ScreenRow {
  id: string;
  name: string;
  year: number | null;
  result: ValuationResult;
  status: ScreenStatus;
  /** 0 to 100, or null when the company has no data. */
  score: number | null;
  /** Place among the ranked companies, or null. Companies with the same score share a place. */
  rank: number | null;
  /** True when another ranked company has the same score. */
  tied: boolean;
  gatesFailed: number;
  gatesTested: number;
  failedGates: string[];
  factors: FactorLine[];
  /** Plain-words reasons: what drives the score up, what holds it down, and what is missing. */
  strengths: string[];
  concerns: string[];
  notes: string[];
}

const v = (r: ValuationResult, k: string): number | null => r.values[k] ?? null;

function factorLines(r: ValuationResult): FactorLine[] {
  const wsum = v(r, 'gw_sum') ?? 0;
  return GEM_FACTORS.map((f, i) => {
    const n = i + 1;
    const value = v(r, f.calc);
    return {
      n,
      short: f.short,
      label: V_CALC_BY_KEY[f.calc].label.replace(/^Factor \d+ value: /, ''),
      value,
      score: v(r, `gf${n}_s`),
      points: v(r, `gf${n}_p`),
      weight: wsum > 0 ? (r.params[`gem.${n}.w`] ?? 0) / wsum : 0,
      shown: fmtCalc(f.fmt, value),
    };
  });
}

function reasons(r: ValuationResult, lines: FactorLine[], failedGates: string[], status: ScreenStatus): Pick<ScreenRow, 'strengths' | 'concerns' | 'notes'> {
  const strengths: string[] = [];
  const concerns: string[] = [];
  const notes: string[] = [];
  const byWeight = [...lines].sort((a, b) => b.weight - a.weight || a.n - b.n);
  for (const l of byWeight) {
    if (l.value === null || l.score === null) continue;
    if (l.score >= 4 && l.weight > 0 && strengths.length < 3) strengths.push(`${cap(l.short)} ${l.shown} (score ${l.score.toFixed(1)} of 5)`);
  }
  for (const l of byWeight) {
    if (l.value === null || l.score === null) continue;
    if (l.score <= 2 && l.weight > 0 && concerns.length < 3) concerns.push(`${cap(l.short)} ${l.shown} (score ${l.score.toFixed(1)} of 5)`);
  }
  for (const g of failedGates) concerns.push(`Fails the gate: ${g}`);
  if (status === 'not_ranked') {
    if (v(r, 'gem_avg') === null) notes.push('No financial data entered, so there is nothing to score.');
    else notes.push('Not enough years of data to rank, see the Gem screen parameters.');
  }
  if (v(r, 'prov_mkt') === 1) notes.push('No share price and share count, so the cash flow yield uses the neutral score.');
  if (v(r, 'prov_dcf') === 1) notes.push('No DCF comparison, so that factor uses the neutral score.');
  const un = v(r, 'gov_unscored') ?? 0;
  if (un > 0) notes.push(`${un} governance factor${un === 1 ? '' : 's'} not scored, so the neutral score is used.`);
  return { strengths, concerns, notes };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Score one company and word the reasons. */
export function screenCompany(input: Company, overrides?: ParamOverrides): Omit<ScreenRow, 'rank' | 'tied'> {
  const company = annualised(input);
  const analysis = analyze(company);
  const result = runValuation(company, analysis, overrides);
  const failedGates = GATES.filter((g) => v(result, g.calc) === 0).map((g) => g.short);
  const hist = v(result, 'gt_hist');
  const avg = v(result, 'gem_avg');
  const hardGate = (result.params.gate_hard ?? 1) >= 1;
  const status: ScreenStatus = avg === null || hist === 0 ? 'not_ranked' : failedGates.length > 0 && hardGate ? 'gated' : 'ranked';
  const factors = factorLines(result);
  return {
    id: company.id,
    name: company.name || 'Untitled',
    year: result.year,
    result,
    status,
    score: v(result, 'gem_score'),
    gatesFailed: v(result, 'gates_failed') ?? 0,
    gatesTested: v(result, 'gates_tested') ?? 0,
    failedGates,
    factors,
    ...reasons(result, factors, failedGates, status),
  };
}

const ORDER: Record<ScreenStatus, number> = { ranked: 0, gated: 1, not_ranked: 2 };

/**
 * Score every company and sort: ranked companies first by score, then those that fail a gate, then those that cannot
 * be ranked. Equal scores share a place and are listed by name so the order never jumps about.
 */
export function runScreen(companies: Company[], overrides?: ParamOverrides): ScreenRow[] {
  const rows = companies.map((c) => screenCompany(c, overrides));
  rows.sort((a, b) => ORDER[a.status] - ORDER[b.status] || (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
  // Competition ranking: companies with the same score share a place and the next place is skipped (1, 1, 3). Scores are
  // compared to six decimals, the same as the Excel rank formula, so float noise never splits a tie.
  const key = (s: number | null) => Math.round((s ?? -1) * 1e6);
  const ranked = rows.filter((r) => r.status === 'ranked');
  return rows.map((r) => {
    if (r.status !== 'ranked') return { ...r, rank: null, tied: false };
    const same = ranked.filter((o) => key(o.score) === key(r.score)).length;
    return { ...r, rank: 1 + ranked.filter((o) => key(o.score) > key(r.score)).length, tied: same > 1 };
  });
}
