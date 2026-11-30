import { GEM_FACTORS } from '../valuation/defs';
import type { ScreenRow } from '../valuation/screen';

function q(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const BOM = '﻿'; // lets Excel open UTF-8 CSV correctly
const STATUS: Record<ScreenRow['status'], string> = { ranked: 'Ranked', gated: 'Fails a gate', not_ranked: 'Not ranked' };

/**
 * The ranking as CSV with raw numbers (n.m. is an empty cell): rank, company, status, score, gates failed, the failed
 * gates, then each factor's value and score, then the reasons in words.
 */
export function screenToCsv(rows: ScreenRow[]): string {
  const head = ['Rank', 'Company', 'Status', 'Screen score (0 to 100)', 'Gates failed', 'Failed gates'];
  GEM_FACTORS.forEach((f, i) => head.push(`Factor ${i + 1} value: ${f.short}`, `Factor ${i + 1} score`));
  head.push('Strengths', 'Concerns', 'Notes');
  const lines = [head.map(q).join(',')];
  for (const r of rows) {
    const cells: (string | number | null)[] = [r.rank, r.name, STATUS[r.status], r.score, r.gatesFailed, r.failedGates.join('; ')];
    for (const f of r.factors) cells.push(f.value, f.score);
    cells.push(r.strengths.join('; '), r.concerns.join('; '), r.notes.join(' '));
    lines.push(cells.map(q).join(','));
  }
  return BOM + lines.join('\r\n') + '\r\n';
}
