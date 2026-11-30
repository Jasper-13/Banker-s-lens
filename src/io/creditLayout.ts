import { CALCS, CALC_GROUPS } from '../credit/defs';
import { INPUT_DEFS, INPUT_GROUPS } from '../credit/inputs';
import { SCALARS, PARAM_GROUPS, TABLES } from '../credit/params';
import { HEADER_ROW } from './layout';

/**
 * Excel layout of the two Phase 2 sheets. Export and import share it. Changing it breaks old workbooks.
 *
 * Credit sheet: A item, B value, C code (the key, used on import), D notes. Header on row 8.
 * Credit parameters sheet: A item, B to G values, H basis, I as-of date, J source. Header on row 8.
 */
export const SHEET_CREDIT = 'Credit';
export const SHEET_CPARAMS = 'Credit parameters';

/** Quoted sheet name for use inside formulas. */
export const CPARAMS_REF = `'${SHEET_CPARAMS}'`;

export const CR_VALUE_COL = 2;
export const CR_CODE_COL = 3;
export const CR_NOTE_COL = 4;

export const CP_FIRST_VALUE_COL = 2;
export const CP_BASIS_COL = 8;
export const CP_ASOF_COL = 9;
export const CP_SOURCE_COL = 10;

/** Key results repeated at the top of the Credit sheet. */
export const SUMMARY_KEYS = ['grade', 'pd12', 'stage', 'ead', 'lgd', 'ecl', 'min_rate', 'raroc', 'ck_fail'];

/** Code used for the free-text note row on import. */
export const REASON_CODE = 'reason';

export interface CreditLayout {
  summaryRows: Record<string, number>;
  inputRows: Record<string, number>;
  reasonRow: number;
  calcRows: Record<string, number>;
  bands: { title: string; row: number }[];
  last: number;
}

export function creditLayout(): CreditLayout {
  const bands: { title: string; row: number }[] = [];
  const summaryRows: Record<string, number> = {};
  const inputRows: Record<string, number> = {};
  const calcRows: Record<string, number> = {};
  let r = HEADER_ROW + 1;
  bands.push({ title: 'Summary', row: r++ });
  for (const k of SUMMARY_KEYS) summaryRows[k] = r++;
  for (const g of INPUT_GROUPS) {
    bands.push({ title: `Inputs: ${g}`, row: r++ });
    for (const d of INPUT_DEFS.filter((x) => x.group === g)) inputRows[d.key] = r++;
  }
  const reasonRow = r++;
  for (const g of CALC_GROUPS) {
    bands.push({ title: g, row: r++ });
    for (const c of CALCS.filter((x) => x.group === g)) calcRows[c.key] = r++;
  }
  return { summaryRows, inputRows, reasonRow, calcRows, bands, last: r - 1 };
}

export interface TableLayout {
  titleRow: number;
  headerRow: number;
  firstRow: number;
  lastRow: number;
  /** column key -> column number */
  cols: Record<string, number>;
}

export interface ParamsLayout {
  scalarRows: Record<string, number>;
  tables: Record<string, TableLayout>;
  bands: { title: string; row: number }[];
  last: number;
}

export function paramsLayout(): ParamsLayout {
  const bands: { title: string; row: number }[] = [];
  const scalarRows: Record<string, number> = {};
  const tables: Record<string, TableLayout> = {};
  let r = HEADER_ROW + 1;
  for (const g of PARAM_GROUPS) {
    bands.push({ title: g, row: r++ });
    for (const s of SCALARS.filter((x) => x.group === g)) scalarRows[s.key] = r++;
    for (const t of TABLES.filter((x) => x.group === g)) {
      const titleRow = r++;
      const headerRow = r++;
      const firstRow = r;
      r += t.rows.length;
      const cols: Record<string, number> = {};
      t.cols.forEach((c, i) => (cols[c.key] = CP_FIRST_VALUE_COL + i));
      tables[t.key] = { titleRow, headerRow, firstRow, lastRow: r - 1, cols };
      r++; // blank line after each table
    }
  }
  return { scalarRows, tables, bands, last: r - 1 };
}
