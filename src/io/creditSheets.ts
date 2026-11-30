import type ExcelJS from 'exceljs';
import { toExcel, type XlCtx } from '../credit/calc';
import { CALC_BY_KEY, CALCS } from '../credit/defs';
import { formulaText } from '../credit/describe';
import { CALC_EXCEL_FORMATS, PARAM_EXCEL_FORMATS } from '../credit/format';
import { INPUT_BY_KEY, INPUT_DEFS, resolveInputs, type InputDef } from '../credit/inputs';
import { BASIS_LABEL, SCALARS, TABLES, TABLE_BY_KEY, cellId, resolveParams, tableRows, type ParamOverrides } from '../credit/params';
import { latestIndex, runCredit } from '../credit/run';
import type { Analysis, Company } from '../engine/types';
import {
  CP_ASOF_COL,
  CP_BASIS_COL,
  CP_SOURCE_COL,
  CPARAMS_REF,
  CR_CODE_COL,
  CR_NOTE_COL,
  CR_VALUE_COL,
  REASON_CODE,
  SHEET_CPARAMS,
  SHEET_CREDIT,
  SUMMARY_KEYS,
  creditLayout,
  paramsLayout,
} from './creditLayout';
import { analysisLayout, colLetter, FIRST_YEAR_COL, HEADER_ROW, inputsLayout, SHEET_ANALYSIS, SHEET_INPUTS } from './layout';
import { macroRef } from './macroLayout';
import { macroValues, type MacroState } from '../macro/indicators';

const FONT = 'Calibri';
const NAVY = 'FF1F3A4D';
const SECTION_FILL = 'FFE6ECF0';
const INPUT_FILL = 'FFFFFDF2';
const EDITED_FILL = 'FFFBE3A6';

const base = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, ...extra });
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function headerStyle(cell: ExcelJS.Cell, align: 'left' | 'right' | 'center' = 'left') {
  cell.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
  cell.fill = solid(NAVY);
  cell.alignment = { horizontal: align, vertical: 'middle' };
}

function band(ws: ExcelJS.Worksheet, row: number, lastCol: number, title: string) {
  for (let c = 1; c <= lastCol; c++) {
    const cell = ws.getCell(row, c);
    cell.fill = solid(SECTION_FILL);
    cell.font = base({ bold: true });
  }
  ws.getCell(row, 1).value = title;
}

function inputStyle(cell: ExcelJS.Cell) {
  cell.font = base({ color: { argb: 'FF0000FF' } });
  cell.fill = solid(INPUT_FILL);
}

function inputFormat(def: InputDef): string {
  if (def.kind === 'money') return '#,##0.00';
  if (def.kind === 'pct') return '0.00%';
  return '0';
}

function choiceHint(def: InputDef): string {
  const ch = def.choices;
  if (!ch) return '';
  const labels = 'table' in ch ? TABLE_BY_KEY[ch.table].rows.map((r) => r.label) : ch.list;
  const parts = labels.map((l, i) => `${ch.base + i} ${l}`);
  if (def.min === 0 && ch.base === 1) parts.unshift('0 None');
  return `Enter a code: ${parts.join('; ')}.`;
}

function noteFor(def: InputDef): string {
  const bits: string[] = [];
  if (def.hint) bits.push(def.hint);
  if (def.choices) bits.push(choiceHint(def));
  if (def.key === 'override') bits.push('Whole number from -3 to 3. Positive moves the grade worse.');
  if (def.kind === 'score') bits.push('Score 1 (weak) to 5 (strong). Leave blank if not scored.');
  if (def.kind === 'pct') bits.push('Enter as a percentage, for example 32%.');
  return bits.join(' ');
}

