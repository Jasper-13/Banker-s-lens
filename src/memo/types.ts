/**
 * Phase 6: a credit memo is built once as a plain document (headings, paragraphs, bullets, tables) of text that has already
 * been formatted. The same document is shown on screen, printed to PDF by the browser, and written to Word.
 */
import type { ChartSpec } from './chart';

export type Align = 'l' | 'r';

export type Block =
  | { kind: 'heading'; level: 1 | 2; text: string }
  | { kind: 'para'; text: string; muted?: boolean }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][]; align?: Align[]; widths?: number[]; note?: string }
  /** A chart of figures already worked out. On screen an SVG, in Word a picture, or a table of the same figures when no picture could be made. */
  | { kind: 'chart'; spec: ChartSpec }
  /** Starts a new page in print and in Word. The cover page ends with one. */
  | { kind: 'pagebreak' };

export interface MemoDoc {
  title: string;
  subtitle: string;
  blocks: Block[];
}

/** The analyst's own words, typed in the Memo tab and stored with the company. Never written by a model. */
export interface MemoNotes {
  preparedBy: string;
  /** Sign-off names and the version label shown on the cover page. */
  reviewedBy: string;
  approvedBy: string;
  version: string;
  purpose: string;
  strengths: string;
  risks: string;
  conditions: string;
  recommendation: string;
  /** Investment memo only. */
  thesis: string;
  valuationView: string;
  invRisks: string;
  invRecommendation: string;
}

export const MEMO_NOTE_KEYS: (keyof MemoNotes)[] = ['preparedBy', 'reviewedBy', 'approvedBy', 'version', 'purpose', 'strengths', 'risks', 'conditions', 'recommendation', 'thesis', 'valuationView', 'invRisks', 'invRecommendation'];
