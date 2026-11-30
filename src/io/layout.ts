import { FIELDS, SECTIONS } from '../engine/fields';
import { GROUPS, METRICS } from '../engine/metrics';
import { FLAG_RULES } from '../engine/flags';

/**
 * Shared Excel sheet layout. Export and import both use this, so a workbook
 * the app wrote can always be read back. Changing it breaks old workbooks.
 *
 * Inputs / Analysis sheets: column A label, column B code or unit, years from column C.
 * Flags sheet: A check, B metric, C severity, D operator, E threshold, F lower bound, years from column G.
 */
export const SHEET_INPUTS = 'Inputs';
export const SHEET_ANALYSIS = 'Analysis';
export const SHEET_FLAGS = 'Flags';
export const SHEET_DEFS = 'Definitions';

export const HEADER_ROW = 8;
export const FIRST_YEAR_COL = 3; // column C
export const FLAG_FIRST_YEAR_COL = 7; // column G

export function colLetter(col: number): string {
  let s = '';
  let c = col;
  while (c > 0) {
    const r = (c - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    c = Math.floor((c - 1) / 26);
  }
  return s;
}

export interface RowMap {
  /** key -> row number */
  rows: Record<string, number>;
  /** section or group title -> row number of its header line */
  headers: { title: string; row: number }[];
  first: number;
  last: number;
}

export function inputsLayout(): RowMap {
  const rows: Record<string, number> = {};
  const headers: { title: string; row: number }[] = [];
  let r = HEADER_ROW + 1;
  for (const s of SECTIONS) {
    headers.push({ title: s.title, row: r++ });
    for (const fld of FIELDS.filter((x) => x.section === s.id)) rows[fld.key] = r++;
  }
  return { rows, headers, first: HEADER_ROW + 1, last: r - 1 };
}

export function analysisLayout(): RowMap {
  const rows: Record<string, number> = {};
  const headers: { title: string; row: number }[] = [];
  let r = HEADER_ROW + 1;
  for (const g of GROUPS) {
    headers.push({ title: g, row: r++ });
    for (const m of METRICS.filter((x) => x.group === g)) rows[m.key] = r++;
  }
  return { rows, headers, first: HEADER_ROW + 1, last: r - 1 };
}

export function flagsLayout(): { rows: Record<string, number>; first: number; last: number } {
  const rows: Record<string, number> = {};
  let r = HEADER_ROW + 1;
  for (const rule of FLAG_RULES) rows[rule.id] = r++;
  return { rows, first: HEADER_ROW + 1, last: r - 1 };
}
