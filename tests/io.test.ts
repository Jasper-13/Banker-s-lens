import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { analyze, emptyCompany, FIELDS, METRICS } from '../src/engine';
import { sampleCompany, samplePeers } from '../src/engine/sample';
import { newInstrument } from '../src/fixedincome/instrument';
import { makeBackup, normalizeCompany, parseBackup, parseBackupFull } from '../src/io/backup';
import { CALCS } from '../src/credit/defs';
import { INPUT_DEFS, resolveInputs } from '../src/credit/inputs';
import { LEAVES } from '../src/credit/params';
import { runCredit } from '../src/credit/run';
import { CR_CODE_COL, CR_VALUE_COL, SHEET_CPARAMS, SHEET_CREDIT, creditLayout, paramsLayout } from '../src/io/creditLayout';
import { MC, SHEET_MACRO, macroLayout } from '../src/io/macroLayout';
import { SHEET_SCEN, SHEET_SCREDIT, scenarioCreditLayout, scenarioLayout } from '../src/io/scenarioLayout';
import { INDICATORS } from '../src/macro/indicators';
import { SHEET_VALUATION, VAL_CODE_COL, valuationLayout } from '../src/io/valuationLayout';
import { sanitizeValuation } from '../src/valuation/inputs';
import { runValuation } from '../src/valuation/run';
import { V_CALCS } from '../src/valuation/defs';
import { buildScreenerWorkbook } from '../src/io/screenerSheet';
import { screenerLayout, SCR_FIRST_COL, SHEET_SCREENER } from '../src/io/screenerLayout';
import { screenToCsv } from '../src/io/screenerCsv';
import { runScreen } from '../src/valuation/screen';
import { SCREEN_CALCS, SCREEN_LEAVES } from '../src/valuation/screenSet';
import { runScenarios } from '../src/scenario/run';
import { analysisToCsv, inputsToCsv } from '../src/io/csv';
import { buildWorkbook, workbookToBytes } from '../src/io/excelExport';
import { parseCompanyWorkbook } from '../src/io/excelImport';
import { analysisLayout, colLetter, FIRST_YEAR_COL, inputsLayout, SHEET_ANALYSIS, SHEET_FLAGS, SHEET_INPUTS } from '../src/io/layout';

const sample = sampleCompany();

