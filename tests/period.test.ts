import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/analyze';
import { annualised, monthsOf, sanitizeMonths, setMonths, yearLabel } from '../src/engine/company';
import { FIELDS } from '../src/engine/fields';
import { sampleCompany } from '../src/engine/sample';
import type { Company } from '../src/engine/types';
import { latestIndex, runCredit } from '../src/credit/run';
import { buildCreditMemo } from '../src/memo/build';
import { interimYearNote } from '../src/memo/shared';
import { makeBackup, parseBackupFull } from '../src/io/backup';
import { buildWorkbook } from '../src/io/excelExport';
import { FIRST_YEAR_COL, HEADER_ROW } from '../src/io/layout';

const flowKeys = FIELDS.filter((f) => f.flow).map((f) => f.key);

/** The sample company with its last year turned into nine months: every flow figure is 9/12 of the full year, the balance sheet is unchanged. */
function nineMonths(): { c: Company; full: Company; last: number } {
  const full = sampleCompany();
  const last = full.years[full.years.length - 1];
  const row = { ...full.data[String(last)] };
  for (const k of flowKeys) if (typeof row[k] === 'number') row[k] = row[k] * 0.75;
  const c: Company = { ...full, data: { ...full.data, [String(last)]: row }, months: { [String(last)]: 9 } };
  return { c, full, last };
}

describe('months in the period', () => {
  it('defaults to 12 and accepts only whole numbers from 1 to 11 as an interim', () => {
    const c = sampleCompany();
    expect(monthsOf(c, 2025)).toBe(12);
    expect(monthsOf({ months: { '2025': 9 } }, 2025)).toBe(9);
    expect(monthsOf({ months: { '2025': 12 } }, 2025)).toBe(12);
    expect(monthsOf({ months: { '2025': 0 } }, 2025)).toBe(12);
    expect(monthsOf({ months: { '2025': 9.5 } }, 2025)).toBe(12);
    expect(monthsOf({ months: { '2025': 13 } }, 2025)).toBe(12);
  });
  it('sets and clears the months, dropping 12 and years the company does not have', () => {
    const c = sampleCompany();
    const y = c.years[c.years.length - 1];
    const a = setMonths(c, y, 9);
    expect(a.months).toEqual({ [String(y)]: 9 });
    expect(setMonths(a, y, 12).months).toBeUndefined();
    expect(setMonths(a, y, null).months).toBeUndefined();
    expect(setMonths(c, y, 0).months).toBeUndefined();
    expect(sanitizeMonths({ '2025': 9, '1999': 6, '2024': 12, '2023': 'x' }, c.years)).toEqual({ '2025': 9 });
    expect(sanitizeMonths(null, c.years)).toBeUndefined();
  });
  it('labels an interim year', () => {
    expect(yearLabel(2026, 9)).toBe('2026 (9M)');
    expect(yearLabel(2026, 12)).toBe('2026');
  });
});

describe('annualised view', () => {
  it('returns the same object when every year is full', () => {
    const c = sampleCompany();
    expect(annualised(c)).toBe(c);
  });
  it('scales flow lines by 12 over the months and leaves the balance sheet alone', () => {
    const { c, last } = nineMonths();
    const v = annualised(c);
    expect(v).not.toBe(c);
    expect(v.annualised).toBe(true);
    const raw = c.data[String(last)];
    const out = v.data[String(last)];
    for (const f of FIELDS) {
      if (typeof raw[f.key] !== 'number') continue;
      if (f.flow) expect(out[f.key], f.key).toBeCloseTo(raw[f.key] * (12 / 9), 9);
      else expect(out[f.key], f.key).toBe(raw[f.key]);
    }
    for (const y of c.years.slice(0, -1)) expect(v.data[String(y)]).toBe(c.data[String(y)]);
  });
  it('does not change the stored company and is safe to apply twice', () => {
    const { c, last } = nineMonths();
    const before = JSON.stringify(c);
    const v = annualised(c);
    expect(JSON.stringify(c)).toBe(before);
    expect(annualised(v)).toBe(v);
    expect(v.data[String(last)].revenue).toBeCloseTo(c.data[String(last)].revenue * (12 / 9), 9);
  });
});

