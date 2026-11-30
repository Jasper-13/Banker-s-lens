import { V_CALC_GROUPS, V_CALCS, type VCalcDef } from '../valuation/defs';
import { V_GROUPS, V_INPUTS, type VInputGroup, type VTextKey } from '../valuation/inputs';
import { HEADER_ROW } from './layout';

/**
 * Excel layout of the Phase 5 Valuation sheet. Export and import share it. Changing it breaks old workbooks.
 *
 * A item, B to G values, H code (the key, used on import), I notes. Header on row 8. A single result or input sits in
 * column B. Forecast figures run across B (latest year) to G (year 5). The sensitivity grids use B to F.
 */
export const SHEET_VALUATION = 'Valuation';

export const VAL_FIRST_COL = 2;
export const VAL_CODE_COL = 8;
export const VAL_NOTE_COL = 9;

/** Key results repeated at the top of the Valuation sheet. */
export const VAL_SUMMARY_KEYS = ['eq_value', 'per_share', 'mos', 'ev', 'wacc', 'roic_spread', 'fcf_yield_avg', 'gem_score', 'gates_failed', 'ck_fail'];

/** Text inputs that sit under a group of numeric inputs. */
export const TEXT_AFTER: Partial<Record<VInputGroup, VTextKey[]>> = {
  'Market data': ['px_source', 'px_asof'],
  'Discount rate': ['rf_source', 'rf_asof'],
};

export interface ValuationLayout {
  summaryRows: Record<string, number>;
  inputRows: Record<string, number>;
  textRows: Record<string, number>;
  /** calc key -> cell */
  cells: Record<string, { row: number; col: number }>;
  yearsHeaderRow: number;
  /** grid block -> its header row (sensitivity grids only) */
  gridHeaders: Record<string, number>;
  bands: { title: string; row: number }[];
  last: number;
}

export function valuationLayout(): ValuationLayout {
  const bands: { title: string; row: number }[] = [];
  const summaryRows: Record<string, number> = {};
  const inputRows: Record<string, number> = {};
  const textRows: Record<string, number> = {};
  const cells: Record<string, { row: number; col: number }> = {};
  const gridHeaders: Record<string, number> = {};
  let yearsHeaderRow = 0;
  let r = HEADER_ROW + 1;

  bands.push({ title: 'Summary', row: r++ });
  for (const k of VAL_SUMMARY_KEYS) summaryRows[k] = r++;

  for (const g of V_GROUPS) {
    bands.push({ title: `Inputs: ${g}`, row: r++ });
    for (const d of V_INPUTS.filter((x) => x.group === g)) inputRows[d.key] = r++;
    for (const t of TEXT_AFTER[g] ?? []) textRows[t] = r++;
  }

  for (const g of V_CALC_GROUPS) {
    bands.push({ title: g, row: r++ });
    if (g === 'Forecast cash flows') yearsHeaderRow = r++;
    const blockFirst: Record<string, number> = {};
    for (const c of V_CALCS.filter((x) => x.group === g)) {
      if (!c.grid) {
        cells[c.key] = { row: r++, col: VAL_FIRST_COL };
        continue;
      }
      const b = c.grid.block;
      if (!(b in blockFirst)) {
        if (b.startsWith('sens_')) gridHeaders[b] = r++;
        const size = Math.max(...V_CALCS.filter((x) => x.grid?.block === b).map((x) => x.grid!.r)) + 1;
        blockFirst[b] = r;
        r += size;
      }
      cells[c.key] = { row: blockFirst[b] + c.grid.r, col: VAL_FIRST_COL + c.grid.c };
    }
  }
  return { summaryRows, inputRows, textRows, cells, yearsHeaderRow, gridHeaders, bands, last: r - 1 };
}

/** The calcs that own a row note: flat calcs, the first forecast year of a series, and the first cell of a sensitivity grid. */
export function noteOwner(c: VCalcDef): boolean {
  if (!c.grid) return true;
  if (c.grid.block.startsWith('sens_')) return c.grid.r === 0 && c.grid.c === 0;
  return c.grid.c === 1;
}