describe('Excel export', () => {
  it('writes the ten sheets with live formulas on Analysis, Flags, Credit, Macro, the scenario sheets and Valuation', async () => {
    const wb = await buildWorkbook(sample);
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Inputs', 'Analysis', 'Flags', 'Credit', 'Credit parameters', 'Macro', 'Scenarios', 'Scenario credit', 'Valuation', 'Definitions']);

    const lay = analysisLayout();
    const ws = wb.getWorksheet(SHEET_ANALYSIS)!;
    const ebitCell = ws.getCell(lay.rows.ebit, FIRST_YEAR_COL + 3).value as ExcelJS.CellFormulaValue;
    expect(ebitCell.formula).toContain('Inputs!');
    expect(ebitCell.formula).toContain('IFERROR');

    // first-year growth cell is intentionally empty (no prior year)
    expect(ws.getCell(lay.rows.revenue_growth, FIRST_YEAR_COL).value).toBeNull();

    const fl = wb.getWorksheet(SHEET_FLAGS)!;
    const anyFormula = fl.getCell(9, 7).value as ExcelJS.CellFormulaValue;
    expect(anyFormula.formula).toContain('Analysis!');
  });

  it('carries cached results equal to the engine, so previewers show numbers', async () => {
    const wb = await buildWorkbook(sample);
    const a = analyze(sample);
    const lay = analysisLayout();
    const ws = wb.getWorksheet(SHEET_ANALYSIS)!;
    for (const def of METRICS) {
      sample.years.forEach((_, yi) => {
        const v = ws.getCell(lay.rows[def.key], FIRST_YEAR_COL + yi).value as ExcelJS.CellFormulaValue | null;
        if (v === null) return; // first-year growth cells
        const expected = a.metrics[def.key][yi];
        if (expected === null || expected === 0) {
          // ExcelJS cannot store cached results of 0 or blank; Excel recalculates on open
          expect(v.result === undefined || v.result === '' || v.result === 0, `${def.key} ${yi}`).toBe(true);
        } else {
          expect(v.result, `${def.key} ${yi}`).toBe(expected);
        }
      });
    }
  });

  it('survives a full write and re-read, and round-trips all inputs', async () => {
    const wb = await buildWorkbook(sample);
    const bytes = await workbookToBytes(wb);
    const back = await parseCompanyWorkbook(bytes);
    expect(back.name).toBe(sample.name);
    expect(back.currency).toBe('NGN');
    expect(back.years).toEqual(sample.years);
    for (const y of sample.years) {
      for (const f of FIELDS) {
        expect(back.data[String(y)][f.key], `${f.key} ${y}`).toBe(sample.data[String(y)][f.key]);
      }
    }
  });

  it('exports a blank template that imports as an empty company', async () => {
    const empty = emptyCompany('Template');
    const bytes = await workbookToBytes(await buildWorkbook(empty));
    const back = await parseCompanyWorkbook(bytes);
    expect(back.years).toEqual(empty.years);
    expect(Object.values(back.data).every((row) => Object.keys(row).length === 0)).toBe(true);
  });

  it('rejects a workbook with no Inputs sheet and non-consecutive years', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Other');
    await expect(parseCompanyWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer)).rejects.toThrow(/Inputs/);

    const good = await buildWorkbook(sample);
    good.getWorksheet(SHEET_INPUTS)!.getCell(8, FIRST_YEAR_COL + 1).value = 2030;
    await expect(parseCompanyWorkbook(await workbookToBytes(good))).rejects.toThrow(/consecutive/);
  });

  it('reports non-numeric input cells instead of importing garbage', async () => {
    const good = await buildWorkbook(sample);
    good.getWorksheet(SHEET_INPUTS)!.getCell(inputsLayout().rows.revenue, FIRST_YEAR_COL).value = 'abc';
    await expect(parseCompanyWorkbook(await workbookToBytes(good))).rejects.toThrow(/not numbers/);
  });

  it('writes every credit calculation as a live formula, with cached results equal to the engine', async () => {
    const wb = await buildWorkbook(sample);
    const ws = wb.getWorksheet(SHEET_CREDIT)!;
    const lay = creditLayout();
    const result = runCredit(sample, analyze(sample), {});
    for (const c of CALCS) {
      const cell = ws.getCell(lay.calcRows[c.key], CR_VALUE_COL).value as ExcelJS.CellFormulaValue;
      expect(cell.formula, c.key).toMatch(/^IFERROR\(/);
      const e = result.values[c.key];
      if (e === null || e === 0) {
        // ExcelJS cannot store cached results of 0 or blank; Excel recalculates on open
        expect(cell.result === undefined || cell.result === '' || cell.result === 0, c.key).toBe(true);
      } else {
        expect(cell.result, c.key).toBe(e);
      }
    }
    // inputs are plain values, parameters are plain values the formulas point at
    expect(ws.getCell(lay.inputRows.f_amount, CR_VALUE_COL).value).toBe(8000);
    expect(ws.getCell(lay.inputRows.f_amount, CR_CODE_COL).value).toBe('f_amount');
  });

  it('writes parameters with their basis and source, and marks edits', async () => {
    const wb = await buildWorkbook(sample, { pd_mult: 2 });
    const ws = wb.getWorksheet(SHEET_CPARAMS)!;
    const lay = paramsLayout();
    expect(ws.getCell(lay.scalarRows.pd_mult, 2).value).toBe(2);
    expect(String(ws.getCell(lay.scalarRows.cbn_sol, 8).value)).toBe('CBN rule');
    expect(String(ws.getCell(lay.scalarRows.cbn_sol, 10).value)).toContain('3.02(a)');
    expect(ws.getCell(lay.scalarRows.cbn_sol, 2).value).toBe(0.2);
    // every parameter the engine knows has a cell
    expect(Object.keys(lay.scalarRows).length + Object.values(lay.tables).reduce((n, t) => n + (t.lastRow - t.firstRow + 1), 0)).toBeGreaterThan(30);
    expect(LEAVES.length).toBeGreaterThan(100);
  });

  it('round-trips credit inputs and the analyst note through Excel', async () => {
    const c = { ...sample, credit: { v: { ...sample.credit!.v, dpd: 45, override: -2, o_grade: 4 }, reason: 'Sponsor letter received' } };
    const back = await parseCompanyWorkbook(await workbookToBytes(await buildWorkbook(c)));
    const want = resolveInputs(c.credit);
    const got = resolveInputs(back.credit);
    for (const d of INPUT_DEFS) expect(got[d.key], d.key).toBe(want[d.key]);
    expect(back.credit?.reason).toBe('Sponsor letter received');
    // unscored qualitative factors stay unscored
    const partial = { ...sample, credit: { v: { ...sample.credit!.v }, reason: '' } };
    delete partial.credit!.v.q4;
    const back2 = await parseCompanyWorkbook(await workbookToBytes(await buildWorkbook(partial)));
    expect(resolveInputs(back2.credit).q4).toBeNull();
  });

  it('keeps credit input codes and calculation keys apart, and rows unique', () => {
    const calcKeys = new Set(CALCS.map((c) => c.key));
    for (const d of INPUT_DEFS) expect(calcKeys.has(d.key), d.key).toBe(false);
    const lay = creditLayout();
    const rows = [...Object.values(lay.summaryRows), ...Object.values(lay.inputRows), lay.reasonRow, ...Object.values(lay.calcRows)];
    expect(new Set(rows).size).toBe(rows.length);
  });

  it('rejects a Credit sheet value that is not a number', async () => {
    const wb = await buildWorkbook(sample);
    wb.getWorksheet(SHEET_CREDIT)!.getCell(creditLayout().inputRows.f_amount, CR_VALUE_COL).value = 'lots';
    await expect(parseCompanyWorkbook(await workbookToBytes(wb))).rejects.toThrow(/Credit sheet/);
  });

  it('still imports a Phase 1 workbook that has no Credit sheet', async () => {
    const wb = await buildWorkbook(sample);
    wb.removeWorksheet(SHEET_CREDIT);
    wb.removeWorksheet(SHEET_CPARAMS);
    const back = await parseCompanyWorkbook(await workbookToBytes(wb));
    expect(back.credit).toBeUndefined();
    expect(back.data['2025'].revenue).toBe(98500);
  });

  it('writes the Macro sheet with a value in use, live formulas and no invented numbers', async () => {
    const empty = await buildWorkbook(sample);
    const wm = empty.getWorksheet(SHEET_MACRO)!;
    const lay = macroLayout();
    const use = wm.getCell(lay.rows.mpr, 2).value as ExcelJS.CellFormulaValue;
    expect(use.formula).toBe(`IF(ISNUMBER(E${lay.rows.mpr}),E${lay.rows.mpr},IF(ISNUMBER(H${lay.rows.mpr}),H${lay.rows.mpr},""))`);
    for (const d of INDICATORS) {
      expect(wm.getCell(lay.rows[d.key], MC.manVal).value, d.key).toBeNull();
      expect(wm.getCell(lay.rows[d.key], MC.liveVal).value, d.key).toBeNull();
    }
    const withData = await buildWorkbook(sample, {}, { mpr: { manual: { value: 0.27, asOf: '2026-10-01', source: 'CBN' } } });
    const wm2 = withData.getWorksheet(SHEET_MACRO)!;
    expect(wm2.getCell(lay.rows.mpr, MC.manVal).value).toBe(0.27);
    expect(wm2.getCell(lay.rows.mpr, MC.manSrc).value).toBe('CBN');
    expect((wm2.getCell(lay.rows.mpr, 2).value as ExcelJS.CellFormulaValue).result).toBe(0.27);
  });

  it('points the cost of funds on the Credit sheet at the Macro sheet', async () => {
    const wb = await buildWorkbook(sample);
    const wc = wb.getWorksheet('Credit')!;
    const f = (wc.getCell(creditLayout().calcRows.cof_ind, 2).value as ExcelJS.CellFormulaValue).formula;
    expect(f).toContain(`Macro!$B$${macroLayout().rows.mpr}`);
    expect(f).toContain(`Macro!$B$${macroLayout().rows.tbill_364}`);
  });

  it('writes the Scenarios and Scenario credit sheets with live formulas and the same cached results as the engine', async () => {
    const c = { ...sample, exposure: { v: { fx_cost: 0.4, fx_debt: 0.3 } } };
    const wb = await buildWorkbook(c);
    const ws = wb.getWorksheet(SHEET_SCEN)!;
    const wc = wb.getWorksheet(SHEET_SCREDIT)!;
    const sl = scenarioLayout();
    const scl = scenarioCreditLayout();
    const runs = runScenarios(c, analyze(c), {}, {});

    // shocks are links to the parameter sheet, not typed copies
    const shock = ws.getCell(sl.shockRows.fx, 4).value as ExcelJS.CellFormulaValue;
    expect(shock.formula).toContain("'Credit parameters'!");
    // stress and credit cells are formulas with cached results
    const cogs = ws.getCell(sl.stressRows.cogs_s, 4).value as ExcelJS.CellFormulaValue;
    expect(cogs.formula).toContain('Inputs!');
    expect(cogs.result).toBe(runs[1].values.cogs_s);
    const grade = wc.getCell(scl.calcRows.grade, 4).value as ExcelJS.CellFormulaValue;
    expect(grade.formula).toContain('IFERROR');
    expect(grade.result).toBe(runs[1].credit.values.grade);
    // the stressed credit run reads the scenario PD multiplier, not the shared parameter
    const pd = (wc.getCell(scl.calcRows.pd12, 4).value as ExcelJS.CellFormulaValue).formula;
    expect(pd).toContain(`Scenarios!D${sl.stressRows.pd_mult_s}`);
    // exposure inputs are blue values in column C, saved with the code x_<key>
    expect(ws.getCell(sl.exposureRows.fx_cost, 3).value).toBe(0.4);
    expect(ws.getCell(sl.exposureRows.fx_cost, 2).value).toBe('x_fx_cost');
  });

  it('round-trips the exposure inputs through Excel and still imports without the scenario sheets', async () => {
    const c = { ...sample, exposure: { v: { fx_cost: 0.4, fx_rev: 0.1, fx_debt: 0.3, float: 0.5 } } };
    const wb = await buildWorkbook(c);
    const back = await parseCompanyWorkbook(await workbookToBytes(wb));
    expect(back.exposure).toEqual({ v: { fx_cost: 0.4, fx_rev: 0.1, fx_debt: 0.3, float: 0.5 } });

    const none = await buildWorkbook(sample);
    expect((await parseCompanyWorkbook(await workbookToBytes(none))).exposure).toBeUndefined();

    const old = await buildWorkbook(c);
    old.removeWorksheet(SHEET_SCEN);
    old.removeWorksheet(SHEET_SCREDIT);
    expect((await parseCompanyWorkbook(await workbookToBytes(old))).exposure).toBeUndefined();
  });

  it('rejects a non-numeric exposure cell and clamps an out of range one', async () => {
    const wb = await buildWorkbook({ ...sample, exposure: { v: { fx_cost: 0.4 } } });
    const ws = wb.getWorksheet(SHEET_SCEN)!;
    ws.getCell(scenarioLayout().exposureRows.fx_cost, 3).value = 3;
    expect((await parseCompanyWorkbook(await workbookToBytes(wb))).exposure).toEqual({ v: { fx_cost: 1 } });
    ws.getCell(scenarioLayout().exposureRows.fx_cost, 3).value = 'lots';
    await expect(parseCompanyWorkbook(await workbookToBytes(wb))).rejects.toThrow(/Scenarios sheet/);
  });

  it('uses column letters correctly beyond Z', () => {
    expect(colLetter(1)).toBe('A');
    expect(colLetter(26)).toBe('Z');
    expect(colLetter(27)).toBe('AA');
    expect(colLetter(52)).toBe('AZ');
  });
});

