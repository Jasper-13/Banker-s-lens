import ExcelJS from 'exceljs';
import { annualised } from '../engine/company';
import { toExcel, type XlCtx } from '../credit/calc';
import { CALC_EXCEL_FORMATS } from '../credit/format';
import { resolveParams, tableRows, type ParamOverrides } from '../credit/params';
import { analyze } from '../engine/analyze';
import { METRIC_BY_KEY } from '../engine/metrics';
import { EXCEL_FORMATS } from '../engine/format';
import type { Company } from '../engine/types';
import { V_CALC_BY_KEY } from '../valuation/defs';
import { vFormulaText, vRefLabel } from '../valuation/describe';
import { leafValues } from '../valuation/run';
import { runScreen, type ScreenRow } from '../valuation/screen';
import { SCREEN_CALCS, SCREEN_LEAVES, isScreenCalc } from '../valuation/screenSet';
import { CPARAMS_REF, paramsLayout, SHEET_CPARAMS } from './creditLayout';
import { writeParamsSheet } from './creditSheets';
import { colLetter, HEADER_ROW } from './layout';
import { SCR_FIRST_COL, SHEET_SCREENER, screenerLayout } from './screenerLayout';

const FONT = 'Calibri';
const NAVY = 'FF1F3A4D';
const SECTION_FILL = 'FFE6ECF0';
const INPUT_FILL = 'FFFFFDF2';
const base = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, ...extra });
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/** Excel number format for a figure taken from a company, by the kind of reference it is. */
function leafFormat(name: string): string {
  const ns = name.slice(0, name.indexOf('.'));
  const key = name.slice(name.indexOf('.') + 1);
  if (ns === 'c') return CALC_EXCEL_FORMATS[V_CALC_BY_KEY[key].fmt];
  if (ns === 'm') return EXCEL_FORMATS[METRIC_BY_KEY[key].fmt];
  if (ns === 'a') {
    const d = key.indexOf('.');
    const stat = key.slice(0, d);
    return stat === 'avg' || stat === 'min' ? EXCEL_FORMATS[METRIC_BY_KEY[key.slice(d + 1)].fmt] : '0';
  }
  return '0';
}

export interface ScreenerWorkbook {
  wb: ExcelJS.Workbook;
  /** The companies in the order of the columns, with their ranking details. */
  rows: ScreenRow[];
}

/**
 * The Screener workbook: companies across, the screen calculation as live formulas. The figures each score starts from
 * are values taken from the companies at the time of export (they come from each company's own workbook, where they are live).
 * Change a weight, a band or a gate on the Credit parameters sheet and the scores, gates and ranks recalculate.
 */