describe('analysis of an interim year', () => {
  it('gives the same ratios as the full year it was cut from', () => {
    const { c, full } = nineMonths();
    const a = analyze(c);
    const b = analyze(full);
    const i = c.years.length - 1;
    for (const k of ['ebitda', 'ebitda_margin', 'net_margin', 'dso', 'dio', 'dpo', 'roe', 'net_debt_to_ebitda', 'interest_cover', 'dscr', 'cfo_to_ebitda', 'altman_z', 'revenue_growth', 'fcf']) {
      const x = a.metrics[k][i];
      const y = b.metrics[k][i];
      if (y === null) expect(x, k).toBeNull();
      else expect(x, k).toBeCloseTo(y, 6);
    }
  });
  it('would be wrong without the months (the trap the real filing showed)', () => {
    const { c, full } = nineMonths();
    const naive = analyze({ ...c, months: undefined });
    const right = analyze(full);
    const i = c.years.length - 1;
    // Days metrics come out a third too long (4/3) when nine months are entered as a year.
    expect(naive.metrics.dso[i]!).toBeGreaterThan(right.metrics.dso[i]! * 1.2);
    expect(naive.metrics.roe[i]!).toBeLessThan(right.metrics.roe[i]! * 0.85);
  });
  it('reports the months of each year', () => {
    const { c } = nineMonths();
    expect(analyze(c).months).toEqual([12, 12, 12, 9]);
    expect(analyze(sampleCompany()).months).toEqual([12, 12, 12, 12]);
  });
  it('is seen by the credit scorecard the same way', () => {
    const { c, full } = nineMonths();
    expect(runCredit(c, analyze(c)).values.quant).toBeCloseTo(runCredit(full, analyze(full)).values.quant as number, 9);
    expect(latestIndex(analyze(c))).toBe(c.years.length - 1);
  });
});

describe('memos for an interim year', () => {
  it('say so, label the year and still show the same figures as a full year', () => {
    const { c, full } = nineMonths();
    const an = analyze(c);
    expect(interimYearNote(c, an)).toMatch(/covers 9 months/);
    expect(interimYearNote(c, an)).toMatch(/annualised/);
    expect(interimYearNote(full, analyze(full))).toBeNull();
    const doc = buildCreditMemo({ company: annualised(c), analysis: an, today: '2026-11-27' });
    expect(doc.subtitle).toContain('2025 (9M)');
    const text = JSON.stringify(doc.blocks);
    expect(text).toContain('covers 9 months');
    expect(text).toContain('2025 (9M)');
  });
});

describe('storage and Excel', () => {
  it('keeps the months in a backup and drops bad ones', () => {
    const { c, last } = nineMonths();
    const back = parseBackupFull(makeBackup([c])).companies[0];
    expect(back.months).toEqual({ [String(last)]: 9 });
    expect(back.annualised).toBeUndefined();
    const dirty = JSON.parse(makeBackup([c]));
    dirty.companies[0].months = { [String(last)]: 'x', '1990': 6 };
    expect(parseBackupFull(JSON.stringify(dirty)).companies[0].months).toBeUndefined();
  });
  it('writes the annualised figures to the workbook, with a note on the year', async () => {
    const { c, last } = nineMonths();
    const wb = await buildWorkbook(c);
    const ws = wb.getWorksheet('Inputs')!;
    // Find the Revenue row and the last year column
    let revRow = -1;
    ws.eachRow((row, n) => { if (row.getCell(2).value === 'revenue') revRow = n; });
    expect(revRow).toBeGreaterThan(0);
    const col = FIRST_YEAR_COL + c.years.length - 1;
    expect(ws.getCell(revRow, col).value as number).toBeCloseTo(c.data[String(last)].revenue * (12 / 9), 6);
    const headerNote = JSON.stringify(ws.getCell(HEADER_ROW, col).note ?? '');
    expect(headerNote).toContain('9 months');
    // An earlier full year is untouched and has no note
    expect(ws.getCell(revRow, col - 1).value).toBe(c.data[String(last - 1)].revenue);
    expect(ws.getCell(HEADER_ROW, col - 1).note).toBeUndefined();
  });
});
