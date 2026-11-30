import ExcelJS from 'exceljs';
import { newId } from '../engine/company';
import { FIELD_BY_KEY } from '../engine/fields';
import { parseNum } from '../engine/format';
import type { Company } from '../engine/types';
import { INPUT_BY_KEY, sanitizeInput } from '../credit/inputs';
import { EXPOSURE_BY_KEY } from '../scenario/exposure';
import { sanitizeValuation, V_BY_KEY, V_TEXT, type VTextKey } from '../valuation/inputs';
import { CR_CODE_COL, CR_VALUE_COL, REASON_CODE, SHEET_CREDIT } from './creditLayout';
import { SC_CODE_COL, SC_FIRST_COL, SHEET_SCEN } from './scenarioLayout';
import { SHEET_VALUATION, VAL_CODE_COL } from './valuationLayout';
import { FIRST_YEAR_COL, HEADER_ROW, SHEET_INPUTS } from './layout';

function cellValue(cell: ExcelJS.Cell): unknown {
  const v = cell.value as unknown;
  if (v && typeof v === 'object') {
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: unknown };
    if ('result' in o) return o.result;
    if (Array.isArray(o.richText)) return o.richText.map((t) => t.text).join('');
    if ('text' in o) return o.text;
  }
  return v;
}

function cellText(cell: ExcelJS.Cell): string {
  const v = cellValue(cell);
  return v === null || v === undefined ? '' : String(v).trim();
}

function cellNumber(cell: ExcelJS.Cell): number | null | undefined {
  const v = cellValue(cell);
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return parseNum(v);
  return undefined;
}

/**
 * Read a workbook produced by (or filled in on) the BankerLens template.
 * Rows are matched by the Code column, so row order and extra rows do not matter.
 */