export function buildScreenerWorkbook(companies: Company[], overrides: ParamOverrides = {}): ScreenerWorkbook {
  const rows = runScreen(companies, overrides);
  const byId = new Map(companies.map((c) => [c.id, c]));
  const ordered = rows.map((r) => byId.get(r.id)!);
  const n = rows.length;
  const lay = screenerLayout();
  const pLay = paramsLayout();
  const params = resolveParams(overrides);
  const firstCol = colLetter(SCR_FIRST_COL);
  const lastCol = colLetter(SCR_FIRST_COL + Math.max(n, 1) - 1);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'BankerLens';
  wb.created = new Date();
  wb.title = 'BankerLens cash flow screen';
  wb.calcProperties = { fullCalcOnLoad: true };

  const ws = wb.addWorksheet(SHEET_SCREENER, { views: [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW }] });
  const wsP = wb.addWorksheet(SHEET_CPARAMS, { views: [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW }] });
  writeParamsSheet(wsP, overrides);

  const pCell = (key: string): string => {
    if (key in pLay.scalarRows) return `${CPARAMS_REF}!$B$${pLay.scalarRows[key]}`;
    const m = /^(\w+)\.(\d+)\.(\w+)$/.exec(key);
    if (m) {
      const t = pLay.tables[m[1]];
      if (t && t.cols[m[3]]) return `${CPARAMS_REF}!$${colLetter(t.cols[m[3]])}$${t.firstRow + Number(m[2]) - 1}`;
    }
    throw new Error(`Unknown parameter ${key}`);
  };
  const ctxFor = (col: string): XlCtx => ({
    ref(name) {
      const dot = name.indexOf('.');
      const ns = name.slice(0, dot);
      const key = name.slice(dot + 1);
      if (ns === 'p') return pCell(key);
      if (ns === 'c' && isScreenCalc(key)) return `${col}${lay.calcRows[key]}`;
      const r = lay.leafRows[name];
      if (!r) throw new Error(`Unknown figure ${name}`);
      // A blank figure stays n.m. in arithmetic instead of counting as 0.
      return `IF(ISNUMBER(${col}${r}),${col}${r},"")`;
    },
    range(table, colKey) {
      const t = pLay.tables[table];
      if (!t || !t.cols[colKey]) throw new Error(`Unknown table column ${table}.${colKey}`);
      const c = colLetter(t.cols[colKey]);
      return `${CPARAMS_REF}!$${c}$${t.firstRow}:$${c}$${t.lastRow}`;
    },
    rows: (table) => tableRows(table),
  });

  /* --------------------------------- sheet --------------------------------- */
  ws.getColumn(1).width = 66;
  for (let i = 0; i < Math.max(n, 1); i++) ws.getColumn(SCR_FIRST_COL + i).width = 20;
  ws.getCell('A1').value = 'Cash flow screen';
  ws.getCell('A1').font = base({ bold: true, size: 14 });
  [
    'Each column is one company, in ranking order. Blue cells are figures taken from that company when this file was exported: the latest year, and averages over its last three years. They are live on each company\'s own Valuation sheet. A blank blue cell is n.m.',
    'Everything below the blue cells is a live formula: factor scores, gates, the screen score and the rank. Change a weight, a band or a gate on the Credit parameters sheet (Gem screen group) and the ranking recalculates. To change the figures themselves, change them in the app and export again.',
    'A ranking aid on the numbers entered. It does not predict returns and does not replace analysis. Fictional companies in the examples are not real.',
  ].forEach((t, i) => {
    const c = ws.getCell(2 + i, 1);
    c.value = t;
    c.font = base({ italic: true, color: { argb: 'FF52514E' } });
  });
  const head = ws.getCell(HEADER_ROW, 1);
  head.value = 'Item';
  head.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
  head.fill = solid(NAVY);
  rows.forEach((r, i) => {
    const c = ws.getCell(HEADER_ROW, SCR_FIRST_COL + i);
    c.value = r.name;
    c.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
    c.fill = solid(NAVY);
    c.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
  });
  for (const b of lay.bands) {
    for (let c = 1; c < SCR_FIRST_COL + Math.max(n, 1); c++) {
      const cell = ws.getCell(b.row, c);
      cell.fill = solid(SECTION_FILL);
      cell.font = base({ bold: true });
    }
    ws.getCell(b.row, 1).value = b.title;
  }

  const label = (r: number, text: string, bold = false) => {
    const c = ws.getCell(r, 1);
    c.value = text;
    c.font = base({ bold });
  };
  label(lay.rank, 'Rank', true);
  label(lay.score, 'Screen score (0 to 100)', true);
  label(lay.gates, 'Gates failed', true);
  label(lay.status, 'Status', true);
  for (const name of SCREEN_LEAVES) label(lay.leafRows[name], vRefLabel(name));
  for (const c of SCREEN_CALCS) label(lay.calcRows[c.key], c.label);
  label(lay.rankable, 'Ranked in the list (1 yes)');
  label(lay.scoreNum, 'Score used for ranking (not ranked is -1)');

  const ref = (col: string, key: string) => `${col}${lay.calcRows[key]}`;
  rows.forEach((row, i) => {
    const colNo = SCR_FIRST_COL + i;
    const col = colLetter(colNo);
    const company = annualised(ordered[i]);
    const analysis = analyze(company);
    const leaves = leafValues(company, analysis, overrides, SCREEN_LEAVES);

    // figures taken from the company
    for (const name of SCREEN_LEAVES) {
      const cell = ws.getCell(lay.leafRows[name], colNo);
      const v = leaves[name];
      if (v !== null) cell.value = v;
      cell.numFmt = leafFormat(name);
      cell.alignment = { horizontal: 'right' };
      cell.font = base({ color: { argb: 'FF0000FF' } });
      cell.fill = solid(INPUT_FILL);
    }

    // live screen calculation
    const ctx = ctxFor(col);
    for (const c of SCREEN_CALCS) {
      const cell = ws.getCell(lay.calcRows[c.key], colNo);
      const v = row.result.values[c.key];
      cell.value = { formula: `IFERROR(${toExcel(c.expr, ctx)},"")`, result: v === null ? '' : v } as ExcelJS.CellFormulaValue;
      cell.numFmt = CALC_EXCEL_FORMATS[c.fmt];
      cell.alignment = { horizontal: 'right' };
      cell.font = base();
    }

    // ranking helpers and the result rows
    const avg = ref(col, 'gem_avg');
    const hist = ref(col, 'gt_hist');
    const failed = ref(col, 'gates_failed');
    const hard = pCell('gate_hard');
    const rankableCell = ws.getCell(lay.rankable, colNo);
    const isRanked = row.status === 'ranked';
    rankableCell.value = { formula: `IFERROR(IF(ISNUMBER(${avg}),IF(${hist}=1,IF(OR(${failed}=0,${hard}<1),1,0),0),0),0)`, result: isRanked ? 1 : 0 } as ExcelJS.CellFormulaValue;
    const rk = `${col}${lay.rankable}`;
    const scoreCell = ref(col, 'gem_score');
    const numCell = ws.getCell(lay.scoreNum, colNo);
    numCell.value = { formula: `IFERROR(IF(${rk}=1,${scoreCell},-1),-1)`, result: isRanked && row.score !== null ? row.score : -1 } as ExcelJS.CellFormulaValue;
    const sn = `${col}${lay.scoreNum}`;
    const allScores = `$${firstCol}$${lay.scoreNum}:$${lastCol}$${lay.scoreNum}`;
    const rankCell = ws.getCell(lay.rank, colNo);
    rankCell.value = { formula: `IFERROR(IF(${rk}=1,1+SUMPRODUCT((ROUND(${allScores},6)>ROUND(${sn},6))*1),""),"")`, result: row.rank === null ? '' : row.rank } as ExcelJS.CellFormulaValue;
    rankCell.numFmt = '0';
    const sc = ws.getCell(lay.score, colNo);
    sc.value = { formula: `IFERROR(${scoreCell},"")`, result: row.score === null ? '' : row.score } as ExcelJS.CellFormulaValue;
    sc.numFmt = '0.0';
    const gc = ws.getCell(lay.gates, colNo);
    gc.value = { formula: `IFERROR(${failed},"")`, result: row.gatesFailed } as ExcelJS.CellFormulaValue;
    gc.numFmt = '0';
    const st = ws.getCell(lay.status, colNo);
    const statusText = row.status === 'ranked' ? 'Ranked' : row.status === 'gated' ? 'Fails a gate' : 'Not ranked';
    st.value = { formula: `IFERROR(IF(${rk}=1,"Ranked",IF(AND(ISNUMBER(${avg}),${hist}=1),"Fails a gate","Not ranked")),"Not ranked")`, result: statusText } as ExcelJS.CellFormulaValue;
    for (const c of [rankableCell, numCell, rankCell, sc, gc, st]) {
      c.alignment = { horizontal: 'right' };
      c.font = base({ bold: c === rankCell || c === sc });
    }
    rankableCell.numFmt = '0';
    numCell.numFmt = '0.00';
  });

  // How each calculation is worked out, in a note beside the first company column's row (as text, in the column after the companies)
  const noteCol = SCR_FIRST_COL + Math.max(n, 1) + 1;
  ws.getColumn(noteCol).width = 110;
  const noteHead = ws.getCell(HEADER_ROW, noteCol);
  noteHead.value = 'How it is worked out';
  noteHead.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
  noteHead.fill = solid(NAVY);
  for (const c of SCREEN_CALCS) {
    const cell = ws.getCell(lay.calcRows[c.key], noteCol);
    cell.value = `${c.desc} How: ${vFormulaText(c)}.`;
    cell.font = base({ color: { argb: 'FF52514E' }, size: 9 });
    cell.alignment = { wrapText: true, vertical: 'top' };
  }
  void params;
  return { wb, rows };
}

export async function screenerToBytes(wb: ExcelJS.Workbook): Promise<ArrayBuffer> {
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
