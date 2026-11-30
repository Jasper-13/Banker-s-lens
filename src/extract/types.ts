/**
 * Phase 6: figures read from a PDF statement by Claude. They are held here, apart from the company data,
 * until the user accepts each one. Nothing in this file is used by any calculation.
 */
export interface PendingCell {
  /** The figure in the company's unit, after any unit conversion. This is what is written when accepted. */
  value: number;
  /** The figure exactly as the model read it, in the unit the statements use. */
  raw: number;
  /** Page of the PDF the model says it read the figure from. */
  page?: number;
  /** The line label or a few words the model says it read the figure from. */
  evidence?: string;
  /** Reasons to look at this figure again. A cell with any warning is never accepted in bulk. */
  warnings: string[];
}

export interface ExtractionBatch {
  id: string;
  fileName: string;
  extractedAt: string;
  model: string;
  /** What the statements say about themselves. Shown for the user to compare with the company record. */
  detected: { name?: string; currency?: string; unit?: string };
  notes: string;
  /** Set when the figures were converted from the statement unit to the company unit. */
  conversion?: string;
  /** year (as string) -> field key -> pending figure. */
  cells: Record<string, Record<string, PendingCell>>;
}

export class ExtractError extends Error {}
