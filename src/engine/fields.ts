import type { FieldDef, SectionDef } from './types';

/**
 * Input line items. ORDER MATTERS: it is the row order of the entry grid and
 * of the Excel Inputs sheet, and pasting a column from Excel fills downward in
 * this order. Keys are permanent; labels can be reworded.
 *
 * Entry convention: costs and outflows are entered as POSITIVE numbers.
 * Blank is treated as 0 (except where a metric says otherwise).
 */
export const SECTIONS: SectionDef[] = [
  { id: 'is', title: 'Income statement' },
  { id: 'bsa', title: 'Balance sheet: assets' },
  { id: 'bsl', title: 'Balance sheet: liabilities and equity' },
  { id: 'cf', title: 'Cash flow statement' },
];

export const FIELDS: FieldDef[] = [
  // Income statement
  { key: 'revenue', label: 'Revenue', section: 'is', hint: 'Use the Group (consolidated) column unless you are analysing the parent alone. Leave a year blank only if you have no figures for it: a blank revenue makes the profit figures for that year n.m.', flow: true },
  { key: 'cogs', label: 'Cost of sales', section: 'is', hint: 'As reported, including any depreciation inside cost of sales. Enter as a positive number.', flow: true },
  { key: 'opex', label: 'Operating expenses (selling, admin, other)', section: 'is', hint: 'As reported, including any depreciation inside these costs. Positive number.', flow: true },
  { key: 'other_op_income', label: 'Other operating income', section: 'is', flow: true },
  { key: 'da', label: 'Depreciation and amortisation (memo)', section: 'is', hint: 'Memo item from the cash flow statement or notes. Already inside the costs above, so it is only added back to reach EBITDA.', flow: true },
  { key: 'finance_costs', label: 'Finance costs (interest expense)', section: 'is', hint: 'Positive number.', flow: true },
  { key: 'finance_income', label: 'Finance income', section: 'is', flow: true },
  { key: 'other_non_op', label: 'Other non-operating items (net)', section: 'is', hint: 'Gains positive, losses negative. For example FX gains or losses, share of associates, exceptional items.', flow: true },
  { key: 'tax', label: 'Income tax expense', section: 'is', hint: 'Positive number for a charge.', flow: true },
  { key: 'ni_reported', label: 'Profit after tax as reported (check only)', section: 'is', hint: 'Used only to confirm your entries reconcile. Leave blank to skip the check.', flow: true },

  // Balance sheet: assets
  { key: 'cash', label: 'Cash and cash equivalents', section: 'bsa' },
  { key: 'cash_related', label: 'Of which: cash and deposits with related parties or non-banks (memo)', section: 'bsa', hint: 'Memo item, already inside cash above. Usually in the notes on cash, credit risk or related parties. Counts deposits and placements with group companies, shareholders and non-bank institutions. Leave blank if none or unknown. Used only for the cash quality figures and flag.' },
  { key: 'receivables', label: 'Trade and other receivables', section: 'bsa' },
  { key: 'inventory', label: 'Inventories', section: 'bsa' },
  { key: 'other_ca', label: 'Other current assets', section: 'bsa' },
  { key: 'ppe', label: 'Property, plant and equipment', section: 'bsa' },
  { key: 'intangibles', label: 'Intangible assets and goodwill', section: 'bsa' },
  { key: 'other_nca', label: 'Other non-current assets (incl. investments)', section: 'bsa', hint: 'Right-of-use (leased) assets can go here.' },

  // Balance sheet: liabilities and equity
  { key: 'payables', label: 'Trade and other payables', section: 'bsl', hint: 'As reported. If the notes include customer deposits, unclaimed dividends or amounts due to related parties, they are inside this figure and payable days overstate trade credit. Move non-trade items to other current liabilities if you want a cleaner figure.' },
  { key: 'st_debt', label: 'Short-term borrowings (incl. current portion of long-term)', section: 'bsl', hint: 'Include lease liabilities here or below if you want them treated as debt.' },
  { key: 'other_cl', label: 'Other current liabilities', section: 'bsl', hint: 'Tax payable, provisions, deferred income and similar.' },
  { key: 'lt_debt', label: 'Long-term borrowings', section: 'bsl' },
  { key: 'other_ncl', label: 'Other non-current liabilities', section: 'bsl', hint: 'Deferred tax, provisions, long-term payables and similar.' },
  { key: 'equity', label: 'Total equity', section: 'bsl', hint: 'Including non-controlling interests.' },
  { key: 'retained', label: 'Retained earnings (part of equity)', section: 'bsl', hint: 'Used in the Altman Z score.' },

  // Cash flow
  { key: 'cfo', label: 'Net cash from operating activities', section: 'cf', flow: true },
  { key: 'capex', label: 'Capital expenditure', section: 'cf', hint: 'Purchases of property, plant, equipment and intangibles. Positive number.', flow: true },
  { key: 'dividends', label: 'Dividends paid', section: 'cf', hint: 'Positive number.', flow: true },
  { key: 'principal_repaid', label: 'Repayment of borrowings (principal)', section: 'cf', hint: 'Positive number.', flow: true },
  { key: 'interest_in_cfo', label: 'Interest paid included in operating cash flow', section: 'cf', hint: 'Enter 0 if your statements show interest paid under financing activities. It is added back to CFO for the cash DSCR.', flow: true },
];

export const FIELD_BY_KEY: Record<string, FieldDef> = Object.fromEntries(FIELDS.map((x) => [x.key, x]));

/** Latest-first helper: default 4-year window for a new company. */
export function defaultYears(now = new Date()): number[] {
  const last = now.getFullYear() - 1;
  return [last - 3, last - 2, last - 1, last];
}
