import { add, cmp, div, iff, max, min, mul, num, P, ref, sub, C, F, type CExpr } from '../credit/calc';
import type { CalcFmt } from '../credit/format';

/**
 * The stress rules, defined once. Same idea as the credit calcs: the tree is evaluated in TypeScript for the
 * screen and rendered as an Excel formula for the export, so the two cannot drift apart.
 *
 * Reference names:  s.<shock> scenario shock   e.<key> company exposure   f.<key> input line, latest year,
 *                   p.<key> credit parameter   c.<key> an EARLIER stress calc
 *
 * The overlay is deliberately simple and every simplification is listed in docs/HANDOFF.md:
 *  - only the latest year with data is stressed, as a single step, not a multi-year projection
 *  - volume moves cost of sales one for one, operating expenses are fixed in volume
 *  - receivables follow revenue, inventories and payables follow cost of sales, and the cash difference
 *    is the funding need, so a stress can drive cash negative (a funding gap)
 *  - tax moves with profit before tax at the company own effective rate, never below zero
 *  - capital expenditure, dividends and principal repaid do not change
 *  - the balance sheet still balances: cash, equity and retained earnings absorb the profit change
 */
export type StressGroup = 'Indexes' | 'Income statement' | 'Balance sheet and cash' | 'Credit settings';

export const STRESS_GROUPS: StressGroup[] = ['Indexes', 'Income statement', 'Balance sheet and cash', 'Credit settings'];

export interface StressDef {
  key: string;
  label: string;
  group: StressGroup;
  fmt: CalcFmt;
  expr: CExpr;
  desc: string;
  /** When set, this calc replaces that input line in the stressed company. */
  field?: string;
}

export const S = (key: string): CExpr => ref('s.' + key);
export const E = (key: string): CExpr => ref('e.' + key);

const one = num(1);
const zero = num(0);

export const STRESS: StressDef[] = [];
function def(key: string, label: string, group: StressGroup, fmt: CalcFmt, expr: CExpr, desc: string, field?: string) {
  STRESS.push({ key, label, group, fmt, expr, desc, field });
}

/* --------------------------------- indexes --------------------------------- */

def('rev_idx', 'Revenue index', 'Indexes', 'x', mul(mul(add(one, S('vol')), add(one, S('price'))), add(one, mul(E('fx_rev'), S('fx')))), 'Volume change times price change times the dollar linked share of revenue moving with the naira.');
def('cost_idx', 'Unit cost index', 'Indexes', 'x', add(mul(sub(one, E('fx_cost')), add(one, S('infl'))), mul(E('fx_cost'), add(one, S('fx')))), 'Local costs follow local inflation and the dollar linked share follows the naira.');
def('cogs_idx', 'Cost of sales index', 'Indexes', 'x', mul(add(one, S('vol')), C('cost_idx')), 'Cost of sales moves with volume and unit cost. Operating expenses do not move with volume.');
def('debt_idx', 'Borrowings index', 'Indexes', 'x', add(one, mul(E('fx_debt'), S('fx'))), 'The foreign currency share of borrowings is revalued at the new exchange rate.');

/* ----------------------------- income statement ---------------------------- */

def('revenue_s', 'Revenue', 'Income statement', 'money', mul(F('revenue'), C('rev_idx')), 'Revenue times the revenue index.', 'revenue');
def('cogs_s', 'Cost of sales', 'Income statement', 'money', mul(F('cogs'), C('cogs_idx')), 'Cost of sales times the cost of sales index.', 'cogs');
def('opex_s', 'Operating expenses', 'Income statement', 'money', mul(F('opex'), C('cost_idx')), 'Operating expenses times the unit cost index.', 'opex');
def('ebit_base', 'EBIT before the shock', 'Income statement', 'money', add(sub(sub(F('revenue'), F('cogs')), F('opex')), F('other_op_income')), 'Revenue less cost of sales and operating expenses plus other operating income.');
def('ebit_s', 'EBIT after the shock', 'Income statement', 'money', add(sub(sub(C('revenue_s'), C('cogs_s')), C('opex_s')), F('other_op_income')), 'The same calculation on the stressed lines.');
def('debt_base', 'Borrowings before the shock', 'Balance sheet and cash', 'money', add(F('st_debt'), F('lt_debt')), 'Short-term plus long-term borrowings.');
def('st_debt_s', 'Short-term borrowings', 'Balance sheet and cash', 'money', mul(F('st_debt'), C('debt_idx')), 'Times the borrowings index.', 'st_debt');
def('lt_debt_s', 'Long-term borrowings', 'Balance sheet and cash', 'money', mul(F('lt_debt'), C('debt_idx')), 'Times the borrowings index.', 'lt_debt');
def('fx_reval', 'Revaluation of foreign currency borrowings', 'Balance sheet and cash', 'money', sub(add(C('st_debt_s'), C('lt_debt_s')), C('debt_base')), 'Increase in the naira value of borrowings. A non-cash loss.');
def('fin_s', 'Finance costs', 'Income statement', 'money', max(zero, add(mul(F('finance_costs'), C('debt_idx')), mul(mul(E('float'), add(C('st_debt_s'), C('lt_debt_s'))), S('rate')))), 'Interest rises with the revalued foreign debt, plus the rate change on the floating rate share of borrowings. Never below zero.', 'finance_costs');
def('non_op_s', 'Other non-operating items', 'Income statement', 'money', sub(F('other_non_op'), C('fx_reval')), 'The foreign currency revaluation loss is added to other non-operating items.', 'other_non_op');
def('pbt_base', 'Profit before tax before the shock', 'Income statement', 'money', add(sub(C('ebit_base'), F('finance_costs')), F('finance_income'), F('other_non_op')), 'EBIT less finance costs plus finance income and other non-operating items.');
def('pbt_s', 'Profit before tax after the shock', 'Income statement', 'money', add(sub(C('ebit_s'), C('fin_s')), F('finance_income'), C('non_op_s')), 'The same calculation on the stressed lines.');
def('etr', 'Effective tax rate', 'Income statement', 'pct', iff(cmp('>', C('pbt_base'), zero), min(one, max(zero, div(F('tax'), C('pbt_base')))), zero), 'Income tax divided by profit before tax when profit is positive, otherwise zero. Held between 0% and 100%.');
def('tax_s', 'Income tax expense', 'Income statement', 'money', max(zero, add(F('tax'), mul(C('etr'), sub(C('pbt_s'), C('pbt_base'))))), 'Tax moves with profit before tax at the effective rate. Never below zero.', 'tax');
def('ni_delta', 'Change in profit after tax', 'Income statement', 'money', sub(sub(C('pbt_s'), C('tax_s')), sub(C('pbt_base'), F('tax'))), 'Stressed profit after tax less profit after tax today.');

