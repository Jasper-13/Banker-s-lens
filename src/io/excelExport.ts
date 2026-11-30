import ExcelJS from 'exceljs';
import { annualised, monthsOf } from '../engine/company';
import { analyze } from '../engine/analyze';
import { toExcelFormula, toText, type ExcelRefs } from '../engine/expr';
import { FIELD_BY_KEY, FIELDS } from '../engine/fields';
import { FLAG_RULES } from '../engine/flags';
import { EXCEL_FORMATS, FMT_UNIT } from '../engine/format';
import { GROUPS, METRIC_BY_KEY, METRICS } from '../engine/metrics';
import type { Company } from '../engine/types';
import type { ParamOverrides } from '../credit/params';
import { addCreditSheets } from './creditSheets';
import { addMacroSheet } from './macroSheet';
import { addScenarioSheets } from './scenarioSheets';
import { addValuationSheet } from './valuationSheet';
import { todayIso, type MacroState } from '../macro/indicators';
import {
  analysisLayout,
  colLetter,
  FIRST_YEAR_COL,
  FLAG_FIRST_YEAR_COL,
  flagsLayout,
  HEADER_ROW,
  inputsLayout,
  SHEET_ANALYSIS,
  SHEET_DEFS,
  SHEET_FLAGS,
  SHEET_INPUTS,
} from './layout';

const FONT = 'Calibri';
const NAVY = 'FF1F3A4D';
const SECTION_FILL = 'FFE6ECF0';
const INPUT_FILL = 'FFFFFDF2';

const base = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, ...extra });

function headerStyle(cell: ExcelJS.Cell, align: 'left' | 'right' | 'center' = 'left') {
  cell.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  cell.alignment = { horizontal: align, vertical: 'middle' };
}

function bandRow(ws: ExcelJS.Worksheet, row: number, lastCol: number, title: string) {
  for (let c = 1; c <= lastCol; c++) {
    const cell = ws.getCell(row, c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SECTION_FILL } };
    cell.font = base({ bold: true });
  }
  ws.getCell(row, 1).value = title;
}

function moneyUnit(company: Company) {
  return `${company.currency} ${company.unit}`;
}

/**
 * Build the workbook: Inputs (typed values), Analysis (live formulas),
 * Flags (live formulas with editable thresholds), Credit and Credit parameters (Phase 2,
 * live formulas), Macro, Scenarios and Scenario credit (Phase 3, live formulas), Valuation (Phase 5, live formulas), Definitions (plain-language).
 * Formula cells also carry cached results so previewers that do not recalculate still show numbers.
 */
