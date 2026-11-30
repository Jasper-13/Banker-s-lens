import type ExcelJS from 'exceljs';
import { INDICATORS, allEffective, type MacroState } from '../macro/indicators';
import { MC, SHEET_MACRO, macroLayout } from './macroLayout';
import { HEADER_ROW } from './layout';

const FONT = 'Calibri';
const NAVY = 'FF1F3A4D';
const SECTION_FILL = 'FFE6ECF0';
const INPUT_FILL = 'FFFFFDF2';
const base = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, ...extra });
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

const NUM_FMT = { pct2: '0.00%', num2: '#,##0.00' } as const;

/**
 * The Macro sheet. Column B is the value in use: the manual value if there is one, otherwise the live
 * value, otherwise blank. Credit and Scenarios read column B, so typing a new number in column E
 * updates the cost of funds link everywhere in the workbook.
 */
export function addMacroSheet(wb: ExcelJS.Workbook, macro: MacroState, today: string): void {
  const ws = wb.addWorksheet(SHEET_MACRO, { views: [{ state: 'frozen', xSplit: 1, ySplit: HEADER_ROW }] });
  const lay = macroLayout();
  const eff = Object.fromEntries(allEffective(macro, today).map((e) => [e.key, e]));

  const widths = [44, 16, 12, 16, 14, 12, 40, 14, 12, 56, 14];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.getCell('A1').value = 'Macro indicators';
  ws.getCell('A1').font = base({ bold: true, size: 14 });
  const notes = [
    'Column B is the value in use: the manual value (blue, column E) if you enter one, otherwise the live value, otherwise blank. Percentages are shown as percentages.',
    'Every value needs a source and an as-of date. Nothing here was typed from memory: an empty cell means no value has been entered or fetched yet.',
    'Live values were fetched by the app at export time (FRED and an exchange rate service). The CBN, NBS, DMO and FMDQ have no free data feed, so those are entered by hand. This sheet is edited in the app and is not read back on import.',
  ];
  notes.forEach((t, i) => {
    const c = ws.getCell(2 + i, 1);
    c.value = t;
    c.font = base({ italic: true, color: { argb: 'FF52514E' } });
  });

  const heads = ['Indicator', 'In use', 'Which', 'Unit', 'Manual value', 'Manual as of', 'Manual source', 'Live value', 'Live as of', 'Live source', 'Code'];
  heads.forEach((t, i) => {
    const c = ws.getCell(HEADER_ROW, i + 1);
    c.value = t;
    c.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
    c.fill = solid(NAVY);
    c.alignment = { horizontal: i === 1 || i === 4 || i === 7 ? 'right' : 'left', vertical: 'middle' };
  });

  for (const b of lay.bands) {
    for (let c = 1; c <= heads.length; c++) {
      const cell = ws.getCell(b.row, c);
      cell.fill = solid(SECTION_FILL);
      cell.font = base({ bold: true });
    }
    ws.getCell(b.row, 1).value = b.title;
  }

  for (const d of INDICATORS) {
    const r = lay.rows[d.key];
    const e = eff[d.key];
    const entry = macro[d.key];
    const fmt = NUM_FMT[d.fmt];

    ws.getCell(r, MC.label).value = d.label;
    ws.getCell(r, MC.label).font = base();
    ws.getCell(r, MC.label).note = { texts: [{ text: `Where to look: ${d.where}`, font: { name: FONT, size: 9 } }] };

    const E = `E${r}`;
    const H = `H${r}`;
    const use = ws.getCell(r, MC.use);
    use.value = { formula: `IF(ISNUMBER(${E}),${E},IF(ISNUMBER(${H}),${H},""))`, result: e.value === null ? '' : e.value } as ExcelJS.CellFormulaValue;
    use.numFmt = fmt;
    use.font = base({ bold: true });
    use.alignment = { horizontal: 'right' };

    const mode = ws.getCell(r, MC.mode);
    mode.value = { formula: `IF(ISNUMBER(${E}),"manual",IF(ISNUMBER(${H}),"live","none"))`, result: e.mode } as ExcelJS.CellFormulaValue;
    mode.font = base({ color: { argb: 'FF52514E' } });

    ws.getCell(r, MC.unit).value = d.unit;
    ws.getCell(r, MC.unit).font = base({ color: { argb: 'FF898781' }, size: 9 });

    const man = ws.getCell(r, MC.manVal);
    if (entry?.manual && typeof entry.manual.value === 'number') man.value = entry.manual.value;
    man.numFmt = fmt;
    man.alignment = { horizontal: 'right' };
    for (const col of [MC.manVal, MC.manAsOf, MC.manSrc]) {
      const c = ws.getCell(r, col);
      c.font = base({ color: { argb: 'FF0000FF' } });
      c.fill = solid(INPUT_FILL);
    }
    ws.getCell(r, MC.manAsOf).value = entry?.manual?.asOf ?? '';
    ws.getCell(r, MC.manSrc).value = entry?.manual?.source ?? '';

    const live = ws.getCell(r, MC.liveVal);
    if (entry?.live) live.value = entry.live.value;
    live.numFmt = fmt;
    live.alignment = { horizontal: 'right' };
    live.font = base({ color: { argb: 'FF0000FF' } });
    live.fill = solid(INPUT_FILL);
    ws.getCell(r, MC.liveAsOf).value = entry?.live?.asOf ?? '';
    ws.getCell(r, MC.liveSrc).value = entry?.live?.source ?? '';
    for (const col of [MC.liveAsOf, MC.liveSrc]) ws.getCell(r, col).font = base({ size: 9, color: { argb: 'FF52514E' } });

    ws.getCell(r, MC.code).value = d.key;
    ws.getCell(r, MC.code).font = base({ color: { argb: 'FF898781' }, size: 9 });
  }
}