/* ---------------------------- balance sheet and cash ---------------------------- */

def('rec_s', 'Trade and other receivables', 'Balance sheet and cash', 'money', mul(F('receivables'), C('rev_idx')), 'Receivables follow revenue.', 'receivables');
def('inv_s', 'Inventories', 'Balance sheet and cash', 'money', mul(F('inventory'), C('cogs_idx')), 'Inventories follow cost of sales.', 'inventory');
def('pay_s', 'Trade and other payables', 'Balance sheet and cash', 'money', mul(F('payables'), C('cogs_idx')), 'Payables follow cost of sales.', 'payables');
def('wc_use', 'Cash absorbed by working capital', 'Balance sheet and cash', 'money', sub(add(sub(C('rec_s'), F('receivables')), sub(C('inv_s'), F('inventory'))), sub(C('pay_s'), F('payables'))), 'Increase in receivables and inventories less increase in payables.');
def('cash_delta', 'Change in cash', 'Balance sheet and cash', 'money', sub(add(C('ni_delta'), C('fx_reval')), C('wc_use')), 'Change in profit after tax, plus the non-cash revaluation loss added back, less cash absorbed by working capital.');
def('cash_s', 'Cash and cash equivalents', 'Balance sheet and cash', 'money', add(F('cash'), C('cash_delta')), 'A negative figure is a funding gap the stress creates.', 'cash');
def('equity_s', 'Total equity', 'Balance sheet and cash', 'money', add(F('equity'), C('ni_delta')), 'Equity absorbs the change in profit after tax.', 'equity');
def('retained_s', 'Retained earnings', 'Balance sheet and cash', 'money', add(F('retained'), C('ni_delta')), 'Retained earnings absorb the change in profit after tax.', 'retained');
def('cfo_s', 'Net cash from operating activities', 'Balance sheet and cash', 'money', add(F('cfo'), C('cash_delta')), 'Capital expenditure, dividends and principal repaid do not change, so operating cash flow carries the whole change in cash.', 'cfo');
def('int_cfo_s', 'Interest paid included in operating cash flow', 'Balance sheet and cash', 'money', iff(cmp('>', F('interest_in_cfo'), zero), max(zero, add(F('interest_in_cfo'), sub(C('fin_s'), F('finance_costs')))), F('interest_in_cfo')), 'Moves with finance costs when the company reports interest paid inside operating cash flow.', 'interest_in_cfo');

/* ------------------------------- credit settings ------------------------------ */

def('pd_mult_s', 'PD macro multiplier for the credit run', 'Credit settings', 'x', min(num(10), max(zero, mul(P('pd_mult'), add(one, S('pdf'))))), 'The PD macro multiplier parameter scaled by the scenario change in PDs. Held between 0 and 10, the same limits as the parameter.');
def('cof_shift_s', 'Cost of funds change for the credit run', 'Credit settings', 'pct2', min(one, max(num(-1), add(P('cof_shift'), S('cofd')))), 'The cost of funds change parameter plus the scenario change. Held between minus 100% and plus 100%.');

export const STRESS_BY_KEY: Record<string, StressDef> = Object.fromEntries(STRESS.map((d) => [d.key, d]));

/** Input lines replaced by the stress, in input order, with the calc that replaces them. */
export const STRESSED_FIELDS: { field: string; calc: string }[] = STRESS.filter((d) => d.field).map((d) => ({ field: d.field as string, calc: d.key }));

/** The one strict input line (blank means not reported): it moves by the change in profit if it was entered. */
export const NI_REPORTED = 'ni_reported';