export async function parseCompanyWorkbook(bytes: ArrayBuffer | Uint8Array): Promise<Company> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes as ArrayBuffer);
  const ws = wb.getWorksheet(SHEET_INPUTS);
  if (!ws) throw new Error(`This file has no sheet named "${SHEET_INPUTS}". Use the template downloaded from BankerLens.`);

  // Years in the header row, starting at column C
  const years: number[] = [];
  for (let c = FIRST_YEAR_COL; c < FIRST_YEAR_COL + 40; c++) {
    const n = cellNumber(ws.getCell(HEADER_ROW, c));
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1900 || n > 2200) break;
    years.push(n);
  }
  if (years.length === 0) throw new Error(`No years found in row ${HEADER_ROW} from column C. Years must be numbers such as 2024.`);
  for (let i = 1; i < years.length; i++) {
    if (years[i] !== years[i - 1] + 1) throw new Error('Years must be consecutive (for example 2022, 2023, 2024, 2025).');
  }

  const data: Record<string, Record<string, number>> = Object.fromEntries(years.map((y) => [String(y), {}]));
  const problems: string[] = [];
  const lastRow = Math.max(ws.rowCount, ws.actualRowCount);
  for (let r = HEADER_ROW + 1; r <= lastRow; r++) {
    const key = cellText(ws.getCell(r, 2));
    if (!FIELD_BY_KEY[key]) continue;
    years.forEach((y, i) => {
      const parsed = cellNumber(ws.getCell(r, FIRST_YEAR_COL + i));
      if (parsed === undefined) problems.push(`${FIELD_BY_KEY[key].label} ${y}`);
      else if (parsed !== null) data[String(y)][key] = parsed;
    });
  }
  if (problems.length) {
    const shown = problems.slice(0, 5).join(', ');
    throw new Error(`Some cells are not numbers: ${shown}${problems.length > 5 ? ` and ${problems.length - 5} more` : ''}.`);
  }

  const company: Company = {
    id: newId(),
    name: cellText(ws.getCell('B2')) || 'Imported company',
    currency: cellText(ws.getCell('B3')) || 'NGN',
    unit: cellText(ws.getCell('B4')) || 'millions',
    sector: cellText(ws.getCell('B5')),
    notes: '',
    years,
    data,
  };

  // Phase 2: credit inputs from the Credit sheet, if the file has one. Matched by the Code column.
  // Credit parameters are not imported: they are shared across companies and are edited in the app.
  const wc = wb.getWorksheet(SHEET_CREDIT);
  if (wc) {
    const v: Record<string, number> = {};
    let reason = '';
    const bad: string[] = [];
    const last = Math.max(wc.rowCount, wc.actualRowCount);
    for (let r = HEADER_ROW + 1; r <= last; r++) {
      const code = cellText(wc.getCell(r, CR_CODE_COL));
      if (code === REASON_CODE) {
        reason = cellText(wc.getCell(r, CR_VALUE_COL)).slice(0, 2000);
        continue;
      }
      const def = INPUT_BY_KEY[code];
      if (!def) continue;
      const parsed = cellNumber(wc.getCell(r, CR_VALUE_COL));
      if (parsed === undefined) bad.push(def.label);
      else if (parsed !== null) {
        const clean = sanitizeInput(def, parsed);
        if (clean !== undefined) v[code] = clean;
      }
    }
    if (bad.length) throw new Error(`Some cells on the Credit sheet are not numbers: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` and ${bad.length - 5} more` : ''}.`);
    if (Object.keys(v).length || reason) company.credit = { v, reason };
  }

  // Phase 3: exposure inputs from the Scenarios sheet, if the file has one. Matched by the Code column (x_<key>).
  // Macro indicators and scenario shocks are shared across companies and are edited in the app, so they are not imported.
  const wsn = wb.getWorksheet(SHEET_SCEN);
  if (wsn) {
    const v: Record<string, number> = {};
    const bad: string[] = [];
    const last = Math.max(wsn.rowCount, wsn.actualRowCount);
    for (let r = HEADER_ROW + 1; r <= last; r++) {
      const code = cellText(wsn.getCell(r, SC_CODE_COL));
      if (!code.startsWith('x_')) continue;
      const def = EXPOSURE_BY_KEY[code.slice(2)];
      if (!def) continue;
      const parsed = cellNumber(wsn.getCell(r, SC_FIRST_COL));
      if (parsed === undefined) bad.push(def.label);
      else if (parsed !== null) v[code.slice(2)] = Math.min(1, Math.max(0, parsed));
    }
    if (bad.length) throw new Error(`Some cells on the Scenarios sheet are not numbers: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` and ${bad.length - 5} more` : ''}.`);
    if (Object.keys(v).length) company.exposure = { v };
  }

  // Phase 5: valuation inputs from the Valuation sheet, if the file has one. Matched by the Code column. The valuation
  // parameters and the screen parameters are shared across companies and are edited in the app, so they are not imported.
  const wv = wb.getWorksheet(SHEET_VALUATION);
  if (wv) {
    const v: Record<string, number> = {};
    const text: Record<string, string> = {};
    const bad: string[] = [];
    const last = Math.max(wv.rowCount, wv.actualRowCount);
    for (let r = HEADER_ROW + 1; r <= last; r++) {
      const code = cellText(wv.getCell(r, VAL_CODE_COL));
      if ((V_TEXT as readonly string[]).includes(code)) {
        const raw = cellValue(wv.getCell(r, 2));
        // Excel may turn a typed date into a real date or a date serial number. Keep it as the ISO text the app uses.
        let t = cellText(wv.getCell(r, 2));
        if (code.endsWith('_asof')) {
          if (raw instanceof Date && !Number.isNaN(raw.getTime())) t = raw.toISOString().slice(0, 10);
          else if (typeof raw === 'number' && raw > 20000 && raw < 80000) t = new Date(Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000).toISOString().slice(0, 10);
        }
        if (t) text[code as VTextKey] = t;
        continue;
      }
      const def = V_BY_KEY[code];
      if (!def) continue;
      const parsed = cellNumber(wv.getCell(r, 2));
      if (parsed === undefined) bad.push(def.label);
      else if (parsed !== null) v[code] = parsed;
    }
    if (bad.length) throw new Error(`Some cells on the Valuation sheet are not numbers: ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? ` and ${bad.length - 5} more` : ''}.`);
    const valuation = sanitizeValuation({ v, text });
    if (valuation) company.valuation = valuation;
  }
  return company;
}
