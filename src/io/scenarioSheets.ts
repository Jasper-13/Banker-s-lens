import type ExcelJS from 'exceljs';
import { toExcel, type XlCtx } from '../credit/calc';
import { CALCS } from '../credit/defs';
import { formulaText } from '../credit/describe';
import { CALC_EXCEL_FORMATS, PARAM_EXCEL_FORMATS } from '../credit/format';
import { SHOCK_KEYS, TABLE_BY_KEY, cellId, resolveParams, tableRows, type ParamOverrides } from '../credit/params';
import { latestIndex } from '../credit/run';
import { toExcelFormula, type ExcelRefs } from '../engine/expr';
import { FIELDS } from '../engine/fields';
import { EXCEL_FORMATS, FMT_UNIT } from '../engine/format';
import { GROUPS, METRICS } from '../engine/metrics';
import type { Analysis, Company } from '../engine/types';
import type { MacroState } from '../macro/indicators';
import { STRESS, STRESSED_FIELDS, NI_REPORTED } from '../scenario/defs';
import { stressText } from '../scenario/describe';
import { EXPOSURE_DEFS, resolveExposure } from '../scenario/exposure';
import { SCENARIOS, runScenarios } from '../scenario/run';
import { SUMMARY, summaryValue } from '../scenario/summary';
import { CPARAMS_REF, SHEET_CREDIT, creditLayout, paramsLayout } from './creditLayout';
import { analysisLayout, colLetter, FIRST_YEAR_COL, HEADER_ROW, inputsLayout, SHEET_ANALYSIS, SHEET_INPUTS } from './layout';
import { macroRef } from './macroLayout';
import { SC_CODE_COL, SC_COLS, SC_FIRST_COL, SC_NOTE_COL, SHEET_SCEN, SHEET_SCREDIT, scenarioCreditLayout, scenarioLayout } from './scenarioLayout';

const FONT = 'Calibri';
const NAVY = 'FF1F3A4D';
const SECTION_FILL = 'FFE6ECF0';
const INPUT_FILL = 'FFFFFDF2';
const base = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, ...extra });
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const SCEN_REF = `'${SHEET_SCREDIT}'`;

function headerCell(cell: ExcelJS.Cell, align: 'left' | 'right' = 'left') {
  cell.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
  cell.fill = solid(NAVY);
  cell.alignment = { horizontal: align, vertical: 'middle' };
}

function bandRow(ws: ExcelJS.Worksheet, row: number, title: string) {
  for (let c = 1; c <= SC_NOTE_COL; c++) {
    const cell = ws.getCell(row, c);
    cell.fill = solid(SECTION_FILL);
    cell.font = base({ bold: true });
  }
  ws.getCell(row, 1).value = title;
}

const cached = (v: number | null): number | string => (v === null ? '' : v);

/**
 * Adds the Scenarios and Scenario credit sheets. Every figure is a live formula built from the same
 * definitions as the screen (src/scenario/defs.ts, src/engine/metrics.ts, src/credit/defs.ts):
 *
 *   Scenarios: summary, exposure inputs, shocks (linked to Credit parameters), the stress calculations,
 *              the stressed input lines and the stressed ratios, one column per scenario.
 *   Scenario credit: the whole credit assessment run on the stressed figures, one column per scenario.
 *
 * The stress is applied to one fixed column: the latest year that had data when the file was exported.
 */
