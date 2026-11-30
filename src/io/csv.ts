import { FIELDS, SECTIONS } from '../engine/fields';
import { GROUPS, METRICS } from '../engine/metrics';
import type { Analysis, Company } from '../engine/types';

function q(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const BOM = '﻿'; // lets Excel open UTF-8 CSV correctly

/** Inputs as CSV: Section, Line item, Code, one column per year. */
export function inputsToCsv(company: Company): string {
  const lines = [['Section', 'Line item', 'Code', ...company.years].map(q).join(',')];
  for (const s of SECTIONS) {
    for (const f of FIELDS.filter((x) => x.section === s.id)) {
      const vals = company.years.map((y) => company.data[String(y)]?.[f.key] ?? '');
      lines.push([s.title, f.label, f.key, ...vals].map(q).join(','));
    }
  }
  return BOM + lines.join('\r\n') + '\r\n';
}

/** Computed metrics as CSV with raw (unformatted) numbers; n.m. is an empty cell. */
export function analysisToCsv(company: Company, analysis: Analysis): string {
  const lines = [['Group', 'Metric', 'Code', ...company.years].map(q).join(',')];
  for (const g of GROUPS) {
    for (const m of METRICS.filter((x) => x.group === g)) {
      lines.push([g, m.label, m.key, ...analysis.metrics[m.key].map((v) => (v === null ? '' : v))].map(q).join(','));
    }
  }
  return BOM + lines.join('\r\n') + '\r\n';
}