describe('CSV and backup', () => {
  it('writes CSV with raw numbers and empty cells for n.m.', () => {
    const a = analyze(sample);
    const csv = analysisToCsv(sample, a);
    const line = csv.split('\r\n').find((l) => l.includes(',revenue_growth,'))!;
    expect(line.split(',')[3]).toBe(''); // first year empty
    expect(Number(line.split(',')[6])).toBeCloseTo(98500 / 84000 - 1, 10);
    expect(inputsToCsv(sample)).toContain('Revenue,revenue,48000,61500,84000,98500');
  });

  it('round-trips a backup and rejects junk', () => {
    const text = makeBackup([sample]);
    const back = parseBackup(text);
    expect(back).toHaveLength(1);
    expect(back[0].data['2025'].revenue).toBe(98500);
    expect(() => parseBackup('not json')).toThrow(/JSON/);
    expect(() => parseBackup('{"app":"other"}')).toThrow(/backup/);
  });

  it('writes a current version backup with credit inputs, edited parameters, macro data and exposures, and reads them back', () => {
    const macro = { mpr: { manual: { value: 0.27, asOf: '2026-10-01', source: 'CBN MPC communique' } } };
    const withExposure = { ...sample, exposure: { v: { fx_cost: 0.4, float: 0.5 } } };
    const text = makeBackup([withExposure], { pd_mult: 1.5, 'scn.1.down': 0.4 }, macro);
    expect(JSON.parse(text).version).toBe(5);
    const { companies, creditParams, macro: backMacro } = parseBackupFull(text);
    expect(companies[0].credit?.v.f_amount).toBe(8000);
    expect(companies[0].exposure).toEqual({ v: { fx_cost: 0.4, float: 0.5 } });
    expect(creditParams).toEqual({ pd_mult: 1.5, 'scn.1.down': 0.4 });
    expect(backMacro).toEqual(macro);
  });

  it('round-trips fixed income instruments and curves in a version 4 backup, and a version 3 backup has none', () => {
    const fi = {
      instruments: [{ ...newInstrument('fgn', '2026-11-11'), id: 'fi_a', maturity: '2034-05-15', coupon: 0.14, quote: 0.19, curveId: 'cv_a' }],
      curves: [{ id: 'cv_a', name: 'Test', asOf: '2026-11-10', source: 'Typed', points: [{ years: 1, yield: 0.15 }, { years: 5, yield: 0.17 }] }],
    };
    const text = makeBackup([sample], {}, {}, fi);
    expect(parseBackupFull(text).fixedIncome).toEqual(fi);
    expect(parseBackupFull(makeBackup([sample])).fixedIncome).toBeNull();
    const v3 = JSON.stringify({ app: 'bankerlens', version: 3, companies: [sample], macro: {} });
    expect(parseBackupFull(v3).fixedIncome).toBeNull();
    const junk = JSON.stringify({ app: 'bankerlens', version: 4, companies: [sample], fixedIncome: { instruments: [{ type: 'nonsense' }, 5], curves: 'x' } });
    expect(parseBackupFull(junk).fixedIncome).toEqual({ instruments: [], curves: [] });
  });

  it('still loads a version 2 backup from Phase 2: no macro, no exposures', () => {
    const v2 = JSON.stringify({ app: 'bankerlens', version: 2, exportedAt: '2026-11-09T00:00:00Z', companies: [sample], creditParams: { pd_mult: 1.5 } });
    const { companies, creditParams, macro } = parseBackupFull(v2);
    expect(companies[0].exposure).toBeUndefined();
    expect(creditParams).toEqual({ pd_mult: 1.5 });
    expect(macro).toBeNull();
  });

  it('cleans macro data and exposures in a backup', () => {
    const text = JSON.stringify({
      app: 'bankerlens',
      version: 3,
      companies: [{ ...sample, exposure: { v: { fx_cost: 7, nonsense: 1 } } }],
      macro: { mpr: { manual: { value: 0.25, asOf: 'bad', source: 'x' } }, bogus: { manual: { value: 1, asOf: '2026-01-01', source: 'x' } } },
    });
    const { companies, macro } = parseBackupFull(text);
    expect(companies[0].exposure).toEqual({ v: { fx_cost: 1 } });
    expect(macro).toEqual({ mpr: { manual: { value: 0.25, asOf: '', source: 'x' } } });
  });

  it('still loads a version 1 backup from Phase 1', () => {
    const { credit: _credit, ...phase1 } = sample;
    void _credit;
    const v1 = JSON.stringify({ app: 'bankerlens', version: 1, exportedAt: '2026-11-08T00:00:00Z', companies: [phase1] });
    const { companies, creditParams, macro } = parseBackupFull(v1);
    expect(companies).toHaveLength(1);
    expect(companies[0].credit).toBeUndefined();
    expect(creditParams).toBeNull();
    expect(macro).toBeNull();
    expect(parseBackup(v1)[0].data['2025'].revenue).toBe(98500);
  });

  it('cleans credit data and parameters in a backup', () => {
    const c = normalizeCompany({ ...sample, credit: { v: { f_tenor: 99, junk: 1 }, reason: 7 } });
    expect(c.credit?.v).toEqual({ f_tenor: 10 });
    expect(c.credit?.reason).toBe('');
    const text = JSON.stringify({ app: 'bankerlens', version: 2, companies: [sample], creditParams: { pd_mult: 3, nonsense: 1, w_quant: 0.7 } });
    expect(parseBackupFull(text).creditParams).toEqual({ pd_mult: 3 });
  });

  it('normalises corrupt records safely', () => {
    const c = normalizeCompany({ name: 5, years: [2024, 2023], data: { '2024': { revenue: 10, bogus: 3, cogs: 'x' } } });
    expect(c.years).toEqual([2023, 2024]);
    expect(c.data['2024']).toEqual({ revenue: 10 });
    expect(c.name).toBe('Untitled company');
    expect(() => normalizeCompany({ years: [2020, 2022] })).toThrow(/consecutive/);
    expect(() => normalizeCompany(null)).toThrow();
  });
});