export function addScenarioSheets(wb: ExcelJS.Workbook, company: Company, analysis: Analysis, overrides: ParamOverrides, macro: MacroState): void {
  const runs = runScenarios(company, analysis, overrides, macro);
  const params = resolveParams(overrides);
  const exposure = resolveExposure(company);
  const sc = scenarioLayout();
  const cl = scenarioCreditLayout();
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

  const ws = wb.addWorksheet(SHEET_SCEN, { views: [{ state: 'frozen', xSplit: 2, ySplit: HEADER_ROW }] });
  const wc = wb.addWorksheet(SHEET_SCREDIT, { views: [{ state: 'frozen', xSplit: 2, ySplit: HEADER_ROW }] });

  const L = (col: number) => colLetter(col);
  const pCell = (key: string): string => {
    if (key in pLay.scalarRows) return `${CPARAMS_REF}!$B$${pLay.scalarRows[key]}`;
    const m = /^(\w+)\.(\d+)\.(\w+)$/.exec(key);
    if (m) {
      const t = pLay.tables[m[1]];
      if (t && t.cols[m[3]]) return `${CPARAMS_REF}!$${colLetter(t.cols[m[3]])}$${t.firstRow + Number(m[2]) - 1}`;
    }
    throw new Error(`Unknown parameter ${key}`);
  };

  /* --------------------------- references, per scenario column --------------------------- */
  const stressCtx = (col: number): XlCtx => ({
    ref(name) {
      const dot = name.indexOf('.');
      const ns = name.slice(0, dot);
      const key = name.slice(dot + 1);
      switch (ns) {
        case 's': {
          const r = sc.shockRows[key];
          if (!r) throw new Error(`Unknown shock ${key}`);
          return `${L(col)}${r}`;
        }
        case 'e': {
          const r = sc.exposureRows[key];
          if (!r) throw new Error(`Unknown exposure ${key}`);
          return `$${L(SC_FIRST_COL)}$${r}`;
        }
        case 'f': {
          const r = inLay.rows[key];
          if (!r) throw new Error(`Unknown field ${key}`);
          return `IF(${hasData},${SHEET_INPUTS}!${yearCol}${r},"")`;
        }
        case 'p':
          return pCell(key);
        case 'c': {
          const r = sc.stressRows[key];
          if (!r) throw new Error(`Unknown stress calc ${key}`);
          return `${L(col)}${r}`;
        }
        default:
          throw new Error(`Bad reference ${name}`);
      }
    },
    range() {
      throw new Error('Stress calcs do not use tables');
    },
    rows: () => 0,
  });

  // In the stressed column a pass-through input is a copy that turns a blank into 0, so a strict reference ("blank means n.m.") tests the
  // original Inputs cell instead. A field the stress replaces keeps testing its own stressed cell, as the engine does.
  const stressReplaced = new Set(STRESSED_FIELDS.map((f) => f.field));
  const metricRefs = (col: number): ExcelRefs => ({
    fieldPresent: (key, i) => (i === yi && !stressReplaced.has(key) && key !== NI_REPORTED ? `${SHEET_INPUTS}!${colLetter(FIRST_YEAR_COL + i)}${inLay.rows[key]}` : i === yi ? `${L(col)}${sc.fieldRows[key]}` : `${SHEET_INPUTS}!${colLetter(FIRST_YEAR_COL + i)}${inLay.rows[key]}`),
    field: (key, i) => (i === yi ? `${L(col)}${sc.fieldRows[key]}` : `${SHEET_INPUTS}!${colLetter(FIRST_YEAR_COL + i)}${inLay.rows[key]}`),
    metric: (key, i) => (i === yi ? `${L(col)}${sc.metricRows[key]}` : `${SHEET_ANALYSIS}!${colLetter(FIRST_YEAR_COL + i)}${anLay.rows[key]}`),
    dataRange: (i) => (i === yi ? `${L(col)}$${sc.fieldFirst}:${L(col)}$${sc.fieldLast}` : `${SHEET_INPUTS}!${colLetter(FIRST_YEAR_COL + i)}$${inLay.first}:${colLetter(FIRST_YEAR_COL + i)}$${inLay.last}`),
  });

  const creditCtx = (col: number): XlCtx => ({
    ref(name) {
      const dot = name.indexOf('.');
      const ns = name.slice(0, dot);
      const key = name.slice(dot + 1);
      switch (ns) {
        case 'in': {
          const r = crLay.inputRows[key];
          if (!r) throw new Error(`Unknown input ${key}`);
          return `${SHEET_CREDIT}!$B$${r}`;
        }
        case 'c': {
          const r = cl.calcRows[key];
          if (!r) throw new Error(`Unknown calc ${key}`);
          return `${L(col)}${r}`;
        }
        case 'p':
          if (key === 'pd_mult') return `${SHEET_SCEN}!${L(col)}${sc.stressRows.pd_mult_s}`;
          if (key === 'cof_shift') return `${SHEET_SCEN}!${L(col)}${sc.stressRows.cof_shift_s}`;
          return pCell(key);
        case 'm': {
          const r = sc.metricRows[key];
          if (!r) throw new Error(`Unknown metric ${key}`);
          return `${SHEET_SCEN}!${L(col)}${r}`;
        }
        case 'f': {
          const r = sc.fieldRows[key];
          if (!r) throw new Error(`Unknown field ${key}`);
          return `IF(${hasData},${SHEET_SCEN}!${L(col)}${r},"")`;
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
    range(table, colKey) {
      const t = pLay.tables[table];
      if (!t || !t.cols[colKey]) throw new Error(`Unknown table column ${table}.${colKey}`);
      const c = colLetter(t.cols[colKey]);
      return `${CPARAMS_REF}!$${c}$${t.firstRow}:$${c}$${t.lastRow}`;
    },
    rows: (table) => tableRows(table),
  });

  /* ------------------------------------ Scenarios sheet ------------------------------------ */
  ws.getColumn(1).width = 62;
  ws.getColumn(SC_CODE_COL).width = 16;
  for (const c of SC_COLS) ws.getColumn(c).width = 16;
  ws.getColumn(SC_NOTE_COL).width = 100;
  ws.getCell('A1').value = `${company.name}: scenarios`;
  ws.getCell('A1').font = base({ bold: true, size: 14 });
  const colName = company.years[yi] ?? 'latest';
  [
    `Amounts in ${unit}. The stress is applied to the ${colName} column of the Inputs sheet, fixed when this file was exported. It is a single step on the latest year, not a multi-year projection.`,
    'Edit the shocks on the Credit parameters sheet (Scenarios group) and the exposure inputs here (blue). Everything else is a live formula. The shock sizes are illustrative, not forecasts.',
    'Keep the Code column unchanged so the app can re-import the exposure inputs.',
  ].forEach((t, i) => {
    const c = ws.getCell(2 + i, 1);
    c.value = t;
    c.font = base({ italic: true, color: { argb: 'FF52514E' } });
  });
  ['Item', 'Code', ...SCENARIOS.map((s) => s.label), 'Notes and how it is worked out'].forEach((t, i) => {
    const c = ws.getCell(HEADER_ROW, i + 1);
    c.value = t;
    headerCell(c, i >= 2 && i <= 4 ? 'right' : 'left');
  });
  for (const b of sc.bands) bandRow(ws, b.row, b.title);

  // Summary
  for (const row of SUMMARY) {
    const r = sc.summaryRows[row.key];
    ws.getCell(r, 1).value = row.label;
    ws.getCell(r, 1).font = base({ bold: true });
    SC_COLS.forEach((col, i) => {
      let formula: string;
      if (row.src === 'stress') formula = `${L(col)}${sc.stressRows[row.ref]}`;
      else if (row.src === 'metric') formula = `${L(col)}${sc.metricRows[row.ref]}`;
      else formula = `${SCEN_REF}!${L(col)}${cl.calcRows[row.ref]}`;
      const cell = ws.getCell(r, col);
      cell.value = { formula, result: cached(summaryValue(row, runs[i])) } as ExcelJS.CellFormulaValue;
      cell.numFmt = CALC_EXCEL_FORMATS[row.fmt];
      cell.font = base({ bold: true });
      cell.alignment = { horizontal: 'right' };
    });
  }

  // Exposure inputs (value in column C only)
  for (const d of EXPOSURE_DEFS) {
    const r = sc.exposureRows[d.key];
    ws.getCell(r, 1).value = d.label;
    ws.getCell(r, 1).font = base();
    const cell = ws.getCell(r, SC_FIRST_COL);
    const stored = company.exposure?.v[d.key];
    if (typeof stored === 'number') cell.value = Math.min(1, Math.max(0, stored));
    cell.numFmt = '0.0%';
    cell.font = base({ color: { argb: 'FF0000FF' } });
    cell.fill = solid(INPUT_FILL);
    cell.alignment = { horizontal: 'right' };
    cell.dataValidation = { type: 'decimal', operator: 'between', allowBlank: true, formulae: [0, 1], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not allowed', error: 'Enter a percentage from 0% to 100%.' };
    ws.getCell(r, SC_CODE_COL).value = `x_${d.key}`;
    ws.getCell(r, SC_CODE_COL).font = base({ color: { argb: 'FF898781' }, size: 9 });
    const n = ws.getCell(r, SC_NOTE_COL);
    n.value = `${d.hint} Enter as a percentage, for example 40%. Blank counts as 0%.`;
    n.font = base({ color: { argb: 'FF52514E' }, size: 9 });
    n.alignment = { wrapText: true, vertical: 'top' };
  }

  // Shocks, linked to the parameter sheet
  const scn = pLay.tables.scn;
  SHOCK_KEYS.forEach((k, i) => {
    const r = sc.shockRows[k];
    ws.getCell(r, 1).value = TABLE_BY_KEY.scn.rows[i].label;
    ws.getCell(r, 1).font = base();
    SCENARIOS.forEach((s, j) => {
      const cell = ws.getCell(r, SC_COLS[j]);
      cell.value = { formula: `${CPARAMS_REF}!$${colLetter(scn.cols[s.id])}$${scn.firstRow + i}`, result: params[cellId('scn', i + 1, s.id)] } as ExcelJS.CellFormulaValue;
      cell.numFmt = PARAM_EXCEL_FORMATS.pct;
      cell.font = base();
      cell.alignment = { horizontal: 'right' };
    });
    ws.getCell(r, SC_CODE_COL).value = k;
    ws.getCell(r, SC_CODE_COL).font = base({ color: { argb: 'FF898781' }, size: 9 });
  });

  // Stress calculations
  for (const d of STRESS) {
    const r = sc.stressRows[d.key];
    ws.getCell(r, 1).value = d.label;
    ws.getCell(r, 1).font = base();
    ws.getCell(r, SC_CODE_COL).value = d.key;
    ws.getCell(r, SC_CODE_COL).font = base({ color: { argb: 'FF898781' }, size: 9 });
    SC_COLS.forEach((col, i) => {
      const cell = ws.getCell(r, col);
      cell.value = { formula: `IFERROR(${toExcel(d.expr, stressCtx(col))},"")`, result: cached(runs[i].values[d.key]) } as ExcelJS.CellFormulaValue;
      cell.numFmt = CALC_EXCEL_FORMATS[d.fmt];
      cell.font = base();
      cell.alignment = { horizontal: 'right' };
    });
    const n = ws.getCell(r, SC_NOTE_COL);
    n.value = `${d.desc} How: ${stressText(d)}.`;
    n.font = base({ color: { argb: 'FF52514E' }, size: 9 });
    n.alignment = { wrapText: true, vertical: 'top' };
  }

  // Stressed input lines
  const replaced = new Map(STRESSED_FIELDS.map((f) => [f.field, f.calc]));
  for (const f of FIELDS) {
    const r = sc.fieldRows[f.key];
    ws.getCell(r, 1).value = f.label;
    ws.getCell(r, 1).font = base();
    ws.getCell(r, SC_CODE_COL).value = f.key;
    ws.getCell(r, SC_CODE_COL).font = base({ color: { argb: 'FF898781' }, size: 9 });
    SC_COLS.forEach((col, i) => {
      const inCell = `${SHEET_INPUTS}!${yearCol}${inLay.rows[f.key]}`;
      let formula: string;
      const calc = replaced.get(f.key);
      if (calc) formula = `${L(col)}${sc.stressRows[calc]}`;
      else if (f.key === NI_REPORTED) formula = `IF(ISNUMBER(${inCell}),IF(ISNUMBER(${L(col)}${sc.stressRows.ni_delta}),${inCell}+${L(col)}${sc.stressRows.ni_delta},""),"")`;
      else formula = `IF(${hasData},${inCell},"")`;
      const row = runs[i].stressed.data[String(company.years[yi])];
      const v = li >= 0 ? (row?.[f.key] ?? (f.key === NI_REPORTED ? null : 0)) : null;
      const cell = ws.getCell(r, col);
      cell.value = { formula, result: cached(v) } as ExcelJS.CellFormulaValue;
      cell.numFmt = EXCEL_FORMATS.money;
      cell.font = base({ bold: replaced.has(f.key) });
      cell.alignment = { horizontal: 'right' };
    });
  }

  // Stressed ratios, by the same expression trees as the Analysis sheet
  for (const g of GROUPS) {
    for (const def of METRICS.filter((x) => x.group === g)) {
      const r = sc.metricRows[def.key];
      ws.getCell(r, 1).value = def.label;
      ws.getCell(r, 1).font = base();
      ws.getCell(r, SC_CODE_COL).value = FMT_UNIT[def.fmt];
      ws.getCell(r, SC_CODE_COL).font = base({ color: { argb: 'FF898781' }, size: 9 });
      SC_COLS.forEach((col, i) => {
        const formula = toExcelFormula(def.expr, metricRefs(col), yi);
        if (formula === null) return; // needs a prior year that does not exist
        const v = li >= 0 ? runs[i].analysis.metrics[def.key][yi] : null;
        const cell = ws.getCell(r, col);
        cell.value = { formula, result: cached(v) } as ExcelJS.CellFormulaValue;
        cell.numFmt = EXCEL_FORMATS[def.fmt];
        cell.font = base();
        cell.alignment = { horizontal: 'right' };
      });
    }
  }

  /* ---------------------------------- Scenario credit sheet --------------------------------- */
  wc.getColumn(1).width = 58;
  wc.getColumn(SC_CODE_COL).width = 16;
  for (const c of SC_COLS) wc.getColumn(c).width = 16;
  wc.getColumn(SC_NOTE_COL).width = 100;
  wc.getCell('A1').value = `${company.name}: credit assessment under each scenario`;
  wc.getCell('A1').font = base({ bold: true, size: 14 });
  [
    `Amounts in ${unit}. The same calculations as the Credit sheet, run on the stressed figures of the Scenarios sheet. The proposal inputs and qualitative scores are taken from the Credit sheet, so they are the same in every scenario.`,
    'The scenario changes the PD macro multiplier and the cost of funds change, and uses the stressed ratios. Parameters are on the Credit parameters sheet. Decision support only.',
  ].forEach((t, i) => {
    const c = wc.getCell(2 + i, 1);
    c.value = t;
    c.font = base({ italic: true, color: { argb: 'FF52514E' } });
  });
  ['Item', 'Code', ...SCENARIOS.map((s) => s.label), 'Notes and how it is worked out'].forEach((t, i) => {
    const c = wc.getCell(HEADER_ROW, i + 1);
    c.value = t;
    headerCell(c, i >= 2 && i <= 4 ? 'right' : 'left');
  });
  for (const b of cl.bands) {
    for (let c = 1; c <= SC_NOTE_COL; c++) {
      const cell = wc.getCell(b.row, c);
      cell.fill = solid(SECTION_FILL);
      cell.font = base({ bold: true });
    }
    wc.getCell(b.row, 1).value = b.title;
  }
  let n = 1;
  for (const c of CALCS) {
    const r = cl.calcRows[c.key];
    wc.getCell(r, 1).value = c.label;
    wc.getCell(r, 1).font = base();
    wc.getCell(r, SC_CODE_COL).value = c.key;
    wc.getCell(r, SC_CODE_COL).font = base({ color: { argb: 'FF898781' }, size: 9 });
    SC_COLS.forEach((col, i) => {
      const cell = wc.getCell(r, col);
      cell.value = { formula: `IFERROR(${toExcel(c.expr, creditCtx(col))},"")`, result: cached(runs[i].credit.values[c.key]) } as ExcelJS.CellFormulaValue;
      cell.numFmt = CALC_EXCEL_FORMATS[c.fmt];
      cell.font = base();
      cell.alignment = { horizontal: 'right' };
    });
    const note = wc.getCell(r, SC_NOTE_COL);
    note.value = `${c.desc} How: ${formulaText(c)}.`;
    note.font = base({ color: { argb: 'FF52514E' }, size: 9 });
    note.alignment = { wrapText: true, vertical: 'top' };
    if (c.fmt === 'passfail') {
      wc.addConditionalFormatting({
        ref: `${L(SC_FIRST_COL)}${r}:${L(SC_FIRST_COL + 2)}${r}`,
        rules: [{ type: 'cellIs', operator: 'equal', priority: n++, formulae: ['0'], style: { font: { color: { argb: 'FFB42323' }, bold: true } } }],
      });
    }
  }
}
