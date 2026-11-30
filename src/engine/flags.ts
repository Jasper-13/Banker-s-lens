import type { FlagHit, FlagRule } from './types';

/**
 * Default red-flag rules. These are generic screening thresholds, NOT policy.
 * Tune them to the sector and to your bank's credit policy. The Excel export
 * writes the thresholds into editable cells, so they can be changed there too.
 *
 * Each rule fires for a year when: metric <op> threshold (and metric >= lo, if lo is set).
 * A metric that is n.m. never fires.
 */
export const FLAG_RULES: FlagRule[] = [
  // Solvency and distress
  { id: 'tnw_negative', label: 'Tangible net worth is negative', metric: 'tnw', op: '<', threshold: 0, severity: 'high' },
  { id: 'ebitda_negative', label: 'EBITDA is negative', metric: 'ebitda', op: '<', threshold: 0, severity: 'high' },
  { id: 'z_distress', label: "Altman Z'' in the distress zone (below 1.1)", metric: 'altman_z', op: '<', threshold: 1.1, severity: 'high' },
  { id: 'z_grey', label: "Altman Z'' in the grey zone (1.1 to 2.6)", metric: 'altman_z', op: '<', threshold: 2.6, lo: 1.1, severity: 'medium' },

  // Debt service
  { id: 'interest_cover_low', label: 'EBIT interest cover below 1.5x', metric: 'interest_cover', op: '<', threshold: 1.5, severity: 'high' },
  { id: 'dscr_low', label: 'DSCR (EBITDA basis) below 1.25x', metric: 'dscr', op: '<', threshold: 1.25, severity: 'high' },
  { id: 'cash_dscr_low', label: 'DSCR (cash basis) below 1.0x', metric: 'cash_dscr', op: '<', threshold: 1.0, severity: 'high' },

  // Leverage and liquidity
  { id: 'nd_ebitda_high', label: 'Net debt above 3.5x EBITDA', metric: 'net_debt_to_ebitda', op: '>', threshold: 3.5, severity: 'high' },
  { id: 'de_high', label: 'Borrowings above 2.0x equity', metric: 'debt_to_equity', op: '>', threshold: 2.0, severity: 'medium' },
  { id: 'current_low', label: 'Current ratio below 1.0x', metric: 'current_ratio', op: '<', threshold: 1.0, severity: 'medium' },

  // Earnings and cash quality
  { id: 'net_loss', label: 'Net loss for the year', metric: 'net_income', op: '<', threshold: 0, severity: 'medium' },
  { id: 'interest_income_dependence', label: 'Finance income is more than half of profit before tax', metric: 'fin_income_share_pbt', op: '>', threshold: 0.5, severity: 'medium' },
  { id: 'related_cash_high', label: 'More than half of cash is with related parties or non-bank institutions', metric: 'related_cash_share', op: '>', threshold: 0.5, severity: 'medium' },
  { id: 'revenue_decline', label: 'Revenue declined', metric: 'revenue_growth', op: '<', threshold: 0, severity: 'medium' },
  { id: 'fcf_negative', label: 'Free cash flow is negative', metric: 'fcf', op: '<', threshold: 0, severity: 'medium' },
  { id: 'cash_conversion_low', label: 'Operating cash flow below 60% of EBITDA', metric: 'cfo_to_ebitda', op: '<', threshold: 0.6, severity: 'medium' },
  { id: 'cfo_ni_low', label: 'Operating cash flow below 0.8x profit after tax', metric: 'cfo_to_ni', op: '<', threshold: 0.8, severity: 'medium' },
  { id: 'dso_high', label: 'Receivable days above 90', metric: 'dso', op: '>', threshold: 90, severity: 'low' },

  // Data quality (so bad inputs are caught before anyone relies on the ratios)
  { id: 'balance_gap', label: 'Balance sheet does not balance (gap above 0.5% of assets)', metric: 'balance_gap_pct', op: '>', threshold: 0.005, severity: 'high' },
  { id: 'ni_mismatch', label: 'Computed profit differs from reported profit (above 0.5% of revenue)', metric: 'ni_gap_pct', op: '>', threshold: 0.005, severity: 'medium' },
];

export function ruleFires(rule: FlagRule, value: number | null): boolean {
  if (value === null) return false;
  if (rule.lo !== undefined && value < rule.lo) return false;
  return rule.op === '<' ? value < rule.threshold : value > rule.threshold;
}

export function evaluateFlags(years: number[], metrics: Record<string, (number | null)[]>, rules: FlagRule[] = FLAG_RULES): FlagHit[] {
  const hits: FlagHit[] = [];
  for (const rule of rules) {
    const series = metrics[rule.metric];
    if (!series) continue;
    years.forEach((year, yi) => {
      const value = series[yi];
      if (value !== null && ruleFires(rule, value)) {
        hits.push({ ruleId: rule.id, label: rule.label, severity: rule.severity, metric: rule.metric, year, value });
      }
    });
  }
  return hits;
}
