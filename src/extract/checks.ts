import { analyze } from '../engine/analyze';
import { setValue } from '../engine/company';
import type { Company } from '../engine/types';
import { ensureYear } from './stage';

/**
 * Year level checks on the figures as they would stand if every waiting figure were accepted: does the balance sheet
 * balance, and does computed profit match reported profit. The same two tests as the Red flags tab (0.5 percent).
 * Returns year -> messages. A year with no problem is absent.
 */
export function yearChecks(c: Company): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (!c.extraction) return out;
  let trial: Company | null = c;
  for (const [y, row] of Object.entries(c.extraction.cells)) {
    trial = trial && ensureYear(trial, Number(y));
    if (!trial) return out;
    for (const [k, cell] of Object.entries(row)) trial = setValue(trial, Number(y), k, cell.value);
  }
  if (!trial) return out;
  const a = analyze(trial);
  for (const y of Object.keys(c.extraction.cells)) {
    const i = trial.years.indexOf(Number(y));
    if (i < 0 || !a.hasData[i]) continue;
    const msgs: string[] = [];
    const bal = a.metrics.balance_gap_pct?.[i];
    if (bal !== null && bal !== undefined && bal > 0.005) msgs.push(`The balance sheet does not balance: the gap is ${(bal * 100).toFixed(1)}% of assets. A figure is probably missing or misread.`);
    const ni = a.metrics.ni_gap_pct?.[i];
    if (ni !== null && ni !== undefined && ni > 0.005) msgs.push(`Computed profit differs from reported profit by ${(ni * 100).toFixed(1)}% of revenue. A line of the income statement is probably missing or misread.`);
    if (msgs.length) out[y] = msgs;
  }
  return out;
}
