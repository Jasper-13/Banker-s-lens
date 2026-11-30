import { SCREEN_CALCS, SCREEN_LEAVES } from '../valuation/screenSet';
import { HEADER_ROW } from './layout';

/**
 * Excel layout of the Screener workbook (Phase 5). One column per company, starting at column B, in ranking order.
 * Result rows first, then the figures taken from each company (blue), then the live calculation, then two ranking helpers.
 */
export const SHEET_SCREENER = 'Screener';
export const SCR_FIRST_COL = 2;

export interface ScreenerLayout {
  rank: number;
  score: number;
  gates: number;
  status: number;
  leafRows: Record<string, number>;
  calcRows: Record<string, number>;
  rankable: number;
  scoreNum: number;
  bands: { title: string; row: number }[];
  last: number;
}

export function screenerLayout(): ScreenerLayout {
  const bands: { title: string; row: number }[] = [];
  const leafRows: Record<string, number> = {};
  const calcRows: Record<string, number> = {};
  let r = HEADER_ROW + 1;
  bands.push({ title: 'Result', row: r++ });
  const rank = r++;
  const score = r++;
  const gates = r++;
  const status = r++;
  bands.push({ title: 'Figures taken from each company (values at the time of export)', row: r++ });
  for (const name of SCREEN_LEAVES) leafRows[name] = r++;
  bands.push({ title: 'Screen calculation (live formulas)', row: r++ });
  for (const c of SCREEN_CALCS) calcRows[c.key] = r++;
  bands.push({ title: 'Ranking helpers', row: r++ });
  const rankable = r++;
  const scoreNum = r++;
  return { rank, score, gates, status, leafRows, calcRows, rankable, scoreNum, bands, last: r - 1 };
}
