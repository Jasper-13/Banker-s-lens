import type ExcelJS from 'exceljs';
import { toExcel, type XlCtx } from '../credit/calc';
import { CALC_EXCEL_FORMATS } from '../credit/format';
import { resolveParams, tableRows, type ParamOverrides } from '../credit/params';
import { latestIndex } from '../credit/run';
import type { Analysis, Company } from '../engine/types';
import { todayIso } from '../macro/indicators';
import { V_CALC_BY_KEY, V_CALCS } from '../valuation/defs';
import { vFormulaText } from '../valuation/describe';
import { V_GROUPS, V_INPUTS, V_TEXT_LABEL, resolveValuation, sanitizeValuation, valuationIssues, windowRange, type VInputDef } from '../valuation/inputs';
import { runValuation } from '../valuation/run';
import { CPARAMS_REF, paramsLayout } from './creditLayout';
import { analysisLayout, colLetter, FIRST_YEAR_COL, HEADER_ROW, inputsLayout, SHEET_ANALYSIS, SHEET_INPUTS } from './layout';
import { noteOwner, SHEET_VALUATION, TEXT_AFTER, VAL_CODE_COL, VAL_NOTE_COL, VAL_SUMMARY_KEYS, valuationLayout } from './valuationLayout';

const FONT = 'Calibri';
const NAVY = 'FF1F3A4D';
const SECTION_FILL = 'FFE6ECF0';
const INPUT_FILL = 'FFFFFDF2';

const base = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, ...extra });
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function headerStyle(cell: ExcelJS.Cell, align: 'left' | 'right' | 'center' = 'left') {
  cell.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
  cell.fill = solid(NAVY);
  cell.alignment = { horizontal: align, vertical: 'middle' };
}

function inputFormat(def: VInputDef): string {
  if (def.kind === 'money') return '#,##0.00';
  if (def.kind === 'pct') return '0.00%';
  if (def.kind === 'num') return '0.00';
  return '0';
}

