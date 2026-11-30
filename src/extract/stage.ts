import { addYearAfter, addYearBefore, setValue } from '../engine/company';
import type { Company } from '../engine/types';
import type { ExtractionBatch, PendingCell } from './types';

export interface CellRef {
  year: number;
  key: string;
}
/** The most years a company may hold. Stops a misread year from stretching the record across decades. */
export const MAX_YEARS = 12;

export function setBatch(c: Company, batch: ExtractionBatch): Company {
  return { ...c, extraction: batch };
}

export function discardBatch(c: Company): Company {
  const { extraction: _gone, ...rest } = c;
  return rest;
}

function without(c: Company, done: CellRef[]): Company {
  if (!c.extraction) return c;
  const cells: ExtractionBatch['cells'] = {};
  for (const [y, row] of Object.entries(c.extraction.cells)) {
    const kept = Object.fromEntries(Object.entries(row).filter(([k]) => !done.some((d) => String(d.year) === y && d.key === k)));
    if (Object.keys(kept).length) cells[y] = kept;
  }
  return Object.keys(cells).length ? { ...c, extraction: { ...c.extraction, cells } } : discardBatch(c);
}

/** Extend the year range so that the year exists. Null when that would pass MAX_YEARS. */
export function ensureYear(c: Company, year: number): Company | null {
  let out = c;
  while (year > out.years[out.years.length - 1]) {
    out = addYearAfter(out);
    if (out.years.length > MAX_YEARS) return null;
  }
  while (year < out.years[0]) {
    out = addYearBefore(out);
    if (out.years.length > MAX_YEARS) return null;
  }
  return out;
}

export function pendingAt(c: Company, ref: CellRef): PendingCell | undefined {
  return c.extraction?.cells[String(ref.year)]?.[ref.key];
}

export function allRefs(c: Company): CellRef[] {
  return Object.entries(c.extraction?.cells ?? {}).flatMap(([y, row]) => Object.keys(row).map((key) => ({ year: Number(y), key })));
}

export const pendingCount = (c: Company): number => allRefs(c).length;

/** The company already holds a different figure for this cell, so accepting would overwrite it. */
export function overwrites(c: Company, ref: CellRef): boolean {
  const p = pendingAt(c, ref);
  const cur = c.data[String(ref.year)]?.[ref.key];
  return !!p && cur !== undefined && cur !== p.value;
}

/** Cells with no warning that would not overwrite an entered figure. Only these are accepted in bulk. */
export function cleanRefs(c: Company): CellRef[] {
  return allRefs(c).filter((r) => (pendingAt(c, r)?.warnings.length ?? 1) === 0 && !overwrites(c, r));
}

/** Write the chosen figures into the company and remove them from the waiting list. */
export function acceptCells(c: Company, refs: CellRef[]): Company {
  let out = c;
  const done: CellRef[] = [];
  for (const r of refs) {
    const p = pendingAt(out, r);
    if (!p) continue;
    const ext = ensureYear(out, r.year);
    if (!ext) continue;
    out = setValue(ext, r.year, r.key, p.value);
    done.push(r);
  }
  return without(out, done);
}

export function rejectCells(c: Company, refs: CellRef[]): Company {
  return without(c, refs);
}

/** The user corrects a figure before accepting it. The reading is no longer the model's, so its warnings are cleared. */
export function editPending(c: Company, ref: CellRef, value: number): Company {
  const p = pendingAt(c, ref);
  if (!c.extraction || !p || !Number.isFinite(value)) return c;
  const cell: PendingCell = { ...p, value, warnings: [] };
  const cells = { ...c.extraction.cells, [String(ref.year)]: { ...c.extraction.cells[String(ref.year)], [ref.key]: cell } };
  return { ...c, extraction: { ...c.extraction, cells } };
}