export async function buildWorkbook(input: Company, creditOverrides: ParamOverrides = {}, macro: MacroState = {}): Promise<ExcelJS.Workbook> {
  // A year shorter than 12 months is written annualised, so the workbook formulas give the same figures as the app. The header notes say so.
  const company = annualised(input);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BankerLens';
  wb.created = new Date();
  wb.title = `${company.name} financial analysis`;
  // ExcelJS cannot store cached results of 0 or blank, so make Excel recalculate everything on open.
  wb.calcProperties = { fullCalcOnLoad: true };

  const analysis = analyze(company);
  const nYears = company.years.length;
  const lastYearCol = FIRST_YEAR_COL + nYears - 1;

  const inLay = inputsLayout();
  const anLay = analysisLayout();
  const flLay = flagsLayout();

  /* ------------------------------- Inputs ------------------------------- */
  const wsIn = wb.addWorksheet(SHEET_INPUTS, { views: [{ state: 'frozen', xSplit: 2, ySplit: HEADER_ROW }] });
  wsIn.getColumn(1).width = 56;
  wsIn.getColumn(2).width = 18;
  for (let i = 0; i < nYears; i++) wsIn.getColumn(FIRST_YEAR_COL + i).width = 14;

  wsIn.getCell('A1').value = 'BankerLens inputs';
  wsIn.getCell('A1').font = base({ bold: true, size: 14 });
  const meta: [string, string][] = [
    ['Company', company.name],
    ['Currency', company.currency],
    ['Units', company.unit],
    ['Sector', company.sector],
  ];
  meta.forEach(([k, v], i) => {
    wsIn.getCell(2 + i, 1).value = k;
    wsIn.getCell(2 + i, 1).font = base({ bold: true });
    wsIn.getCell(2 + i, 2).value = v;
    wsIn.getCell(2 + i, 2).font = base({ color: { argb: 'FF0000FF' } });
  });
  wsIn.getCell('A7').value =
    'How to use: edit only the blue cells (B2:B5 and the year columns). Enter costs and outflows as positive numbers. Blank counts as 0. Keep the Code column (B) unchanged so the app can re-import this file. Years must be consecutive.';
  wsIn.getCell('A7').font = base({ italic: true, color: { argb: 'FF52514E' } });

  headerStyle(wsIn.getCell(HEADER_ROW, 1));
  headerStyle(wsIn.getCell(HEADER_ROW, 2));
  wsIn.getCell(HEADER_ROW, 1).value = `Line item (${moneyUnit(company)})`;
  wsIn.getCell(HEADER_ROW, 2).value = 'Code';
  company.years.forEach((y, i) => {
    const c = wsIn.getCell(HEADER_ROW, FIRST_YEAR_COL + i);
    c.value = y;
    c.numFmt = '0';
    headerStyle(c, 'right');
    const mo = monthsOf(input, y);
    if (mo < 12) c.note = { texts: [{ text: `${y} covers ${mo} months. Income statement and cash flow figures in this column were multiplied by 12/${mo} (annualised, no seasonal adjustment) before they were written here. Balance sheet figures are as reported. Enter full-year figures if you edit this column.`, font: { name: FONT, size: 9 } }] };
  });

  inLay.headers.forEach((h) => bandRow(wsIn, h.row, lastYearCol, h.title));
  for (const fld of FIELDS) {
    const row = inLay.rows[fld.key];
    const a = wsIn.getCell(row, 1);
    a.value = fld.label;
    a.font = base();
    if (fld.hint) a.note = { texts: [{ text: fld.hint, font: { name: FONT, size: 9 } }] };
    const b = wsIn.getCell(row, 2);
    b.value = fld.key;
    b.font = base({ color: { argb: 'FF898781' }, size: 9 });
    company.years.forEach((y, i) => {
      const cell = wsIn.getCell(row, FIRST_YEAR_COL + i);
      const v = company.data[String(y)]?.[fld.key];
      if (typeof v === 'number') cell.value = v;
      cell.numFmt = EXCEL_FORMATS.money;
      cell.font = base({ color: { argb: 'FF0000FF' } });
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INPUT_FILL } };
    });
  }
  // Meta cells are inputs too
  for (let r = 2; r <= 5; r++) wsIn.getCell(r, 2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INPUT_FILL } };

  /* ------------------------------ Analysis ------------------------------ */
  const wsAn = wb.addWorksheet(SHEET_ANALYSIS, { views: [{ state: 'frozen', xSplit: 2, ySplit: HEADER_ROW }] });
  wsAn.getColumn(1).width = 56;
  wsAn.getColumn(2).width = 10;
  for (let i = 0; i < nYears; i++) wsAn.getColumn(FIRST_YEAR_COL + i).width = 14;
  wsAn.getCell('A1').value = `${company.name}: financial analysis`;
  wsAn.getCell('A1').font = base({ bold: true, size: 14 });
  wsAn.getCell('A2').value = `Amounts in ${moneyUnit(company)}. Every figure below is a live formula driven by the Inputs sheet. n.m. appears as a blank cell.`;
  wsAn.getCell('A2').font = base({ italic: true, color: { argb: 'FF52514E' } });
  headerStyle(wsAn.getCell(HEADER_ROW, 1));
  headerStyle(wsAn.getCell(HEADER_ROW, 2));
  wsAn.getCell(HEADER_ROW, 1).value = 'Metric';
  wsAn.getCell(HEADER_ROW, 2).value = 'Unit';
  company.years.forEach((y, i) => {
    const c = wsAn.getCell(HEADER_ROW, FIRST_YEAR_COL + i);
    c.value = y;
    c.numFmt = '0';
    headerStyle(c, 'right');
  });

  const refs: ExcelRefs = {
    field: (key, yi) => `${SHEET_INPUTS}!${colLetter(FIRST_YEAR_COL + yi)}${inLay.rows[key]}`,
    metric: (key, yi) => `${SHEET_ANALYSIS}!${colLetter(FIRST_YEAR_COL + yi)}${anLay.rows[key]}`,
    dataRange: (yi) => {
      const c = colLetter(FIRST_YEAR_COL + yi);
      return `${SHEET_INPUTS}!${c}$${inLay.first}:${c}$${inLay.last}`;
    },
  };

  anLay.headers.forEach((h) => bandRow(wsAn, h.row, lastYearCol, h.title));
  for (const def of METRICS) {
    const row = anLay.rows[def.key];
    wsAn.getCell(row, 1).value = def.label;
    wsAn.getCell(row, 1).font = base();
    wsAn.getCell(row, 2).value = FMT_UNIT[def.fmt];
    wsAn.getCell(row, 2).font = base({ color: { argb: 'FF898781' }, size: 9 });
    company.years.forEach((_, yi) => {
      const cell = wsAn.getCell(row, FIRST_YEAR_COL + yi);
      cell.numFmt = EXCEL_FORMATS[def.fmt];
      cell.font = base();
      cell.alignment = { horizontal: 'right' };
      const formula = toExcelFormula(def.expr, refs, yi);
      if (formula === null) return; // needs a prior year that does not exist
      const v = analysis.metrics[def.key][yi];
      cell.value = { formula, result: v === null ? '' : v } as ExcelJS.CellFormulaValue;
    });
  }

  /* ------------------------------- Flags -------------------------------- */
  const wsFl = wb.addWorksheet(SHEET_FLAGS, { views: [{ state: 'frozen', xSplit: 2, ySplit: HEADER_ROW }] });
  wsFl.getColumn(1).width = 62;
  wsFl.getColumn(2).width = 30;
  wsFl.getColumn(3).width = 10;
  wsFl.getColumn(4).width = 9;
  wsFl.getColumn(5).width = 11;
  wsFl.getColumn(6).width = 11;
  for (let i = 0; i < nYears; i++) wsFl.getColumn(FLAG_FIRST_YEAR_COL + i).width = 9;
  wsFl.getCell('A1').value = `${company.name}: red flags`;
  wsFl.getCell('A1').font = base({ bold: true, size: 14 });
  wsFl.getCell('A2').value =
    'FLAG appears when a metric breaches its threshold. Thresholds (blue, column E, and lower bound in F) are editable and the sheet recalculates. They are generic screening levels, not policy: tune to the sector.';
  wsFl.getCell('A2').font = base({ italic: true, color: { argb: 'FF52514E' } });
  ['Check', 'Metric', 'Severity', 'Test', 'Threshold', 'Lower bound'].forEach((t, i) => {
    const c = wsFl.getCell(HEADER_ROW, i + 1);
    c.value = t;
    headerStyle(c, i >= 2 ? 'center' : 'left');
  });
  company.years.forEach((y, i) => {
    const c = wsFl.getCell(HEADER_ROW, FLAG_FIRST_YEAR_COL + i);
    c.value = y;
    c.numFmt = '0';
    headerStyle(c, 'center');
  });

  const flagCache = new Set(analysis.flags.map((h) => `${h.ruleId}|${h.year}`));
  for (const rule of FLAG_RULES) {
    const row = flLay.rows[rule.id];
    const metric = METRIC_BY_KEY[rule.metric];
    wsFl.getCell(row, 1).value = rule.label;
    wsFl.getCell(row, 2).value = metric.label;
    wsFl.getCell(row, 3).value = rule.severity;
    wsFl.getCell(row, 4).value = rule.op;
    const thr = wsFl.getCell(row, 5);
    thr.value = rule.threshold;
    thr.numFmt = metric.fmt === 'pct' ? '0.0%' : '0.00';
    thr.font = base({ color: { argb: 'FF0000FF' } });
    thr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INPUT_FILL } };
    const lo = wsFl.getCell(row, 6);
    if (rule.lo !== undefined) {
      lo.value = rule.lo;
      lo.numFmt = '0.00';
    }
    lo.font = base({ color: { argb: 'FF0000FF' } });
    lo.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: INPUT_FILL } };
    for (const c of [1, 2, 3, 4]) wsFl.getCell(row, c).font = base();
    wsFl.getCell(row, 3).alignment = { horizontal: 'center' };
    wsFl.getCell(row, 4).alignment = { horizontal: 'center' };

    company.years.forEach((y, yi) => {
      const ref = `${SHEET_ANALYSIS}!${colLetter(FIRST_YEAR_COL + yi)}${anLay.rows[rule.metric]}`;
      const cmp = rule.op === '<' ? `${ref}<$E${row}` : `${ref}>$E${row}`;
      const cond = rule.lo !== undefined ? `AND(${ref}>=$F${row},${cmp})` : cmp;
      const formula = `IF(ISNUMBER(${ref}),IF(${cond},"FLAG",""),"")`;
      const cell = wsFl.getCell(row, FLAG_FIRST_YEAR_COL + yi);
      cell.value = { formula, result: flagCache.has(`${rule.id}|${y}`) ? 'FLAG' : '' } as ExcelJS.CellFormulaValue;
      cell.font = base({ bold: true });
      cell.alignment = { horizontal: 'center' };
    });
  }
  const lastFlagCol = colLetter(FLAG_FIRST_YEAR_COL + nYears - 1);
  const firstFlagCol = colLetter(FLAG_FIRST_YEAR_COL);
  const area = `${firstFlagCol}${flLay.first}:${lastFlagCol}${flLay.last}`;
  const cf = (sev: string, argb: string, n: number): ExcelJS.ConditionalFormattingRule => ({
    type: 'expression',
    priority: n,
    formulae: [`AND(${firstFlagCol}${flLay.first}="FLAG",$C${flLay.first}="${sev}")`],
    style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb } } },
  });
  wsFl.addConditionalFormatting({ ref: area, rules: [cf('high', 'FFF4B6B6', 1), cf('medium', 'FFFBE3A6', 2), cf('low', 'FFE8E6C8', 3)] });

  /* ------------------------ Credit and parameters ------------------------ */
  addCreditSheets(wb, company, analysis, creditOverrides, macro);
  addMacroSheet(wb, macro, todayIso());
  addScenarioSheets(wb, company, analysis, creditOverrides, macro);
  addValuationSheet(wb, company, analysis, creditOverrides);

  /* ---------------------------- Definitions ----------------------------- */
  const wsDf = wb.addWorksheet(SHEET_DEFS);
  wsDf.getColumn(1).width = 44;
  wsDf.getColumn(2).width = 26;
  wsDf.getColumn(3).width = 70;
  wsDf.getColumn(4).width = 90;
  wsDf.getCell('A1').value = 'Definitions and conventions';
  wsDf.getCell('A1').font = base({ bold: true, size: 14 });
  const conv = [
    'Blank inputs count as 0 inside a year that has any data. A year with no inputs shows blank results.',
    'Costs and outflows are entered as positive numbers. Other non-operating items: gains positive, losses negative.',
    'Ratios show blank (n.m.) when the denominator is zero or negative, so a meaningless number never appears.',
    'Return and turnover ratios use average balances when the prior year exists, otherwise the closing balance.',
    "Altman Z'' uses book equity (Altman double-prime model). It is a screening signal and does not replace credit judgement.",
    'This workbook is generated by BankerLens. Formulas mirror the app exactly; the app is the source of truth for definitions.',
  ];
  conv.forEach((t, i) => {
    wsDf.getCell(2 + i, 1).value = t;
    wsDf.getCell(2 + i, 1).font = base();
  });
  const hr = 2 + conv.length + 1;
  ['Metric', 'Group', 'Formula in words', 'What it tells you'].forEach((t, i) => {
    const c = wsDf.getCell(hr, i + 1);
    c.value = t;
    headerStyle(c);
  });
  let dr = hr + 1;
  for (const g of GROUPS) {
    for (const def of METRICS.filter((x) => x.group === g)) {
      const label = (kind: 'field' | 'metric', key: string) => (kind === 'field' ? FIELD_BY_KEY[key].label : METRIC_BY_KEY[key].label);
      wsDf.getCell(dr, 1).value = def.label;
      wsDf.getCell(dr, 2).value = def.group;
      wsDf.getCell(dr, 3).value = toText(def.expr, label);
      wsDf.getCell(dr, 4).value = def.desc;
      for (let c = 1; c <= 4; c++) {
        wsDf.getCell(dr, c).font = base();
        wsDf.getCell(dr, c).alignment = { wrapText: true, vertical: 'top' };
      }
      dr++;
    }
  }
  return wb;
}

export async function workbookToBytes(wb: ExcelJS.Workbook): Promise<ArrayBuffer> {
  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}