describe('Phase 5 Excel and backup', () => {
  it('writes every valuation figure as a live formula with the engine result cached', async () => {
    const wb = await buildWorkbook(sample);
    const ws = wb.getWorksheet(SHEET_VALUATION)!;
    const lay = valuationLayout();
    const result = runValuation(sample, analyze(sample));
    for (const c of V_CALCS) {
      const pos = lay.cells[c.key];
      const cell = ws.getCell(pos.row, pos.col).value as ExcelJS.CellFormulaValue;
      expect(cell.formula, c.key).toContain('IFERROR');
      const e = result.values[c.key];
      // ExcelJS cannot store a cached 0 or an empty result, which is why the workbook is set to recalculate fully on open
      if (e === 0 || e === null) expect([e === 0 ? 0 : '', undefined], c.key).toContain(cell.result);
      else expect(cell.result, c.key).toBe(e);
    }
    // a blank input is guarded so it stays n.m. instead of counting as 0
    const rev1 = ws.getCell(lay.cells.rev_1.row, lay.cells.rev_1.col).value as ExcelJS.CellFormulaValue;
    expect(rev1.formula).toContain(`IF(ISNUMBER($B$${lay.inputRows.g1}),$B$${lay.inputRows.g1},"")`);
    // a later figure refers to earlier calc cells, not to the inputs again
    const ev = ws.getCell(lay.cells.ev.row, lay.cells.ev.col).value as ExcelJS.CellFormulaValue;
    expect(ev.formula).toContain(`$B$${lay.cells.sum_pv.row}`);
  });

  it('writes the input cells blank where nothing was entered, and keeps codes unique', async () => {
    const wb = await buildWorkbook({ ...sample, valuation: undefined });
    const ws = wb.getWorksheet(SHEET_VALUATION)!;
    const lay = valuationLayout();
    expect(ws.getCell(lay.inputRows.price, 2).value).toBeNull();
    const codes: string[] = [];
    for (const k of Object.keys(lay.inputRows)) codes.push(String(ws.getCell(lay.inputRows[k], VAL_CODE_COL).value));
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('round-trips the valuation inputs, their sources and dates through Excel', async () => {
    const back = await parseCompanyWorkbook(await workbookToBytes(await buildWorkbook(sample)));
    expect(back.valuation).toEqual(sanitizeValuation(sample.valuation));
    const peer = samplePeers()[1];
    const backPeer = await parseCompanyWorkbook(await workbookToBytes(await buildWorkbook(peer)));
    expect(backPeer.valuation).toEqual(sanitizeValuation(peer.valuation));
  });

  it('imports a workbook with no valuation sheet or no valuation entries as before', async () => {
    const none = await buildWorkbook({ ...sample, valuation: undefined });
    expect((await parseCompanyWorkbook(await workbookToBytes(none))).valuation).toBeUndefined();
    const old = await buildWorkbook(sample);
    old.removeWorksheet(SHEET_VALUATION);
    const back = await parseCompanyWorkbook(await workbookToBytes(old));
    expect(back.valuation).toBeUndefined();
    expect(back.data['2025'].revenue).toBe(98500);
  });

  it('rejects a non-numeric valuation cell, clamps a number out of range and keeps a typed date as text', async () => {
    const wb = await buildWorkbook({ ...sample, valuation: { v: { price: 14 }, text: { px_source: 'NGX', px_asof: '2026-11-12' } } });
    const ws = wb.getWorksheet(SHEET_VALUATION)!;
    const lay = valuationLayout();
    ws.getCell(lay.inputRows.beta, 2).value = 12;
    ws.getCell(lay.inputRows.gv1, 2).value = 3.6;
    ws.getCell(lay.textRows.px_asof, 2).value = new Date(Date.UTC(2026, 10, 13));
    const back = await parseCompanyWorkbook(await workbookToBytes(wb));
    expect(back.valuation!.v).toEqual({ price: 14, beta: 5, gv1: 4 });
    expect(back.valuation!.text).toEqual({ px_source: 'NGX', px_asof: '2026-11-13' });
    ws.getCell(lay.inputRows.price, 2).value = 'lots';
    await expect(parseCompanyWorkbook(await workbookToBytes(wb))).rejects.toThrow(/Valuation sheet/);
  });

  it('shows a note on the sheet when a market input has no source or date', async () => {
    const wb = await buildWorkbook({ ...sample, valuation: { v: { price: 14 }, text: {} } });
    const ws = wb.getWorksheet(SHEET_VALUATION)!;
    expect(String(ws.getCell('A5').value)).toContain('share price');
  });

  it('puts the valuation and screen parameters on the Credit parameters sheet', async () => {
    const wb = await buildWorkbook(sample);
    const ws = wb.getWorksheet(SHEET_CPARAMS)!;
    const lay = paramsLayout();
    expect(ws.getCell(lay.scalarRows.gate_icr, 1).value).toContain('interest cover');
    expect(lay.tables.gem.lastRow - lay.tables.gem.firstRow + 1).toBe(12);
  });

  it('carries a company valuation inputs in a backup, drops junk, and still loads a version 4 backup', () => {
    const text = makeBackup([sample]);
    const back = parseBackupFull(text).companies[0];
    expect(back.valuation).toEqual(sanitizeValuation(sample.valuation));
    const junk = JSON.stringify({ app: 'bankerlens', version: 5, companies: [{ ...sample, valuation: { v: { price: -3, bogus: 1, beta: 'x' }, text: { rf_asof: 'soon' } } }], macro: {} });
    expect(parseBackupFull(junk).companies[0].valuation).toEqual({ v: { price: 0 }, text: {} });
    const v4 = JSON.stringify({ app: 'bankerlens', version: 4, companies: [{ ...sample, valuation: undefined }], macro: {} });
    const old = parseBackupFull(v4).companies[0];
    expect(old.valuation).toBeUndefined();
    expect(old.data['2025'].revenue).toBe(98500);
    expect(normalizeCompany({ ...sample, valuation: 7 }).valuation).toBeUndefined();
  });
});

describe('Screener workbook and CSV', () => {
  const companies = [sample, ...samplePeers(), { ...emptyCompany('Zzz empty'), id: 'e' }];

  it('has one column per company in ranking order, with the screen calculation as live formulas', () => {
    const { wb, rows } = buildScreenerWorkbook(companies);
    expect(wb.worksheets.map((w) => w.name)).toEqual([SHEET_SCREENER, 'Credit parameters']);
    expect(rows.map((r) => r.status)).toEqual(['ranked', 'gated', 'gated', 'not_ranked']);
    const ws = wb.getWorksheet(SHEET_SCREENER)!;
    const lay = screenerLayout();
    rows.forEach((r, i) => {
      const col = SCR_FIRST_COL + i;
      expect(ws.getCell(8, col).value).toBe(r.name);
      for (const c of SCREEN_CALCS) {
        const cell = ws.getCell(lay.calcRows[c.key], col).value as ExcelJS.CellFormulaValue;
        expect(cell.formula, c.key).toContain('IFERROR');
        const e = r.result.values[c.key];
        if (e === 0 || e === null) expect([e === 0 ? 0 : '', undefined], c.key).toContain(cell.result);
        else expect(cell.result, c.key).toBe(e);
      }
      const rankResult = (ws.getCell(lay.rank, col).value as ExcelJS.CellFormulaValue).result;
      if (r.rank === null) expect(['', undefined]).toContain(rankResult);
      else expect(rankResult).toBe(r.rank);
      expect((ws.getCell(lay.status, col).value as ExcelJS.CellFormulaValue).result).toBe(r.status === 'ranked' ? 'Ranked' : r.status === 'gated' ? 'Fails a gate' : 'Not ranked');
    });
    // the figures each score starts from are values (blue inputs), not formulas
    for (const name of SCREEN_LEAVES) {
      const v = ws.getCell(lay.leafRows[name], SCR_FIRST_COL).value;
      expect(typeof v === 'object' && v !== null && 'formula' in v, name).toBe(false);
    }
  });

  it('uses the edited parameters in the formulas and in the cached results', () => {
    const edited = { gate_hard: 0 };
    const { rows } = buildScreenerWorkbook(companies, edited);
    expect(rows.map((r) => r.status)).toEqual(['ranked', 'ranked', 'ranked', 'not_ranked']);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, null]);
    expect(rows.map((r) => r.name)).toEqual(runScreen(companies, edited).map((r) => r.name));
  });

  it('survives an empty list of companies', () => {
    const { wb, rows } = buildScreenerWorkbook([]);
    expect(rows).toHaveLength(0);
    expect(wb.getWorksheet(SHEET_SCREENER)).toBeDefined();
  });

  it('writes the CSV with a header, raw numbers, n.m. as empty cells, and quoting', () => {
    const rows = runScreen(companies);
    const text = screenToCsv(rows);
    expect(text.startsWith('\uFEFF')).toBe(true);
    const lines = text.trim().split('\r\n');
    expect(lines).toHaveLength(rows.length + 1);
    expect(lines[0]).toContain('Rank,Company,Status,Screen score (0 to 100)');
    expect(lines[1].startsWith('1,Northern Cement Plc (fictional peer),Ranked,')).toBe(true);
    // the company with no data has no score and no rank
    expect(lines[4]).toMatch(/^,Zzz empty,Not ranked,,/);
    expect(screenToCsv([{ ...rows[0], name: 'A, "B" Ltd' }])).toContain('"A, ""B"" Ltd"');
  });
});
