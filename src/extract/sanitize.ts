import { FIELD_BY_KEY } from '../engine/fields';
import type { ExtractionBatch, PendingCell } from './types';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');

/** Read a stored or backed up batch defensively. Returns undefined when nothing usable remains. */
export function sanitizeExtraction(x: unknown): ExtractionBatch | undefined {
  if (!isObj(x) || !isObj(x.cells)) return undefined;
  const cells: ExtractionBatch['cells'] = {};
  for (const [y, row] of Object.entries(x.cells)) {
    if (!/^\d{4}$/.test(y) || !isObj(row)) continue;
    const kept: Record<string, PendingCell> = {};
    for (const [k, c] of Object.entries(row)) {
      if (!FIELD_BY_KEY[k] || !isObj(c) || typeof c.value !== 'number' || !Number.isFinite(c.value)) continue;
      const cell: PendingCell = { value: c.value, raw: typeof c.raw === 'number' && Number.isFinite(c.raw) ? c.raw : c.value, warnings: Array.isArray(c.warnings) ? c.warnings.filter((w): w is string => typeof w === 'string').slice(0, 5).map((w) => w.slice(0, 200)) : [] };
      if (typeof c.page === 'number' && Number.isInteger(c.page) && c.page > 0) cell.page = c.page;
      if (typeof c.evidence === 'string' && c.evidence) cell.evidence = c.evidence.slice(0, 140);
      kept[k] = cell;
    }
    if (Object.keys(kept).length) cells[y] = kept;
  }
  if (Object.keys(cells).length === 0) return undefined;
  const d = isObj(x.detected) ? x.detected : {};
  const opt = (v: unknown, n: number) => str(v, n) || undefined;
  return {
    id: str(x.id, 40) || 'x_restored',
    fileName: str(x.fileName, 120) || 'statement.pdf',
    extractedAt: str(x.extractedAt, 40),
    model: str(x.model, 60),
    detected: { name: opt(d.name, 120), currency: opt(d.currency, 8), unit: opt(d.unit, 20) },
    notes: str(x.notes, 600),
    conversion: opt(x.conversion, 300),
    cells,
  };
}
