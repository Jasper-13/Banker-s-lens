import ExcelJS from 'exceljs';
import { accrual } from '../fixedincome/bond';
import { interpolate, usablePoints, type Curve } from '../fixedincome/curve';
import { toSerial } from '../fixedincome/dates';
import { DAY_COUNTS, excelBasis } from '../fixedincome/daycount';
import { quoteKinds, runInstrument, TYPE_LABEL, YEAR_DAYS, type BillRun, type BondRun, type Instrument } from '../fixedincome/instrument';
import { BR, CF_FIRST, CURVE_FIRST, LR, SHEET_CURVE, SHEET_FLOWS, SHEET_INSTRUMENT } from './fixedIncomeLayout';

const FONT = 'Calibri';
const NAVY = 'FF1F3A4D';
const SECTION_FILL = 'FFE6ECF0';
const INPUT_FILL = 'FFFFFDF2';
const base = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, ...extra });
const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

const F = { date: 'yyyy-mm-dd', pct: '0.0000%', price: '#,##0.0000', num: '#,##0.0000', int: '0', money: '#,##0.00', bp: '#,##0.00' };

/** One value the parity script compares after LibreOffice recalculates the workbook. */
export interface FiCheck {
  sheet: string;
  cell: string;
  kind: 'num' | 'date' | 'blank';
  value: number | string | null;
  /** Relative tolerance. */
  tol: number;
}

export interface FiWorkbook {
  wb: ExcelJS.Workbook;
  checks: FiCheck[];
}

const excelSerial = (iso: string): number => toSerial(iso) + 25569;
const q = (s: string): string => `'${s}'`;

function validCurve(curve: Curve | undefined): { xs: number[]; ys: number[] } | null {
  if (!curve) return null;
  const pts = usablePoints(curve);
  if (pts.length < 2) return null;
  for (let i = 1; i < pts.length; i++) if (pts[i].years === pts[i - 1].years) return null;
  return { xs: pts.map((p) => p.years), ys: pts.map((p) => p.yield) };
}

