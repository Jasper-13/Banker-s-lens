import { FIELD_BY_KEY } from '../engine/fields';
import { NON_NEGATIVE, UNIT_FACTOR } from './spec';
import { ExtractError, type ExtractionBatch, type PendingCell } from './types';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const round = (n: number) => Math.round(n * 1e6) / 1e6;

export interface ParseContext {
  fileName: string;
  model: string;
  /** The company's own unit (units, thousands, millions or billions). Figures are converted to it. */
  companyUnit: string;
  now?: Date;
}

/** Turn what the model returned into a batch of figures waiting for review. Anything unexpected is dropped, not guessed. */
export function parseExtraction(input: unknown, ctx: ParseContext): ExtractionBatch {
  if (!isObj(input) || !Array.isArray(input.periods)) throw new ExtractError('The reply did not contain any statement figures.');
  const now = ctx.now ?? new Date();
  const detectedUnit = text(input.unit, 20).toLowerCase();
  const from = UNIT_FACTOR[detectedUnit];
  const to = UNIT_FACTOR[ctx.companyUnit];
  const factor = from && to ? from / to : 1;
  let conversion: string | undefined;
  if (from && to && from !== to) conversion = `The statements are in ${detectedUnit} and this company is in ${ctx.companyUnit}, so every figure was multiplied by ${factor.toLocaleString('en-US', { maximumFractionDigits: 6 })}.`;
  else if (detectedUnit && !from) conversion = `The statement unit "${detectedUnit}" is not one the app knows, so no conversion was made.`;

  const cells: ExtractionBatch['cells'] = {};
  for (const p of input.periods) {
    if (!isObj(p) || !Array.isArray(p.values)) continue;
    const year = typeof p.year === 'number' ? p.year : NaN;
    if (!Number.isInteger(year) || year < 1990 || year > now.getFullYear() + 1) continue;
    const row = (cells[String(year)] ??= {});
    for (const v of p.values) {
      if (!isObj(v) || typeof v.key !== 'string' || !FIELD_BY_KEY[v.key]) continue;
      if (typeof v.value !== 'number' || !Number.isFinite(v.value)) continue;
      const warnings: string[] = [];
      if (row[v.key]) {
        row[v.key].warnings.push('Listed more than once for this year. The first figure is kept.');
        continue;
      }
      if (v.value < 0 && NON_NEGATIVE.has(v.key)) warnings.push('Negative figure. Costs, outflows and balances are entered as positive numbers.');
      const cell: PendingCell = { value: round(v.value * factor), raw: v.value, warnings };
      if (typeof v.page === 'number' && Number.isInteger(v.page) && v.page > 0 && v.page < 10000) cell.page = v.page;
      const evidence = text(v.evidence, 140);
      if (evidence) cell.evidence = evidence;
      row[v.key] = cell;
    }
    if (Object.keys(row).length === 0) delete cells[String(year)];
  }
  if (Object.keys(cells).length === 0) throw new ExtractError('No usable figures were found. The PDF may be scanned images, or may not contain the statements.');
  return {
    id: 'x_' + Math.random().toString(36).slice(2, 8) + now.getTime().toString(36).slice(-4),
    fileName: text(ctx.fileName, 120) || 'statement.pdf',
    extractedAt: now.toISOString(),
    model: text(ctx.model, 60),
    detected: { name: text(input.company_name, 120) || undefined, currency: text(input.currency, 8).toUpperCase() || undefined, unit: detectedUnit || undefined },
    notes: text(input.notes, 600),
    conversion,
    cells,
  };
}