function validationFor(def: VInputDef): ExcelJS.DataValidation {
  if (def.kind === 'score') {
    return { type: 'whole', operator: 'between', allowBlank: true, formulae: [1, 5], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not allowed', error: 'Enter a whole number from 1 to 5.' };
  }
  const lo = def.min ?? 0;
  const hi = def.max ?? 1e12;
  return { type: 'decimal', operator: 'between', allowBlank: true, formulae: [lo, hi], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Not allowed', error: `Enter a number from ${lo} to ${hi}.` };
}

function noteFor(def: VInputDef): string {
  const bits: string[] = [];
  if (def.hint) bits.push(def.hint);
  if (def.kind === 'pct') bits.push('Enter as a percentage, for example 18%.');
  if (def.kind === 'score') bits.push('Score 1 (weak) to 5 (strong). Leave blank if not scored.');
  return bits.join(' ');
}

const stripYear = (label: string) => label.replace(/, (latest year|year \d)$/, '');

/**
 * Adds the Valuation sheet: market data, forecast drivers, discount rate and governance scores (blue inputs), then the
 * DCF, the sensitivity grids, the return on capital, the checks and the cash flow screen as live formulas built from the same
 * definitions as the screen (src/valuation/defs.ts). Statement figures come from one fixed column of the Analysis sheet: the
 * latest year with data when the file was exported (the last year if none). The three year averages use the three columns ending there.
 */
export function addValuationSheet(wb: ExcelJS.Workbook, company: Company, analysis: Analysis, overrides: ParamOverrides): void {
  const params = resolveParams(overrides);
  const result = runValuation(company, analysis, overrides);
  const inputs = resolveValuation(company.valuation);
  const clean = sanitizeValuation(company.valuation);
  const lay = valuationLayout();
  const pLay = paramsLayout();
  const inLay = inputsLayout();
  const anLay = analysisLayout();

  const nYears = company.years.length;
  const li = latestIndex(analysis);
  const yi = li >= 0 ? li : nYears - 1;
  const yearCol = colLetter(FIRST_YEAR_COL + yi);
  const prevCol = yi >= 1 ? colLetter(FIRST_YEAR_COL + yi - 1) : null;
  const w = windowRange(analysis);
  const wStart = li >= 0 ? w.start : 0;
  const wEnd = li >= 0 ? w.end : nYears - 1;
  const dataRange = (c: string) => `${SHEET_INPUTS}!${c}$${inLay.first}:${c}$${inLay.last}`;
  const hasData = `(COUNT(${dataRange(yearCol)})>0)`;
  const nYearsExpr = '(' + company.years.map((_, i) => `(COUNT(${dataRange(colLetter(FIRST_YEAR_COL + i))})>0)*1`).join('+') + ')';
  const unit = `${company.currency} ${company.unit}`;

  const ws = wb.addWorksheet(SHEET_VALUATION, { views: [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW }] });

  const pCell = (key: string): string => {
    if (key in pLay.scalarRows) return `${CPARAMS_REF}!$B$${pLay.scalarRows[key]}`;
    const m = /^(\w+)\.(\d+)\.(\w+)$/.exec(key);
    if (m) {
      const t = pLay.tables[m[1]];
      if (t && t.cols[m[3]]) return `${CPARAMS_REF}!$${colLetter(t.cols[m[3]])}$${t.firstRow + Number(m[2]) - 1}`;
    }
    throw new Error(`Unknown parameter ${key}`);
  };
  const cellAddr = (key: string): string => {
    const c = lay.cells[key];
    if (!c) throw new Error(`Unknown calc ${key}`);
    return `$${colLetter(c.col)}$${c.row}`;
  };

  const ctx: XlCtx = {
    ref(name) {
      const dot = name.indexOf('.');
      const ns = name.slice(0, dot);
      const key = name.slice(dot + 1);
      switch (ns) {
        case 'vi': {
          const r = lay.inputRows[key];
          if (!r) throw new Error(`Unknown valuation input ${key}`);
          // A blank input must stay n.m. in arithmetic, as it does on screen. A bare blank cell would count as 0.
          return `IF(ISNUMBER($B$${r}),$B$${r},"")`;
        }
        case 'c':
          return cellAddr(key);
        case 'p':
          return pCell(key);
        case 'm': {
          const r = anLay.rows[key];
          if (!r) throw new Error(`Unknown metric ${key}`);
          return `${SHEET_ANALYSIS}!${yearCol}${r}`;
        }
        case 'mp': {
          const r = anLay.rows[key];
          if (!r) throw new Error(`Unknown metric ${key}`);
          return prevCol ? `${SHEET_ANALYSIS}!${prevCol}${r}` : '""';
        }
        case 'f': {
          const r = inLay.rows[key];
          if (!r) throw new Error(`Unknown field ${key}`);
          return `IF(${hasData},${SHEET_INPUTS}!${yearCol}${r},"")`;
        }
        case 'a': {
          const d = key.indexOf('.');
          const stat = key.slice(0, d);
          const metric = key.slice(d + 1);
          const r = anLay.rows[metric];
          if (!r) throw new Error(`Unknown metric ${metric}`);
          const rng = `${SHEET_ANALYSIS}!${colLetter(FIRST_YEAR_COL + wStart)}${r}:${colLetter(FIRST_YEAR_COL + wEnd)}${r}`;
          switch (stat) {
            case 'avg':
              return `IF(COUNT(${rng})>0,AVERAGE(${rng}),"")`;
            case 'min':
              return `IF(COUNT(${rng})>0,MIN(${rng}),"")`;
            case 'pos':
              return `IF(COUNT(${rng})>0,COUNTIF(${rng},">0"),"")`;
            case 'n':
              return `COUNT(${rng})`;
            default:
              throw new Error(`Unknown statistic ${stat}`);
          }
        }
        case 'x':
          if (key === 'hasdata') return `(${hasData}*1)`;
          if (key === 'nyears') return nYearsExpr;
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

  /* ---------------------------------- sheet --------------------------------- */
  ws.getColumn(1).width = 62;
  for (let c = 2; c <= 7; c++) ws.getColumn(c).width = 16;
  ws.getColumn(VAL_CODE_COL).width = 16;
  ws.getColumn(VAL_NOTE_COL).width = 100;
  ws.getCell('A1').value = `${company.name}: valuation and cash flow screen`;
  ws.getCell('A1').font = base({ bold: true, size: 14 });
  const notes = [
    `Amounts in ${unit}. Statement figures come from the ${yi >= 0 ? company.years[yi] : 'latest'} column of the Analysis sheet, fixed when this file was exported, and the three year averages use the three columns ending there. The valuation date is the end of that year and forecast cash flows are discounted from year ends. If you add a later year, re-export from the app.`,
    'Blue cells are inputs. Everything else is a live formula. A result shows blank (n.m.) until every input it needs is entered, so a missing assumption never turns into a zero. Parameters, with their sources and dates, are on the Credit parameters sheet in the Valuation and Gem screen groups. Keep the Code column unchanged so the app can re-import this file.',
    'Decision support only. A DCF is only as good as the assumptions behind it, and the screen ranks companies on the numbers entered. It is not a forecast of returns.',
  ];
  notes.forEach((t, i) => {
    const c = ws.getCell(2 + i, 1);
    c.value = t;
    c.font = base({ italic: true, color: { argb: 'FF52514E' } });
  });
  const issues = valuationIssues(company.valuation, todayIso());
  if (issues.length) {
    const c = ws.getCell(5, 1);
    c.value = `Check the market inputs: ${issues.join(' ')}`;
    c.font = base({ italic: true, color: { argb: 'FFB42323' } });
  }
  ['Item', 'Value', '', '', '', '', '', 'Code', 'Notes and how it is worked out'].forEach((t, i) => {
    const c = ws.getCell(HEADER_ROW, i + 1);
    c.value = t;
    headerStyle(c, i === 1 ? 'right' : 'left');
  });
  for (const b of lay.bands) {
    for (let c = 1; c <= VAL_NOTE_COL; c++) {
      const cell = ws.getCell(b.row, c);
      cell.fill = solid(SECTION_FILL);
      cell.font = base({ bold: true });
    }
    ws.getCell(b.row, 1).value = b.title;
  }

  // Summary
  for (const k of VAL_SUMMARY_KEYS) {
    const r = lay.summaryRows[k];
    const def = V_CALC_BY_KEY[k];
    ws.getCell(r, 1).value = def.label;
    ws.getCell(r, 1).font = base({ bold: true });
    const v = result.values[k];
    const cell = ws.getCell(r, 2);
    cell.value = { formula: cellAddr(k), result: v === null ? '' : v } as ExcelJS.CellFormulaValue;
    cell.numFmt = CALC_EXCEL_FORMATS[def.fmt];
    cell.font = base({ bold: true });
    cell.alignment = { horizontal: 'right' };
  }

  // Inputs
  const inputStyle = (cell: ExcelJS.Cell) => {
    cell.font = base({ color: { argb: 'FF0000FF' } });
    cell.fill = solid(INPUT_FILL);
  };
  const codeCell = (r: number, key: string) => {
    const code = ws.getCell(r, VAL_CODE_COL);
    code.value = key;
    code.font = base({ color: { argb: 'FF898781' }, size: 9 });
  };
  for (const g of V_GROUPS) {
    for (const def of V_INPUTS.filter((x) => x.group === g)) {
      const r = lay.inputRows[def.key];
      ws.getCell(r, 1).value = def.label;
      ws.getCell(r, 1).font = base();
      const cell = ws.getCell(r, 2);
      const v = inputs[def.key];
      if (v !== null) cell.value = v;
      cell.numFmt = inputFormat(def);
      cell.alignment = { horizontal: 'right' };
      inputStyle(cell);
      cell.dataValidation = validationFor(def);
      codeCell(r, def.key);
      const note = ws.getCell(r, VAL_NOTE_COL);
      note.value = noteFor(def);
      note.font = base({ color: { argb: 'FF52514E' }, size: 9 });
      note.alignment = { wrapText: true, vertical: 'top' };
    }
    for (const t of TEXT_AFTER[g] ?? []) {
      const r = lay.textRows[t];
      ws.getCell(r, 1).value = V_TEXT_LABEL[t];
      ws.getCell(r, 1).font = base();
      const cell = ws.getCell(r, 2);
      cell.value = clean?.text[t] ?? '';
      cell.numFmt = '@'; // text, so Excel does not turn a typed date into a date serial
      cell.alignment = { horizontal: 'left' };
      inputStyle(cell);
      codeCell(r, t);
      if (t.endsWith('_asof')) {
        const note = ws.getCell(r, VAL_NOTE_COL);
        note.value = 'Type the date as text in the form YYYY-MM-DD. A market input with no source or no date, or one more than 14 days old, is flagged in the app.';
        note.font = base({ color: { argb: 'FF52514E' }, size: 9 });
      }
    }
  }

  // Year headers of the forecast block
  const yh = lay.yearsHeaderRow;
  ws.getCell(yh, 1).value = 'Forecast year';
  ws.getCell(yh, 1).font = base({ bold: true });
  for (let t = 0; t <= 5; t++) {
    const c = ws.getCell(yh, 2 + t);
    c.value = t === 0 ? 'Latest actual' : `Year ${t}`;
    c.font = base({ bold: true });
    c.alignment = { horizontal: 'right' };
  }

  // Calculations
  let n = 1;
  for (const c of V_CALCS) {
    const pos = lay.cells[c.key];
    const cell = ws.getCell(pos.row, pos.col);
    const v = result.values[c.key];
    cell.value = { formula: `IFERROR(${toExcel(c.expr, ctx)},"")`, result: v === null ? '' : v } as ExcelJS.CellFormulaValue;
    cell.numFmt = c.fmt === 'score' && c.grid?.block === 'df' ? '0.0000' : CALC_EXCEL_FORMATS[c.fmt];
    cell.font = base();
    cell.alignment = { horizontal: 'right' };
    if (c.fmt === 'passfail') {
      ws.addConditionalFormatting({
        ref: `B${pos.row}`,
        rules: [{ type: 'cellIs', operator: 'equal', priority: n++, formulae: ['0'], style: { font: { color: { argb: 'FFB42323' }, bold: true } } }],
      });
    }
  }
  // Row labels, codes and notes. A flat calc owns its row. A forecast series and a sensitivity grid label every row they span.
  const labelled = new Set<number>();
  for (const c of V_CALCS) {
    const pos = lay.cells[c.key];
    const isSens = !!c.grid && c.grid.block.startsWith('sens_');
    if (!labelled.has(pos.row)) {
      labelled.add(pos.row);
      const label = ws.getCell(pos.row, 1);
      label.value = !c.grid ? c.label : isSens ? `${c.grid.block === 'sens_eq' ? 'Equity value' : 'Equity value per share'} (discount rate row ${c.grid.r + 1})` : stripYear(c.label);
      label.font = base();
      codeCell(pos.row, c.grid ? c.grid.block : c.key);
    }
    if (noteOwner(c)) {
      const note = ws.getCell(pos.row, VAL_NOTE_COL);
      note.value = isSens ? `${c.desc} The discount rate for each row is in column G and the terminal growth for each column is in the header row above.` : `${c.desc} How: ${vFormulaText(c)}.`;
      note.font = base({ color: { argb: 'FF52514E' }, size: 9 });
      note.alignment = { wrapText: true, vertical: 'top' };
    }
  }
  // Sensitivity headers and the discount rate beside each row
  for (const block of ['sens_eq', 'sens_ps']) {
    const hr = lay.gridHeaders[block];
    ws.getCell(hr, 1).value = block === 'sens_eq' ? 'Equity value: terminal growth across, discount rate down' : 'Equity value per share: terminal growth across, discount rate down';
    ws.getCell(hr, 1).font = base({ bold: true });
    for (let j = 0; j < 5; j++) {
      const c = ws.getCell(hr, 2 + j);
      const v = result.values[`sg_${j}`];
      c.value = { formula: cellAddr(`sg_${j}`), result: v === null ? '' : v } as ExcelJS.CellFormulaValue;
      c.numFmt = '0.00%';
      c.font = base({ bold: true });
      c.alignment = { horizontal: 'right' };
    }
    const g = ws.getCell(hr, 7);
    g.value = 'Discount rate';
    g.font = base({ bold: true });
    g.alignment = { horizontal: 'right' };
    const first = lay.cells[`${block === 'sens_eq' ? 'se' : 'sp'}_0_0`].row;
    for (let i = 0; i < 5; i++) {
      const c = ws.getCell(first + i, 7);
      const v = result.values[`sw_${i}`];
      c.value = { formula: cellAddr(`sw_${i}`), result: v === null ? '' : v } as ExcelJS.CellFormulaValue;
      c.numFmt = '0.00%';
      c.font = base({ bold: true });
      c.alignment = { horizontal: 'right' };
    }
  }
  ws.addConditionalFormatting({
    ref: `B${lay.cells.ck_fail.row}`,
    rules: [{ type: 'cellIs', operator: 'greaterThan', priority: n++, formulae: ['0'], style: { font: { color: { argb: 'FFB42323' }, bold: true } } }],
  });
  void params;
}
