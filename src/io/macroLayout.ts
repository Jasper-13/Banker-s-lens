import { INDICATORS, MACRO_GROUPS } from '../macro/indicators';
import { HEADER_ROW } from './layout';

/**
 * Excel layout of the Macro sheet. Macro data is shared across companies and is edited in the app, so
 * the sheet is not read back on import. It is written so that every other sheet can point at it.
 *
 * Columns: A indicator, B value in use (formula), C which one is in use (formula), D unit,
 * E manual value, F manual as-of date, G manual source, H live value, I live as-of date, J live source, K code.
 */
export const SHEET_MACRO = 'Macro';

export const MC = {
  label: 1,
  use: 2,
  mode: 3,
  unit: 4,
  manVal: 5,
  manAsOf: 6,
  manSrc: 7,
  liveVal: 8,
  liveAsOf: 9,
  liveSrc: 10,
  code: 11,
} as const;

export interface MacroLayout {
  rows: Record<string, number>;
  bands: { title: string; row: number }[];
  last: number;
}

export function macroLayout(): MacroLayout {
  const rows: Record<string, number> = {};
  const bands: { title: string; row: number }[] = [];
  let r = HEADER_ROW + 1;
  for (const g of MACRO_GROUPS) {
    bands.push({ title: g, row: r++ });
    for (const d of INDICATORS.filter((x) => x.group === g)) rows[d.key] = r++;
  }
  return { rows, bands, last: r - 1 };
}

/** Excel reference to the value in use for an indicator. Empty text when there is none. */
export function macroRef(key: string): string {
  const row = macroLayout().rows[key];
  if (!row) throw new Error(`Unknown macro indicator ${key}`);
  return `${SHEET_MACRO}!$B$${row}`;
}
