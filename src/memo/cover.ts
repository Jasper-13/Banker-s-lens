import type { Company } from '../engine/types';
import { monthsOf, yearLabel } from '../engine/company';
import { diffSnapshots, snapshotInputs } from './changelog';
import type { Block, MemoNotes } from './types';

const NOT_ENTERED = 'Not entered';
const SHOW_PENDING = 25;

/**
 * The cover page of a memo: document control, sign-off lines and the change log of inputs, then a page break.
 * It holds only what the analyst typed on the Memos tab and what the recorded versions say. Nothing is calculated.
 */
export function coverBlocks(opts: { kind: 'credit' | 'investment'; company: Company; notes: MemoNotes; today: string; year: number | null }): Block[] {
  const { kind, company, notes, today, year } = opts;
  const name = (s: string) => (s.trim() ? s.trim() : '');
  const blocks: Block[] = [];

  blocks.push({ kind: 'heading', level: 2, text: 'Document control' });
  blocks.push({
    kind: 'table',
    head: ['Item', 'Detail'],
    widths: [1, 2],
    rows: [
      ['Document', kind === 'credit' ? 'Credit memorandum' : 'Investment memorandum'],
      [kind === 'credit' ? 'Borrower' : 'Company', company.name || 'Unnamed company'],
      ['Version', notes.version.trim() || NOT_ENTERED],
      ['Date prepared', today],
      [kind === 'credit' ? 'Financial year' : 'Valuation date', year === null ? 'n.m.' : kind === 'credit' ? yearLabel(year, monthsOf(company, year)) : `End of ${year}`],
      ['Status', 'DRAFT for review. Not a credit decision.'],
    ],
  });

  blocks.push({ kind: 'heading', level: 2, text: 'Sign-off' });
  blocks.push({
    kind: 'table',
    head: ['Role', 'Name', 'Signature', 'Date'],
    widths: [1.2, 2, 2, 1],
    rows: [
      ['Prepared by', name(notes.preparedBy), '\n\n', ''],
      ['Reviewed by', name(notes.reviewedBy), '\n\n', ''],
      ['Approved by', name(notes.approvedBy), '\n\n', ''],
    ],
  });

  // The change log of inputs.
  blocks.push({ kind: 'heading', level: 2, text: 'Changes to inputs' });
  const log = company.memoLog;
  if (!log || log.entries.length === 0) {
    blocks.push({ kind: 'para', muted: true, text: 'No version has been recorded. Use Record this version on the Memos tab to start the log. Each later version then lists the inputs that changed since the one before.' });
  } else {
    const last = log.entries[log.entries.length - 1];
    const pending = diffSnapshots(log.base, snapshotInputs(company));
    const label = last.version ? `version ${last.version}` : 'the last recorded version';
    blocks.push({ kind: 'para', text: pending.length ? `Inputs changed since ${label} was recorded on ${last.date}: ${pending.length}.` : `No input has changed since ${label} was recorded on ${last.date}.` });
    if (pending.length) {
      blocks.push({ kind: 'bullets', items: [...pending.slice(0, SHOW_PENDING), ...(pending.length > SHOW_PENDING ? [`and ${pending.length - SHOW_PENDING} more`] : [])] });
    }
    blocks.push({
      kind: 'table',
      head: ['Version', 'Date', 'Recorded by', 'Note', 'Inputs changed'],
      widths: [1, 1.1, 1.4, 3, 1],
      align: ['l', 'l', 'l', 'l', 'r'],
      rows: [...log.entries].reverse().slice(0, 8).map((e) => [e.version || 'Not named', e.date, e.by || NOT_ENTERED, e.note, e.start ? 'Starting point' : String(e.count)]),
      note: log.entries.length > 8 ? `The latest 8 of ${log.entries.length} recorded versions are shown.` : undefined,
    });
  }
  blocks.push({ kind: 'pagebreak' });
  return blocks;
}