/** Builds the workbook for one instrument. Dates, rates and the quote are blue inputs, everything else a formula. */
export function buildFixedIncomeWorkbook(inst: Instrument, curves: Curve[] = [], today = ''): FiWorkbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'BankerLens';
  wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };
  const checks: FiCheck[] = [];
  const ws = wb.addWorksheet(SHEET_INSTRUMENT);
  ws.getColumn(1).width = 40;
  ws.getColumn(2).width = 20;
  ws.getColumn(3).width = 16;
  ws.getColumn(4).width = 16;
  ws.getColumn(5).width = 18;
  ws.getColumn(6).width = 20;

  const result = runInstrument(inst, curves);
  const bill = inst.type === 'tbill';
  const curve = curves.find((c) => c.id === inst.curveId);
  const cv = validCurve(curve);

  /* ------------------------------ helpers ------------------------------ */
  const label = (r: number, text: string) => {
    ws.getCell(r, 1).value = text;
    ws.getCell(r, 1).font = base();
  };
  const note = (r: number, text: string) => {
    ws.getCell(r, 3).value = text;
    ws.getCell(r, 3).font = base({ size: 9, color: { argb: 'FF52514E' } });
  };
  const section = (r: number, text: string) => {
    for (let c = 1; c <= 6; c++) {
      ws.getCell(r, c).fill = solid(SECTION_FILL);
      ws.getCell(r, c).font = base({ bold: true });
    }
    ws.getCell(r, 1).value = text;
  };
  const input = (r: number, v: ExcelJS.CellValue, fmt?: string) => {
    const c = ws.getCell(r, 2);
    c.value = v;
    c.font = base({ color: { argb: 'FF0000FF' } });
    c.fill = solid(INPUT_FILL);
    c.alignment = { horizontal: 'right' };
    if (fmt) c.numFmt = fmt;
  };
  const calc = (r: number, formula: string, fmt: string, res: number | string | null | undefined, chk?: { kind: FiCheck['kind']; value: number | string | null; tol?: number }) => {
    const c = ws.getCell(r, 2);
    const cached: ExcelJS.CellFormulaValue = { formula, result: (res === null || res === undefined ? '' : res) as ExcelJS.CellFormulaValue['result'] };
    c.value = cached;
    c.numFmt = fmt;
    c.font = base();
    c.alignment = { horizontal: 'right' };
    if (chk) checks.push({ sheet: SHEET_INSTRUMENT, cell: `B${r}`, kind: chk.kind, value: chk.value, tol: chk.tol ?? 1e-9 });
  };

  ws.getCell('A1').value = bill ? 'Treasury bill' : 'Bond';
  ws.getCell('A1').font = base({ bold: true, size: 14 });
  [
    'Blue cells are inputs. Everything else is a formula, so changing a rate, a price or a date recalculates the sheet. Day counts follow the Excel coupon functions.',
    bill
      ? 'Bill rates use the year basis in the inputs. Discount rate is simple interest on the face value, true yield is simple interest on the price paid.'
      : 'Bond yields are nominal annual rates compounded at the coupon frequency. With one coupon left the price uses simple interest, as Excel PRICE does. If you change the dates, re-export from the app so the cash flow rows match the coupons left.',
    'Illustrative decision support. Conventions are analyst assumptions to confirm against the term sheet.',
  ].forEach((t, i) => {
    ws.getCell(2 + i, 1).value = t;
    ws.getCell(2 + i, 1).font = base({ italic: true, color: { argb: 'FF52514E' } });
  });
  const head = ws.getCell('A5');
  head.value = 'Inputs';
  for (let c = 1; c <= 6; c++) {
    ws.getCell(5, c).fill = solid(NAVY);
    ws.getCell(5, c).font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
  }

  const quoteLabel = quoteKinds(inst.type).find((k) => k.id === inst.quoteKind)?.label ?? '';
  const run = result.ok ? result.run : null;

  /* ------------------------ the benchmark curve ------------------------ */
  let curveSheet: ExcelJS.Worksheet | null = null;
  if (cv && curve) {
    curveSheet = wb.addWorksheet(SHEET_CURVE);
    curveSheet.getColumn(1).width = 18;
    curveSheet.getColumn(2).width = 14;
    curveSheet.getCell('A1').value = 'Benchmark curve';
    curveSheet.getCell('A1').font = base({ bold: true, size: 14 });
    const meta: [string, string][] = [['Name', curve.name], ['As of', curve.asOf], ['Source', curve.source]];
    meta.forEach(([k, v], i) => {
      curveSheet!.getCell(3 + i, 1).value = k;
      curveSheet!.getCell(3 + i, 1).font = base({ bold: true });
      curveSheet!.getCell(3 + i, 2).value = v;
      curveSheet!.getCell(3 + i, 2).font = base({ color: { argb: 'FF0000FF' } });
    });
    ['Years to maturity', 'Yield'].forEach((t, i) => {
      const c = curveSheet!.getCell(CURVE_FIRST - 1, 1 + i);
      c.value = t;
      c.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
      c.fill = solid(NAVY);
    });
    cv.xs.forEach((x, i) => {
      const a = curveSheet!.getCell(CURVE_FIRST + i, 1);
      const b = curveSheet!.getCell(CURVE_FIRST + i, 2);
      a.value = x;
      b.value = cv.ys[i];
      b.numFmt = F.pct;
      for (const c of [a, b]) {
        c.font = base({ color: { argb: 'FF0000FF' } });
        c.fill = solid(INPUT_FILL);
      }
    });
    curveSheet.getCell(CURVE_FIRST + cv.xs.length + 1, 1).value = 'Keep the points sorted by years, smallest first. The spread is the instrument yield less the curve yield at its remaining life, read by straight line interpolation.';
    curveSheet.getCell(CURVE_FIRST + cv.xs.length + 1, 1).font = base({ italic: true, size: 9, color: { argb: 'FF52514E' } });
  }
  const xr = cv ? `${SHEET_CURVE}!$A$${CURVE_FIRST}:$A$${CURVE_FIRST + cv.xs.length - 1}` : '';
  const yr = cv ? `${SHEET_CURVE}!$B$${CURVE_FIRST}:$B$${CURVE_FIRST + cv.xs.length - 1}` : '';
  const k = cv ? cv.xs.length : 0;

  /** Spread block shared by bonds and bills. Rows: curve name, benchmark, segment helper, spread. */
  const spreadBlock = (rows: { section: number; curveName: number; bench: number; segment: number; spread: number; years: number; yld: number }, r: BondRun | BillRun | null) => {
    section(rows.section, 'Spread to the benchmark curve');
    label(rows.curveName, 'Curve');
    if (!cv || !curve) {
      ws.getCell(rows.curveName, 2).value = inst.curveId ? 'The chosen curve cannot be used (needs two points with different maturities)' : 'None chosen';
      ws.getCell(rows.curveName, 2).font = base({ color: { argb: 'FF52514E' } });
      return;
    }
    ws.getCell(rows.curveName, 2).value = { formula: `${SHEET_CURVE}!$B$3`, result: curve.name } as ExcelJS.CellFormulaValue;
    ws.getCell(rows.curveName, 2).font = base();
    ws.getCell(rows.curveName, 2).alignment = { horizontal: 'right' };
    const x = `$B$${rows.years}`;
    label(rows.segment, 'Curve segment (helper)');
    const seg = r && r.spread && r.spread.benchmark !== null ? xsSegment(cv.xs, r.years) : null;
    calc(rows.segment, `IF(OR(${x}<MIN(${xr}),${x}>MAX(${xr})),"",MATCH(${x},${xr},1))`, F.int, seg, { kind: seg === null ? 'blank' : 'num', value: seg });
    label(rows.bench, 'Curve yield at the remaining life');
    const m = `$B$${rows.segment}`;
    const bench = r?.spread?.benchmark ?? null;
    calc(
      rows.bench,
      `IF(${m}="","",IF(${m}>=${k},INDEX(${yr},${k}),INDEX(${yr},${m})+(INDEX(${yr},${m}+1)-INDEX(${yr},${m}))*(${x}-INDEX(${xr},${m}))/(INDEX(${xr},${m}+1)-INDEX(${xr},${m}))))`,
      F.pct,
      bench,
      { kind: bench === null ? 'blank' : 'num', value: bench },
    );
    label(rows.spread, 'Spread to the curve, basis points');
    const bps = r?.spread?.bps ?? null;
    calc(rows.spread, `IF(ISNUMBER($B$${rows.bench}),($B$${rows.yld}-$B$${rows.bench})*10000,"")`, F.bp, bps, { kind: bps === null ? 'blank' : 'num', value: bps });
    ws.getCell(rows.spread, 2).font = base({ bold: true });
    // Independent check that the interpolation helper agrees with the engine.
    if (r && bench !== null && interpolate(curve, r.years) !== bench) throw new Error('Spread mismatch while writing the workbook.');
  };

  /* ================================ T-BILL ================================ */
  if (bill) {
    const L = LR;
    const b = run && run.kind === 'bill' ? run : null;
    label(L.name, 'Name');
    input(L.name, inst.name);
    label(L.type, 'Type');
    input(L.type, TYPE_LABEL[inst.type]);
    label(L.currency, 'Currency');
    input(L.currency, inst.currency);
    label(L.settle, 'Settlement date');
    input(L.settle, inst.settlement ? excelSerial(inst.settlement) : null, F.date);
    label(L.maturity, 'Maturity date');
    input(L.maturity, inst.maturity ? excelSerial(inst.maturity) : null, F.date);
    label(L.basis, 'Days in the year for bill rates');
    input(L.basis, inst.yearBasis, F.int);
    label(L.nominal, 'Face amount held');
    input(L.nominal, inst.nominal, F.money);
    label(L.quoteKind, 'Quote given in the app');
    input(L.quoteKind, quoteLabel);
    note(L.quoteKind, 'Text only. The formulas below use the quote in the way this label says.');
    label(L.quote, 'Quote');
    input(L.quote, inst.quote, inst.quoteKind === 'price' ? F.price : F.pct);

    const S = `$B$${L.settle}`;
    const M = `$B$${L.maturity}`;
    const B = `$B$${L.basis}`;
    const D = `$B$${L.days}`;
    const P = `$B$${L.price}`;
    const Y = `$B$${L.yield}`;
    const Q = `$B$${L.quote}`;
    section(L.sectionPrice, 'Price and yield');
    label(L.days, 'Days to maturity');
    calc(L.days, `${M}-${S}`, F.int, b?.days, b ? { kind: 'num', value: b.days } : undefined);
    label(L.price, 'Price per 100');
    const priceFormula = inst.quoteKind === 'discount' ? `100*(1-${Q}*${D}/${B})` : inst.quoteKind === 'price' ? `${Q}` : `100/(1+${Q}*${D}/${B})`;
    calc(L.price, priceFormula, F.price, b?.price, b ? { kind: 'num', value: b.price } : undefined);
    label(L.discount, 'Discount rate');
    calc(L.discount, `(100-${P})/100*${B}/${D}`, F.pct, b?.discount, b ? { kind: 'num', value: b.discount } : undefined);
    label(L.yield, 'True yield, simple interest on the price paid');
    calc(L.yield, `(100/${P}-1)*${B}/${D}`, F.pct, b?.yield, b ? { kind: 'num', value: b.yield } : undefined);
    label(L.effYield, 'Effective annual yield (365 day compounding)');
    calc(L.effYield, `(100/${P})^(365/${D})-1`, F.pct, b?.effectiveYield, b ? { kind: 'num', value: b.effectiveYield } : undefined);
    label(L.years, 'Years to maturity (days / 365)');
    calc(L.years, `${D}/${YEAR_DAYS}`, F.num, b?.years, b ? { kind: 'num', value: b.years } : undefined);

    section(L.sectionRisk, 'Risk');
    const s = `${D}/${B}`;
    label(L.mac, 'Macaulay duration, years');
    calc(L.mac, `${s}`, F.num, b?.risk.macaulay, b ? { kind: 'num', value: b.risk.macaulay } : undefined);
    label(L.mod, 'Modified duration');
    calc(L.mod, `(${s})/(1+${Y}*${s})`, F.num, b?.risk.modified, b ? { kind: 'num', value: b.risk.modified } : undefined);
    label(L.conv, 'Convexity');
    calc(L.conv, `2*(${s})^2/(1+${Y}*${s})^2`, F.num, b?.risk.convexity, b ? { kind: 'num', value: b.risk.convexity } : undefined);
    label(L.dv01, 'DV01, price change per 100 for +1 basis point');
    calc(L.dv01, `$B$${L.mod}*${P}/10000`, '0.000000', b?.risk.dv01, b ? { kind: 'num', value: b.risk.dv01 } : undefined);

    section(L.sectionPosition, 'Position');
    const N = `$B$${L.nominal}`;
    const has = `AND(ISNUMBER(${N}),${N}>0)`;
    label(L.cost, 'Cost of the position');
    calc(L.cost, `IF(${has},${P}/100*${N},"")`, F.money, b?.position?.cost, { kind: b?.position ? 'num' : 'blank', value: b?.position?.cost ?? null });
    label(L.interest, 'Interest earned if held to maturity');
    calc(L.interest, `IF(${has},(100-${P})/100*${N},"")`, F.money, b?.position?.interest, { kind: b?.position ? 'num' : 'blank', value: b?.position?.interest ?? null });
    label(L.dv01Amount, 'DV01 of the position');
    calc(L.dv01Amount, `IF(${has},$B$${L.dv01}/100*${N},"")`, F.money, b?.position?.dv01, { kind: b?.position ? 'num' : 'blank', value: b?.position?.dv01 ?? null });

    spreadBlock({ section: L.sectionSpread, curveName: L.curveName, bench: L.bench, segment: L.segment, spread: L.spread, years: L.years, yld: L.yield }, b);
    return { wb, checks };
  }

  /* ================================= BOND ================================= */
  const R = BR;
  const bd = run && run.kind === 'bond' ? run : null;
  const acc = bd ? bd.acc : null;
  label(R.name, 'Name');
  input(R.name, inst.name);
  label(R.type, 'Type');
  input(R.type, TYPE_LABEL[inst.type]);
  label(R.currency, 'Currency');
  input(R.currency, inst.currency);
  label(R.settle, 'Settlement date');
  input(R.settle, inst.settlement ? excelSerial(inst.settlement) : null, F.date);
  label(R.maturity, 'Maturity date');
  input(R.maturity, inst.maturity ? excelSerial(inst.maturity) : null, F.date);
  label(R.coupon, 'Coupon rate');
  input(R.coupon, inst.coupon ?? 0, F.pct);
  label(R.freq, 'Coupons per year');
  input(R.freq, inst.frequency, F.int);
  label(R.basis, 'Day count basis (Excel code)');
  input(R.basis, excelBasis(inst.dayCount), F.int);
  note(R.basis, `${inst.dayCount}. Codes: ${DAY_COUNTS.map((d) => `${d.excelBasis} ${d.id}`).join(', ')}`);
  label(R.nominal, 'Face amount held');
  input(R.nominal, inst.nominal, F.money);
  label(R.quoteKind, 'Quote given in the app');
  input(R.quoteKind, quoteLabel);
  label(R.quote, 'Quote');
  input(R.quote, inst.quote, inst.quoteKind === 'yield' ? F.pct : F.price);

  const S = `$B$${R.settle}`;
  const M = `$B$${R.maturity}`;
  const CPN = `$B$${R.coupon}`;
  const FQ = `$B$${R.freq}`;
  const BS = `$B$${R.basis}`;
  const cp = `${S},${M},${FQ},${BS}`;
  const cell = (r: number) => `$B$${r}`;
  section(R.sectionAccrual, 'Dates and accrued interest');
  label(R.pcd, 'Previous coupon date');
  calc(R.pcd, `COUPPCD(${cp})`, F.date, acc ? excelSerial(acc.pcd) : null, acc ? { kind: 'date', value: acc.pcd } : undefined);
  label(R.ncd, 'Next coupon date');
  calc(R.ncd, `COUPNCD(${cp})`, F.date, acc ? excelSerial(acc.ncd) : null, acc ? { kind: 'date', value: acc.ncd } : undefined);
  label(R.n, 'Coupons left to pay');
  calc(R.n, `COUPNUM(${cp})`, F.int, acc?.n, acc ? { kind: 'num', value: acc.n } : undefined);
  label(R.A, 'Days from previous coupon to settlement');
  calc(R.A, `COUPDAYBS(${cp})`, F.num, acc?.A, acc ? { kind: 'num', value: acc.A } : undefined);
  label(R.E, 'Days in the coupon period');
  calc(R.E, `COUPDAYS(${cp})`, F.num, acc?.E, acc ? { kind: 'num', value: acc.E } : undefined);
  label(R.DSC, 'Days from settlement to next coupon');
  calc(R.DSC, `COUPDAYSNC(${cp})`, F.num, acc?.DSC, acc ? { kind: 'num', value: acc.DSC } : undefined);
  label(R.tau, 'Share of the period still to run');
  calc(R.tau, `${cell(R.DSC)}/${cell(R.E)}`, F.num, acc?.tau, acc ? { kind: 'num', value: acc.tau } : undefined);
  label(R.c, 'Coupon per period, per 100');
  calc(R.c, `100*${CPN}/${FQ}`, F.num, acc?.c, acc ? { kind: 'num', value: acc.c } : undefined);
  label(R.accrued, 'Accrued interest per 100');
  calc(R.accrued, `${cell(R.c)}*${cell(R.A)}/${cell(R.E)}`, F.price, acc?.accrued, acc ? { kind: 'num', value: acc.accrued } : undefined);

  const nFlows = acc ? acc.n : 0;
  const last = CF_FIRST + nFlows - 1;
  const flows = nFlows > 0 ? wb.addWorksheet(SHEET_FLOWS) : null;
  const I = (r: number) => `${SHEET_INSTRUMENT}!$B$${r}`;
  const rng = (col: string) => `${q(SHEET_FLOWS)}!$${col}$${CF_FIRST}:$${col}$${last}`;

  section(R.sectionYield, 'Yield and price');
  label(R.yield, 'Yield used');
  if (inst.quoteKind === 'yield') {
    calc(R.yield, `${cell(R.quote)}`, F.pct, bd?.yield, bd ? { kind: 'num', value: bd.yield } : undefined);
  } else {
    input(R.yield, bd ? bd.yield : null, F.pct);
    note(R.yield, 'Solved by the app from the price. Excel has no plain formula for it. After changing inputs, use Goal Seek to set the check below to zero by changing this cell.');
    if (bd) checks.push({ sheet: SHEET_INSTRUMENT, cell: `B${R.yield}`, kind: 'num', value: bd.yield, tol: 1e-9 });
  }
  const Y = cell(R.yield);
  label(R.check, 'Check: price from this yield less the quote');
  if (inst.quoteKind === 'yield') {
    note(R.check, 'Not needed, the quote is the yield.');
  } else {
    calc(R.check, `${cell(inst.quoteKind === 'clean' ? R.clean : R.dirty)}-${cell(R.quote)}`, '0.000000', bd ? 0 : null, bd ? { kind: 'num', value: 0, tol: 1e-9 } : undefined);
  }
  label(R.dirty, 'Dirty price per 100');
  calc(R.dirty, flows ? `SUM(${rng('F')})` : '0', F.price, bd?.dirty, bd ? { kind: 'num', value: bd.dirty } : undefined);
  label(R.clean, 'Clean price per 100');
  calc(R.clean, `${cell(R.dirty)}-${cell(R.accrued)}`, F.price, bd?.clean, bd ? { kind: 'num', value: bd.clean } : undefined);
  label(R.currentYield, 'Current yield');
  calc(R.currentYield, `100*${CPN}/${cell(R.clean)}`, F.pct, bd?.currentYield, bd ? { kind: 'num', value: bd.currentYield } : undefined);
  label(R.effYield, 'Effective annual yield');
  calc(R.effYield, `(1+${Y}/${FQ})^${FQ}-1`, F.pct, bd?.effectiveYield, bd ? { kind: 'num', value: bd.effectiveYield } : undefined);
  label(R.years, 'Years to maturity (days / 365)');
  calc(R.years, `(${M}-${S})/${YEAR_DAYS}`, F.num, bd?.years, bd ? { kind: 'num', value: bd.years } : undefined);

  section(R.sectionRisk, 'Risk, measured on the dirty price');
  const one = `${cell(R.n)}=1`;
  label(R.mac, 'Macaulay duration, years');
  calc(R.mac, flows ? `SUM(${rng('G')})/(${FQ}*${cell(R.dirty)})` : '0', F.num, bd?.risk.macaulay, bd ? { kind: 'num', value: bd.risk.macaulay } : undefined);
  label(R.mod, 'Modified duration');
  calc(R.mod, `${cell(R.mac)}/IF(${one},1+${cell(R.tau)}*${Y}/${FQ},1+${Y}/${FQ})`, F.num, bd?.risk.modified, bd ? { kind: 'num', value: bd.risk.modified } : undefined);
  label(R.conv, 'Convexity');
  calc(R.conv, flows ? `SUM(${rng('H')})/${cell(R.dirty)}` : '0', F.num, bd?.risk.convexity, bd ? { kind: 'num', value: bd.risk.convexity } : undefined);
  label(R.dv01, 'DV01, price change per 100 for +1 basis point');
  calc(R.dv01, `${cell(R.mod)}*${cell(R.dirty)}/10000`, '0.000000', bd?.risk.dv01, bd ? { kind: 'num', value: bd.risk.dv01 } : undefined);

  section(R.sectionPosition, 'Position');
  const N = cell(R.nominal);
  const has = `AND(ISNUMBER(${N}),${N}>0)`;
  label(R.value, 'Market value, dirty');
  calc(R.value, `IF(${has},${cell(R.dirty)}/100*${N},"")`, F.money, bd?.position?.value, { kind: bd?.position ? 'num' : 'blank', value: bd?.position?.value ?? null });
  label(R.accAmount, 'Accrued interest');
  calc(R.accAmount, `IF(${has},${cell(R.accrued)}/100*${N},"")`, F.money, bd?.position?.accruedAmount, { kind: bd?.position ? 'num' : 'blank', value: bd?.position?.accruedAmount ?? null });
  label(R.dv01Amount, 'DV01 of the position');
  calc(R.dv01Amount, `IF(${has},${cell(R.dv01)}/100*${N},"")`, F.money, bd?.position?.dv01, { kind: bd?.position ? 'num' : 'blank', value: bd?.position?.dv01 ?? null });

  spreadBlock({ section: R.sectionSpread, curveName: R.curveName, bench: R.bench, segment: R.segment, spread: R.spread, years: R.years, yld: R.yield }, bd);

  section(R.sectionShift, 'Price sensitivity to a parallel move in yield');
  ['Shift, basis points', 'Yield', 'Clean price', 'Exact change', 'Estimate, duration', 'Estimate, duration and convexity'].forEach((t, i) => {
    const c = ws.getCell(R.shiftHead, 1 + i);
    c.value = t;
    c.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
    c.fill = solid(NAVY);
    c.alignment = { horizontal: i === 0 ? 'left' : 'right', wrapText: true };
  });
  (bd ? bd.shifts : []).forEach((sh, i) => {
    const r = R.shiftFirst + i;
    const a = ws.getCell(r, 1);
    a.value = sh.bp;
    a.font = base({ color: { argb: 'FF0000FF' } });
    a.fill = solid(INPUT_FILL);
    a.alignment = { horizontal: 'left' };
    const put = (col: number, formula: string, fmt: string, res: number, key: string) => {
      const c = ws.getCell(r, col);
      c.value = { formula, result: res } as ExcelJS.CellFormulaValue;
      c.numFmt = fmt;
      c.font = base();
      checks.push({ sheet: SHEET_INSTRUMENT, cell: `${key}${r}`, kind: 'num', value: res, tol: 1e-9 });
    };
    const dy = `($A${r}/10000)`;
    put(2, `${Y}+${dy}`, F.pct, sh.yield, 'B');
    const pv = flows ? `IF(${one},(${cell(R.c)}+100)/(1+${cell(R.tau)}*$B${r}/${FQ}),SUMPRODUCT(${rng('D')}/(1+$B${r}/${FQ})^${rng('C')}))` : '0';
    put(3, `${pv}-${cell(R.accrued)}`, F.price, sh.clean, 'C');
    put(4, `$C${r}-${cell(R.clean)}`, F.price, sh.change, 'D');
    put(5, `-${cell(R.mod)}*${dy}*${cell(R.dirty)}`, F.price, sh.byDuration, 'E');
    put(6, `(-${cell(R.mod)}*${dy}+0.5*${cell(R.conv)}*${dy}^2)*${cell(R.dirty)}`, F.price, sh.byConvexity, 'F');
  });

  /* ------------------------------ cash flow sheet ------------------------------ */
  if (flows && bd) {
    flows.getColumn(1).width = 6;
    for (let c = 2; c <= 8; c++) flows.getColumn(c).width = 18;
    flows.getCell('A1').value = 'Cash flows still to be paid';
    flows.getCell('A1').font = base({ bold: true, size: 14 });
    flows.getCell('A2').value = 'Dates run back from the maturity date in regular periods. Present values use the yield on the Instrument sheet.';
    flows.getCell('A2').font = base({ italic: true, color: { argb: 'FF52514E' } });
    ['No.', 'Date', 'Periods from settlement', 'Cash flow per 100', 'Discount factor', 'Present value', 'PV times periods', 'Convexity weight'].forEach((t, i) => {
      const c = flows.getCell(CF_FIRST - 1, 1 + i);
      c.value = t;
      c.font = base({ bold: true, color: { argb: 'FFFFFFFF' } });
      c.fill = solid(NAVY);
      c.alignment = { horizontal: i < 2 ? 'left' : 'right', wrapText: true };
    });
    const f = I(R.freq);
    const y = I(R.yield);
    const n = I(R.n);
    const tau = I(R.tau);
    const mat = I(R.maturity);
    bd.flows.forEach((cf, i) => {
      const r = CF_FIRST + i;
      const put = (col: number, v: ExcelJS.CellValue, fmt: string) => {
        const c = flows.getCell(r, col);
        c.value = v;
        c.numFmt = fmt;
        c.font = base();
      };
      put(1, cf.index, F.int);
      const dateF = `IF(${mat}=EOMONTH(${mat},0),EOMONTH(${mat},-(12/${f})*(${n}-A${r})),EDATE(${mat},-(12/${f})*(${n}-A${r})))`;
      put(2, { formula: dateF, result: excelSerial(cf.date) } as ExcelJS.CellFormulaValue, F.date);
      put(3, { formula: `A${r}-1+${tau}`, result: cf.t } as ExcelJS.CellFormulaValue, F.num);
      put(4, { formula: `${I(R.c)}+IF(A${r}=${n},100,0)`, result: cf.amount } as ExcelJS.CellFormulaValue, F.num);
      const v = bd.terms.frequency;
      const df = bd.acc.n === 1 ? 1 / (1 + (cf.t * bd.yield) / v) : 1 / Math.pow(1 + bd.yield / v, cf.t);
      put(5, { formula: `IF(${n}=1,1/(1+C${r}*${y}/${f}),1/(1+${y}/${f})^C${r})`, result: df } as ExcelJS.CellFormulaValue, '0.00000000');
      put(6, { formula: `D${r}*E${r}`, result: cf.amount * df } as ExcelJS.CellFormulaValue, F.num);
      put(7, { formula: `F${r}*C${r}`, result: cf.amount * df * cf.t } as ExcelJS.CellFormulaValue, F.num);
      const cw = bd.acc.n === 1 ? (2 * cf.t * cf.t) / (v * v * Math.pow(1 + (cf.t * bd.yield) / v, 2)) : (cf.t * (cf.t + 1)) / (v * v * Math.pow(1 + bd.yield / v, 2));
      put(
        8,
        { formula: `F${r}*IF(${n}=1,2*C${r}^2/(${f}^2*(1+C${r}*${y}/${f})^2),C${r}*(C${r}+1)/(${f}^2*(1+${y}/${f})^2))`, result: cf.amount * df * cw } as ExcelJS.CellFormulaValue,
        F.num,
      );
      checks.push({ sheet: SHEET_FLOWS, cell: `B${r}`, kind: 'date', value: cf.date, tol: 0 });
      checks.push({ sheet: SHEET_FLOWS, cell: `D${r}`, kind: 'num', value: cf.amount, tol: 1e-9 });
      checks.push({ sheet: SHEET_FLOWS, cell: `F${r}`, kind: 'num', value: cf.amount * df, tol: 1e-9 });
    });
    const chk = ws.getCell(R.n, 3);
    chk.value = { formula: `IF(COUNT(${rng('A')})=${cell(R.n)},"Cash flow rows match the coupons left","Re-export from the app: the number of coupons left has changed")`, result: 'Cash flow rows match the coupons left' } as ExcelJS.CellFormulaValue;
    chk.font = base({ size: 9, color: { argb: 'FF52514E' } });
  }
  ws.getColumn(3).width = 18;
  return { wb, checks };
}

function xsSegment(xs: number[], years: number): number | null {
  if (years < xs[0] || years > xs[xs.length - 1]) return null;
  let m = 0;
  for (let i = 0; i < xs.length; i++) if (xs[i] <= years) m = i + 1;
  return m;
}

export async function fixedIncomeToBytes(wb: ExcelJS.Workbook): Promise<ArrayBuffer> {
  const buf = await wb.xlsx.writeBuffer();
  return buf as ArrayBuffer;
}