function validationFor(def: InputDef): ExcelJS.DataValidation {
  const whole = def.kind === 'int' || def.kind === 'code' || def.kind === 'flag' || def.kind === 'days' || def.kind === 'score';
  if (whole) {
    const lo = def.min ?? 0;
    const hi = def.max ?? 100000;
    return { type: 'whole', operator: 'between', allowBlank: true, formulae: [lo, hi], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not allowed', error: `Enter a whole number from ${lo} to ${hi}.` };
  }
  if (def.kind === 'pct') {
    return { type: 'decimal', operator: 'between', allowBlank: true, formulae: [0, 1], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not allowed', error: 'Enter a percentage from 0% to 100%.' };
  }
  return { type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not allowed', error: 'Enter a number of zero or more.' };
}

/**
 * Adds the Credit and Credit parameters sheets. Every result is a live formula built from the
 * same definitions as the screen (src/credit/defs.ts), so changing an input or a parameter in
 * Excel recalculates the whole assessment.
 *
 * Ratios come from one fixed column of the Analysis sheet: the latest year that had data when the
 * file was exported (the last year if none). The sheet says so.
 */
export function addCreditSheets(wb: ExcelJS.Workbook, company: Company, analysis: Analysis, overrides: ParamOverrides, macro: MacroState = {}): void {
  const result = runCredit(company, analysis, overrides, macroValues(macro));
  const inputs = resolveInputs(company.credit);
  const crLay = creditLayout();
  const pLay = paramsLayout();
  const inLay = inputsLayout();
  const anLay = analysisLayout();

  const li = latestIndex(analysis);
  const yi = li >= 0 ? li : company.years.length - 1;
  const yearCol = colLetter(FIRST_YEAR_COL + yi);
  const dataRange = `${SHEET_INPUTS}!${yearCol}$${inLay.first}:${yearCol}$${inLay.last}`;
  const hasData = `(COUNT(${dataRange})>0)`;
  const unit = `${company.currency} ${company.unit}`;

  const wsC = wb.addWorksheet(SHEET_CREDIT, { views: [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW }] });
  const wsP = wb.addWorksheet(SHEET_CPARAMS, { views: [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW }] });

  /* --------------------------- formula references --------------------------- */
  const pCell = (key: string): string => {
    if (key in pLay.scalarRows) return `${CPARAMS_REF}!$B$${pLay.scalarRows[key]}`;
    const m = /^(\w+)\.(\d+)\.(\w+)$/.exec(key);
    if (m) {
      const t = pLay.tables[m[1]];
      if (t && t.cols[m[3]]) return `${CPARAMS_REF}!$${colLetter(t.cols[m[3]])}$${t.firstRow + Number(m[2]) - 1}`;
    }
    throw new Error(`Unknown parameter ${key}`);
  };

  const ctx: XlCtx = {
    ref(name) {
      const dot = name.indexOf('.');
      const ns = name.slice(0, dot);
      const key = name.slice(dot + 1);
      switch (ns) {
        case 'in': {
          const r = crLay.inputRows[key];
          if (!r) throw new Error(`Unknown input ${key}`);
          return `$B$${r}`;
        }
        case 'c': {
          const r = crLay.calcRows[key];
          if (!r) throw new Error(`Unknown calc ${key}`);
          return `$B$${r}`;
        }
        case 'p':
          return pCell(key);
        case 'm': {
          const r = anLay.rows[key];
          if (!r) throw new Error(`Unknown metric ${key}`);
          return `${SHEET_ANALYSIS}!${yearCol}${r}`;
        }
        case 'f': {
          const r = inLay.rows[key];
          if (!r) throw new Error(`Unknown field ${key}`);
          return `IF(${hasData},${SHEET_INPUTS}!${yearCol}${r},"")`;
        }
        case 'k':
          return macroRef(key);
        case 'x':
          if (key === 'hasdata') return `(${hasData}*1)`;
          throw new Error(`Unknown special ${key}`);
        default:
          throw new Error(`Bad reference ${name}`);
      }
    },
    range(table, col) {
      const t = pLay.tables[table];
      if (!t || !t.cols[col]) throw new Error(`Unknown table column ${table}.${col}`);
      const c = colLetter(t.cols[col]);
      return `${CPARAMS_REF}!$${c}$${t.firstRow}:$${c}$${t.lastRow}`;
    },
    rows: (table) => tableRows(table),
  };

  /* ------------------------------ Credit sheet ------------------------------ */
  wsC.getColumn(1).width = 58;
  wsC.getColumn(CR_VALUE_COL).width = 18;
  wsC.getColumn(CR_CODE_COL).width = 16;
  wsC.getColumn(CR_NOTE_COL).width = 100;
  wsC.getCell('A1').value = `${company.name}: credit assessment`;
  wsC.getCell('A1').font = base({ bold: true, size: 14 });
  const notes = [
    `Amounts in ${unit}. Financial ratios come from the ${yi >= 0 ? company.years[yi] : 'latest'} column of the Analysis sheet, fixed when this file was exported. If you add a later year, re-export from the app.`,
    'Blue cells are inputs. Everything else is a live formula. Parameters, with their sources and dates, are on the Credit parameters sheet. Keep the Code column unchanged so the app can re-import this file.',
    'Decision support only. The PD, LGD and conversion tables are illustrative assumptions until you calibrate them. CBN figures should be confirmed against the original documents before regulatory reporting.',
  ];
  notes.forEach((t, i) => {
    const c = wsC.getCell(2 + i, 1);
    c.value = t;
    c.font = base({ italic: true, color: { argb: 'FF52514E' } });
  });
  ['Item', 'Value', 'Code', 'Notes and how it is worked out'].forEach((t, i) => {
    const c = wsC.getCell(HEADER_ROW, i + 1);
    c.value = t;
    headerStyle(c, i === 1 ? 'right' : 'left');
  });

  for (const b of crLay.bands) band(wsC, b.row, 4, b.title);

  // Summary
  for (const k of SUMMARY_KEYS) {
    const r = crLay.summaryRows[k];
    const def = CALC_BY_KEY[k];
    wsC.getCell(r, 1).value = def.label;
    wsC.getCell(r, 1).font = base({ bold: true });
    const v = result.values[k];
    const cell = wsC.getCell(r, CR_VALUE_COL);
    cell.value = { formula: `$B$${crLay.calcRows[k]}`, result: v === null ? '' : v } as ExcelJS.CellFormulaValue;
    cell.numFmt = CALC_EXCEL_FORMATS[def.fmt];
    cell.font = base({ bold: true });
    cell.alignment = { horizontal: 'right' };
  }

  // Inputs
  for (const def of INPUT_DEFS) {
    const r = crLay.inputRows[def.key];
    wsC.getCell(r, 1).value = def.label;
    wsC.getCell(r, 1).font = base();
    const cell = wsC.getCell(r, CR_VALUE_COL);
    const v = inputs[def.key];
    if (v !== null) cell.value = v;
    cell.numFmt = inputFormat(def);
    cell.alignment = { horizontal: 'right' };
    inputStyle(cell);
    cell.dataValidation = validationFor(def);
    const code = wsC.getCell(r, CR_CODE_COL);
    code.value = def.key;
    code.font = base({ color: { argb: 'FF898781' }, size: 9 });
    const note = wsC.getCell(r, CR_NOTE_COL);
    note.value = noteFor(def);
    note.font = base({ color: { argb: 'FF52514E' }, size: 9 });
    note.alignment = { wrapText: true, vertical: 'top' };
  }
  wsC.getCell(crLay.reasonRow, 1).value = 'Analyst note (reason for any override)';
  wsC.getCell(crLay.reasonRow, 1).font = base();
  const rc = wsC.getCell(crLay.reasonRow, CR_VALUE_COL);
  rc.value = company.credit?.reason ?? '';
  inputStyle(rc);
  rc.alignment = { horizontal: 'left' };
  wsC.getCell(crLay.reasonRow, CR_CODE_COL).value = REASON_CODE;
  wsC.getCell(crLay.reasonRow, CR_CODE_COL).font = base({ color: { argb: 'FF898781' }, size: 9 });

  // Calculations
  let n = 1;
  for (const c of CALCS) {
    const r = crLay.calcRows[c.key];
    wsC.getCell(r, 1).value = c.label;
    wsC.getCell(r, 1).font = base();
    const cell = wsC.getCell(r, CR_VALUE_COL);
    const v = result.values[c.key];
    cell.value = { formula: `IFERROR(${toExcel(c.expr, ctx)},"")`, result: v === null ? '' : v } as ExcelJS.CellFormulaValue;
    cell.numFmt = CALC_EXCEL_FORMATS[c.fmt];
    cell.font = base();
    cell.alignment = { horizontal: 'right' };
    const code = wsC.getCell(r, CR_CODE_COL);
    code.value = c.key;
    code.font = base({ color: { argb: 'FF898781' }, size: 9 });
    const note = wsC.getCell(r, CR_NOTE_COL);
    note.value = `${c.desc} How: ${formulaText(c)}.`;
    note.font = base({ color: { argb: 'FF52514E' }, size: 9 });
    note.alignment = { wrapText: true, vertical: 'top' };
    if (c.fmt === 'passfail') {
      wsC.addConditionalFormatting({
        ref: `B${r}`,
        rules: [{ type: 'cellIs', operator: 'equal', priority: n++, formulae: ['0'], style: { font: { color: { argb: 'FFB42323' }, bold: true } } }],
      });
    }
  }
  // Red text for the failed-checks count in the summary when above zero
  wsC.addConditionalFormatting({
    ref: `B${crLay.summaryRows.ck_fail}`,
    rules: [{ type: 'cellIs', operator: 'greaterThan', priority: n++, formulae: ['0'], style: { font: { color: { argb: 'FFB42323' }, bold: true } } }],
  });

  writeParamsSheet(wsP, overrides);
}

/**
 * Writes the Credit parameters sheet: every editable number with its basis, as-of date and source. Used by the company
 * workbook and by the Screener workbook, so the same cells hold the same numbers in both.
 */
export function writeParamsSheet(wsP: ExcelJS.Worksheet, overrides: ParamOverrides): void {
  const params = resolveParams(overrides);
  const pLay = paramsLayout();
  wsP.getColumn(1).width = 62;
  for (let c = 2; c <= 7; c++) wsP.getColumn(c).width = 12;
  wsP.getColumn(CP_BASIS_COL).width = 32;
  wsP.getColumn(CP_ASOF_COL).width = 24;
  wsP.getColumn(CP_SOURCE_COL).width = 110;
  wsP.getCell('A1').value = 'Credit parameters';
  wsP.getCell('A1').font = base({ bold: true, size: 14 });
  const pNotes = [
    'Blue cells are editable and the Credit sheet recalculates. Orange cells were edited from the default in the app. Rates are percentages.',
    'Basis tells you where a number comes from: a CBN rule (document, section and date in Source), an IFRS 9 rule, or an illustrative analyst assumption that you should replace with your own calibration.',
    'This sheet also holds the scenario shocks (Scenarios sheets) and the Valuation and Gem screen groups used by the Valuation sheet.',
  ];
  pNotes.forEach((t, i) => {
    const c = wsP.getCell(2 + i, 1);
    c.value = t;
    c.font = base({ italic: true, color: { argb: 'FF52514E' } });
  });
  [
    [1, 'Parameter', 'left'],
    [2, 'Value', 'right'],
    [CP_BASIS_COL, 'Basis', 'left'],
    [CP_ASOF_COL, 'As of', 'left'],
    [CP_SOURCE_COL, 'Source and notes', 'left'],
  ].forEach(([col, t, al]) => {
    const c = wsP.getCell(HEADER_ROW, col as number);
    c.value = t as string;
    headerStyle(c, al as 'left' | 'right');
  });
  for (let c = 3; c <= 7; c++) headerStyle(wsP.getCell(HEADER_ROW, c));

  for (const b of pLay.bands) band(wsP, b.row, CP_SOURCE_COL, b.title);

  const valueCell = (cell: ExcelJS.Cell, id: string, fmt: keyof typeof PARAM_EXCEL_FORMATS) => {
    cell.value = params[id];
    cell.numFmt = PARAM_EXCEL_FORMATS[fmt];
    cell.alignment = { horizontal: 'right' };
    inputStyle(cell);
    if (id in overrides) cell.fill = solid(EDITED_FILL);
  };
  const metaCells = (row: number, basis: keyof typeof BASIS_LABEL, asOf: string, source: string) => {
    wsP.getCell(row, CP_BASIS_COL).value = BASIS_LABEL[basis];
    wsP.getCell(row, CP_ASOF_COL).value = asOf;
    const s = wsP.getCell(row, CP_SOURCE_COL);
    s.value = source;
    s.alignment = { wrapText: true, vertical: 'top' };
    for (const col of [CP_BASIS_COL, CP_ASOF_COL, CP_SOURCE_COL]) wsP.getCell(row, col).font = base({ size: 9, color: { argb: 'FF52514E' } });
  };

  for (const s of SCALARS) {
    const r = pLay.scalarRows[s.key];
    wsP.getCell(r, 1).value = s.label;
    wsP.getCell(r, 1).font = base();
    wsP.getCell(r, 1).alignment = { wrapText: true, vertical: 'top' };
    valueCell(wsP.getCell(r, 2), s.key, s.fmt);
    metaCells(r, s.basis, s.asOf, s.source);
  }

  for (const t of TABLES) {
    const L = pLay.tables[t.key];
    wsP.getCell(L.titleRow, 1).value = t.title;
    wsP.getCell(L.titleRow, 1).font = base({ bold: true });
    metaCells(L.titleRow, t.basis, t.asOf, `${t.note} Source: ${t.source}`);
    wsP.getCell(L.headerRow, 1).value = 'Row';
    t.cols.forEach((c) => {
      const cell = wsP.getCell(L.headerRow, L.cols[c.key]);
      cell.value = c.label;
      cell.alignment = { horizontal: 'right' };
    });
    for (let col = 1; col <= CP_SOURCE_COL; col++) {
      const cell = wsP.getCell(L.headerRow, col);
      cell.font = base({ bold: true });
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFC3C2B7' } } };
    }
    t.rows.forEach((row, i) => {
      const r = L.firstRow + i;
      wsP.getCell(r, 1).value = row.label;
      wsP.getCell(r, 1).font = base();
      for (const c of t.cols) valueCell(wsP.getCell(r, L.cols[c.key]), cellId(t.key, i + 1, c.key), c.fmt);
      if (row.basis) metaCells(r, row.basis, t.asOf, row.source ?? t.source);
    });
  }
}
