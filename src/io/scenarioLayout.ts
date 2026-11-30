import { CALC_GROUPS, CALCS } from '../credit/defs';
import { SHOCK_KEYS } from '../credit/params';
import { FIELDS } from '../engine/fields';
import { GROUPS, METRICS } from '../engine/metrics';
import { EXPOSURE_DEFS } from '../scenario/exposure';
import { STRESS } from '../scenario/defs';
import { SUMMARY } from '../scenario/summary';
import { HEADER_ROW } from './layout';

/**
 * Excel layout of the two Phase 3 scenario sheets. Export (and, for the exposure inputs, import) share it.
 *
 * Scenarios sheet:       A item, B code, C Base, D Downside, E Upside, F notes. Header on row 8.
 * Scenario credit sheet: A item, B code, C Base, D Downside, E Upside, F notes. Header on row 8.
 * The exposure inputs are single values in column C of the Scenarios sheet and are read back on import by code.
 */
export const SHEET_SCEN = 'Scenarios';
export const SHEET_SCREDIT = 'Scenario credit';

export const SC_CODE_COL = 2;
/** First scenario column (C). Base, Downside, Upside in that order. */
export const SC_FIRST_COL = 3;
export const SC_NOTE_COL = 6;
export const SC_COLS = [SC_FIRST_COL, SC_FIRST_COL + 1, SC_FIRST_COL + 2] as const;

export interface ScenarioLayout {
  summaryRows: Record<string, number>;
  exposureRows: Record<string, number>;
  shockRows: Record<string, number>;
  stressRows: Record<string, number>;
  fieldRows: Record<string, number>;
  fieldFirst: number;
  fieldLast: number;
  metricRows: Record<string, number>;
  bands: { title: string; row: number }[];
  last: number;
}

export function scenarioLayout(): ScenarioLayout {
  const bands: { title: string; row: number }[] = [];
  const summaryRows: Record<string, number> = {};
  const exposureRows: Record<string, number> = {};
  const shockRows: Record<string, number> = {};
  const stressRows: Record<string, number> = {};
  const fieldRows: Record<string, number> = {};
  const metricRows: Record<string, number> = {};
  let r = HEADER_ROW + 1;
  bands.push({ title: 'Summary', row: r++ });
  for (const s of SUMMARY) summaryRows[s.key] = r++;
  bands.push({ title: 'Company exposure to the shocks (inputs)', row: r++ });
  for (const d of EXPOSURE_DEFS) exposureRows[d.key] = r++;
  bands.push({ title: 'Scenario shocks (linked to the Credit parameters sheet)', row: r++ });
  for (const k of SHOCK_KEYS) shockRows[k] = r++;
  bands.push({ title: 'Stress calculations', row: r++ });
  for (const d of STRESS) stressRows[d.key] = r++;
  bands.push({ title: 'Stressed input lines, latest year with data', row: r++ });
  const fieldFirst = r;
  for (const f of FIELDS) fieldRows[f.key] = r++;
  const fieldLast = r - 1;
  for (const g of GROUPS) {
    bands.push({ title: `Stressed ratios: ${g}`, row: r++ });
    for (const m of METRICS.filter((x) => x.group === g)) metricRows[m.key] = r++;
  }
  return { summaryRows, exposureRows, shockRows, stressRows, fieldRows, fieldFirst, fieldLast, metricRows, bands, last: r - 1 };
}

export interface ScenarioCreditLayout {
  calcRows: Record<string, number>;
  bands: { title: string; row: number }[];
  last: number;
}

export function scenarioCreditLayout(): ScenarioCreditLayout {
  const bands: { title: string; row: number }[] = [];
  const calcRows: Record<string, number> = {};
  let r = HEADER_ROW + 1;
  for (const g of CALC_GROUPS) {
    bands.push({ title: g, row: r++ });
    for (const c of CALCS.filter((x) => x.group === g)) calcRows[c.key] = r++;
  }
  return { calcRows, bands, last: r - 1 };
}
