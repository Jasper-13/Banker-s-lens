import { abs, add, avgF, avgM, divp, f, fp, fs, m, mp, mul, n, pos, sub } from './expr';
import type { MetricDef } from './types';

/**
 * Metric definitions. ORDER MATTERS: a metric may only reference metrics
 * defined above it (checked by the test suite). Every ratio uses divp, so a
 * non-positive denominator shows n.m. rather than a misleading number.
 *
 * To add a metric: append here, give it a group, a format and a plain-language
 * description. It then appears on screen, in the Excel Analysis sheet (as a
 * live formula) and on the Definitions sheet automatically.
 */
export const GROUPS = [
  'Income statement',
  'Balance sheet',
  'Growth',
  'Profitability',
  'Liquidity',
  'Leverage and coverage',
  'Cash flow quality',
  'Working capital',
  'Distress score (Altman Z)',
  'Data checks',
  'Returns and reinvestment',
] as const;

const DAYS = n(365);

export const METRICS: MetricDef[] = [
  /* ---------------------------- Income statement ---------------------------- */
  { key: 'gross_profit', label: 'Gross profit', group: 'Income statement', fmt: 'money', expr: sub(fs('revenue'), f('cogs')), desc: 'Revenue less cost of sales. n.m. when revenue is blank (a year with no revenue entered), so a part-filled year never produces made-up profit figures. Type 0 for a genuine zero.' },
  { key: 'ebit', label: 'EBIT (operating profit)', group: 'Income statement', fmt: 'money', expr: add(sub(m('gross_profit'), f('opex')), f('other_op_income')), desc: 'Gross profit less operating expenses plus other operating income.' },
  { key: 'ebitda', label: 'EBITDA', group: 'Income statement', fmt: 'money', expr: add(m('ebit'), f('da')), desc: 'EBIT plus depreciation and amortisation. A proxy for operating cash earnings.' },
  { key: 'pbt', label: 'Profit before tax', group: 'Income statement', fmt: 'money', expr: add(sub(m('ebit'), f('finance_costs')), f('finance_income'), f('other_non_op')), desc: 'EBIT less finance costs plus finance income and other non-operating items.' },
  { key: 'net_income', label: 'Profit after tax', group: 'Income statement', fmt: 'money', expr: sub(m('pbt'), f('tax')), desc: 'Profit before tax less income tax.' },

  /* ------------------------------ Balance sheet ----------------------------- */
  { key: 'total_current_assets', label: 'Total current assets', group: 'Balance sheet', fmt: 'money', expr: add(f('cash'), f('receivables'), f('inventory'), f('other_ca')), desc: 'Cash, receivables, inventories and other current assets.' },
  { key: 'total_assets', label: 'Total assets', group: 'Balance sheet', fmt: 'money', expr: add(m('total_current_assets'), f('ppe'), f('intangibles'), f('other_nca')), desc: 'Current assets plus property, intangibles and other non-current assets.' },
  { key: 'total_current_liabilities', label: 'Total current liabilities', group: 'Balance sheet', fmt: 'money', expr: add(f('payables'), f('st_debt'), f('other_cl')), desc: 'Payables, short-term borrowings and other current liabilities.' },
  { key: 'total_liabilities', label: 'Total liabilities', group: 'Balance sheet', fmt: 'money', expr: add(m('total_current_liabilities'), f('lt_debt'), f('other_ncl')), desc: 'Current liabilities plus long-term borrowings and other non-current liabilities.' },
  { key: 'total_debt', label: 'Total borrowings', group: 'Balance sheet', fmt: 'money', expr: add(f('st_debt'), f('lt_debt')), desc: 'Short-term plus long-term borrowings.' },
  { key: 'net_debt', label: 'Net debt', group: 'Balance sheet', fmt: 'money', expr: sub(m('total_debt'), f('cash')), desc: 'Borrowings less cash. Negative means net cash, shown as "Net cash".' },
  { key: 'working_capital', label: 'Working capital', group: 'Balance sheet', fmt: 'money', expr: sub(m('total_current_assets'), m('total_current_liabilities')), desc: 'Current assets less current liabilities.' },
  { key: 'tnw', label: 'Tangible net worth', group: 'Balance sheet', fmt: 'money', expr: sub(f('equity'), f('intangibles')), desc: 'Equity less intangibles and goodwill. The cushion a lender can actually rely on.' },

  /* --------------------------------- Growth --------------------------------- */
  { key: 'revenue_growth', label: 'Revenue growth', group: 'Growth', fmt: 'pct', expr: sub(divp(fs('revenue'), fp('revenue')), n(1)), desc: 'Revenue versus prior year. Needs a positive prior-year figure and a revenue figure for this year (n.m. when this year\'s revenue is blank).' },
  { key: 'ebitda_growth', label: 'EBITDA growth', group: 'Growth', fmt: 'pct', expr: sub(divp(m('ebitda'), mp('ebitda')), n(1)), desc: 'EBITDA versus prior year. n.m. when prior-year EBITDA was not positive.' },

  /* ------------------------------ Profitability ----------------------------- */
  { key: 'gross_margin', label: 'Gross margin', group: 'Profitability', fmt: 'pct', expr: divp(m('gross_profit'), f('revenue')), desc: 'Gross profit as a share of revenue.' },
  { key: 'ebitda_margin', label: 'EBITDA margin', group: 'Profitability', fmt: 'pct', expr: divp(m('ebitda'), f('revenue')), desc: 'EBITDA as a share of revenue.' },
  { key: 'ebit_margin', label: 'EBIT margin', group: 'Profitability', fmt: 'pct', expr: divp(m('ebit'), f('revenue')), desc: 'EBIT as a share of revenue.' },
  { key: 'net_margin', label: 'Net margin', group: 'Profitability', fmt: 'pct', expr: divp(m('net_income'), f('revenue')), desc: 'Profit after tax as a share of revenue.' },
  { key: 'fin_income_share_pbt', label: 'Finance income as a share of profit before tax', group: 'Profitability', fmt: 'pct', expr: divp(f('finance_income'), pos(m('pbt'))), desc: 'Interest and other finance income over profit before tax. Above 50% means the company earns more from its deposits than from operating. n.m. when profit before tax is zero or negative.' },
  { key: 'roe', label: 'Return on equity', group: 'Profitability', fmt: 'pct', expr: divp(m('net_income'), avgF('equity')), desc: 'Profit after tax over average equity (closing equity in the first year). n.m. if equity is not positive.' },
  { key: 'roa', label: 'Return on assets', group: 'Profitability', fmt: 'pct', expr: divp(m('net_income'), avgM('total_assets')), desc: 'Profit after tax over average total assets (closing in the first year).' },
  { key: 'asset_turnover', label: 'Asset turnover', group: 'Profitability', fmt: 'x', expr: divp(f('revenue'), avgM('total_assets')), desc: 'Revenue per unit of average assets.' },

  /* -------------------------------- Liquidity ------------------------------- */
  { key: 'current_ratio', label: 'Current ratio', group: 'Liquidity', fmt: 'x', expr: divp(m('total_current_assets'), m('total_current_liabilities')), desc: 'Current assets over current liabilities. Below 1.0x means short-term obligations exceed liquid resources.' },
  { key: 'quick_ratio', label: 'Quick ratio', group: 'Liquidity', fmt: 'x', expr: divp(add(f('cash'), f('receivables')), m('total_current_liabilities')), desc: '(Cash plus receivables) over current liabilities. Strips out inventory.' },
  { key: 'related_cash_share', label: 'Cash held with related parties or non-banks', group: 'Liquidity', fmt: 'pct', expr: divp(fs('cash_related'), f('cash')), desc: 'The memo line for cash with group companies, shareholders and non-bank institutions, over cash. n.m. when the memo line is blank, so unknown is not shown as 0%.' },
  { key: 'cash_ratio_ex_related', label: 'Cash ratio excluding related-party and non-bank cash', group: 'Liquidity', fmt: 'x', expr: divp(sub(f('cash'), fs('cash_related')), m('total_current_liabilities')), desc: 'Cash less the memo line for related-party and non-bank cash, over current liabilities. n.m. when the memo line is blank.' },
  { key: 'cash_ratio', label: 'Cash ratio', group: 'Liquidity', fmt: 'x', expr: divp(f('cash'), m('total_current_liabilities')), desc: 'Cash over current liabilities.' },

  /* -------------------------- Leverage and coverage ------------------------- */
  { key: 'debt_to_equity', label: 'Borrowings to equity', group: 'Leverage and coverage', fmt: 'x', expr: divp(m('total_debt'), f('equity')), desc: 'Total borrowings over total equity. n.m. if equity is not positive.' },
  { key: 'equity_ratio', label: 'Equity to assets', group: 'Leverage and coverage', fmt: 'pct', expr: divp(f('equity'), m('total_assets')), desc: 'Share of assets funded by equity.' },
  { key: 'debt_to_ebitda', label: 'Borrowings to EBITDA', group: 'Leverage and coverage', fmt: 'x', expr: divp(m('total_debt'), m('ebitda')), desc: 'Years of EBITDA needed to repay borrowings. n.m. if EBITDA is not positive.' },
  { key: 'net_debt_to_ebitda', label: 'Net debt to EBITDA', group: 'Leverage and coverage', fmt: 'xnc', expr: divp(m('net_debt'), m('ebitda')), desc: 'The standard leverage multiple used in covenants. Negative means net cash.' },
  { key: 'interest_cover', label: 'Interest cover (EBIT)', group: 'Leverage and coverage', fmt: 'x', expr: divp(m('ebit'), f('finance_costs')), desc: 'EBIT over finance costs. n.m. when there are no finance costs.' },
  { key: 'ebitda_interest_cover', label: 'Interest cover (EBITDA)', group: 'Leverage and coverage', fmt: 'x', expr: divp(m('ebitda'), f('finance_costs')), desc: 'EBITDA over finance costs.' },
  { key: 'dscr', label: 'DSCR (EBITDA basis)', group: 'Leverage and coverage', fmt: 'x', expr: divp(m('ebitda'), add(f('finance_costs'), f('principal_repaid'))), desc: 'EBITDA over interest plus principal repaid in the year. Many banks want 1.25x or more.' },
  { key: 'cash_dscr', label: 'DSCR (cash basis)', group: 'Leverage and coverage', fmt: 'x', expr: divp(add(f('cfo'), f('interest_in_cfo')), add(f('finance_costs'), f('principal_repaid'))), desc: '(Operating cash flow plus interest paid in it) over interest plus principal. Below 1.0x means debt service was not covered by cash.' },

  /* ---------------------------- Cash flow quality --------------------------- */
  { key: 'fcf', label: 'Free cash flow', group: 'Cash flow quality', fmt: 'money', expr: sub(f('cfo'), f('capex')), desc: 'Operating cash flow less capital expenditure.' },
  { key: 'fcf_after_div', label: 'Free cash flow after dividends', group: 'Cash flow quality', fmt: 'money', expr: sub(m('fcf'), f('dividends')), desc: 'What is left after paying shareholders. Negative means dividends were funded by borrowing or cash reserves.' },
  { key: 'cfo_to_ebitda', label: 'Cash conversion (CFO / EBITDA)', group: 'Cash flow quality', fmt: 'pct', expr: divp(f('cfo'), m('ebitda')), desc: 'How much of EBITDA turned into operating cash. Persistently low values suggest earnings tied up in receivables and inventory.' },
  { key: 'cfo_to_ni', label: 'CFO / profit after tax', group: 'Cash flow quality', fmt: 'x', expr: divp(f('cfo'), m('net_income')), desc: 'Earnings quality check. Well below 1.0x means profit is not backed by cash. n.m. when profit is not positive.' },
  { key: 'fcf_margin', label: 'FCF margin', group: 'Cash flow quality', fmt: 'pct', expr: divp(m('fcf'), f('revenue')), desc: 'Free cash flow as a share of revenue.' },
  { key: 'cfo_to_debt', label: 'CFO / borrowings', group: 'Cash flow quality', fmt: 'pct', expr: divp(f('cfo'), m('total_debt')), desc: 'Share of borrowings covered by one year of operating cash flow.' },
  { key: 'capex_to_da', label: 'Capex / depreciation', group: 'Cash flow quality', fmt: 'x', expr: divp(f('capex'), f('da')), desc: 'Above 1.0x the company is growing its asset base; persistently below 1.0x it may be under-investing.' },

  /* ----------------------------- Working capital ---------------------------- */
  { key: 'dso', label: 'Receivable days', group: 'Working capital', fmt: 'days', expr: mul(divp(avgF('receivables'), f('revenue')), DAYS), desc: 'Average receivables over revenue times 365.' },
  { key: 'dio', label: 'Inventory days', group: 'Working capital', fmt: 'days', expr: mul(divp(avgF('inventory'), f('cogs')), DAYS), desc: 'Average inventory over cost of sales times 365.' },
  { key: 'dpo', label: 'Payable days', group: 'Working capital', fmt: 'days', expr: mul(divp(avgF('payables'), f('cogs')), DAYS), desc: 'Average payables over cost of sales times 365.' },
  { key: 'ccc', label: 'Cash conversion cycle (days)', group: 'Working capital', fmt: 'days', expr: sub(add(m('dso'), m('dio')), m('dpo')), desc: 'Receivable days plus inventory days less payable days. How long cash is tied up in the operating cycle.' },

  /* --------------------------- Distress score (Altman) ---------------------- */
  { key: 'z_x1', label: 'Z: working capital / assets', group: 'Distress score (Altman Z)', fmt: 'score', expr: divp(m('working_capital'), m('total_assets')), desc: 'Component X1 of the Altman Z double-prime score. n.m. if assets are not positive.' },
  { key: 'z_x2', label: 'Z: retained earnings / assets', group: 'Distress score (Altman Z)', fmt: 'score', expr: divp(f('retained'), m('total_assets')), desc: 'Component X2.' },
  { key: 'z_x3', label: 'Z: EBIT / assets', group: 'Distress score (Altman Z)', fmt: 'score', expr: divp(m('ebit'), m('total_assets')), desc: 'Component X3.' },
  { key: 'z_x4', label: 'Z: equity / liabilities', group: 'Distress score (Altman Z)', fmt: 'score', expr: divp(f('equity'), m('total_liabilities')), desc: 'Component X4, using book equity.' },
  { key: 'altman_z', label: "Altman Z'' score", group: 'Distress score (Altman Z)', fmt: 'score', expr: add(mul(n(6.56), m('z_x1')), mul(n(3.26), m('z_x2')), mul(n(6.72), m('z_x3')), mul(n(1.05), m('z_x4'))), desc: "Z'' = 6.56 X1 + 3.26 X2 + 6.72 X3 + 1.05 X4. Above 2.6 safe, 1.1 to 2.6 grey zone, below 1.1 distress. Built for non-manufacturers and emerging markets, but it is a screen, not a verdict." },

  /* -------------------------------- Data checks ----------------------------- */
  { key: 'balance_gap', label: 'Balance sheet gap (assets less liabilities and equity)', group: 'Data checks', fmt: 'money', expr: sub(m('total_assets'), m('total_liabilities'), f('equity')), desc: 'Should be zero. A gap means a line item is missing or mistyped.' },
  { key: 'balance_gap_pct', label: 'Balance sheet gap as % of assets', group: 'Data checks', fmt: 'pct', expr: divp(abs(m('balance_gap')), m('total_assets')), desc: 'Absolute gap over total assets.' },
  { key: 'ni_gap_pct', label: 'Profit mismatch as % of revenue', group: 'Data checks', fmt: 'pct', expr: divp(abs(sub(m('net_income'), fs('ni_reported'))), f('revenue')), desc: 'Absolute difference between computed and reported profit after tax, over revenue. Only shown when reported profit is entered.' },

  /* ---------------------- Returns and reinvestment (Phase 5) ---------------------- */
  { key: 'op_nwc', label: 'Operating working capital', group: 'Returns and reinvestment', fmt: 'money', expr: sub(add(f('receivables'), f('inventory')), f('payables')), desc: 'Receivables plus inventories less payables. The cash the operating cycle ties up. Can be negative for a business paid before it pays.' },
  { key: 'invested_capital', label: 'Invested capital', group: 'Returns and reinvestment', fmt: 'money', expr: add(f('equity'), m('net_debt')), desc: 'Equity plus net debt: what shareholders and lenders have put into the business, net of cash.' },
  { key: 'roic_pre', label: 'Return on invested capital, before tax', group: 'Returns and reinvestment', fmt: 'pct', expr: divp(m('ebit'), avgM('invested_capital')), desc: 'EBIT over average invested capital (closing in the first year). n.m. if invested capital is not positive. The after tax version is on the Valuation tab, where you set the tax rate.' },
  { key: 'effective_tax', label: 'Effective tax rate', group: 'Returns and reinvestment', fmt: 'pct', expr: divp(f('tax'), m('pbt')), desc: 'Income tax over profit before tax. n.m. when profit before tax is not positive.' },
  { key: 'capex_pct_rev', label: 'Capex as % of revenue', group: 'Returns and reinvestment', fmt: 'pct', expr: divp(f('capex'), f('revenue')), desc: 'Capital expenditure over revenue.' },
  { key: 'da_pct_rev', label: 'Depreciation as % of revenue', group: 'Returns and reinvestment', fmt: 'pct', expr: divp(f('da'), f('revenue')), desc: 'Depreciation and amortisation over revenue.' },
  { key: 'nwc_pct_rev', label: 'Operating working capital as % of revenue', group: 'Returns and reinvestment', fmt: 'pct', expr: divp(m('op_nwc'), f('revenue')), desc: 'Operating working capital over revenue.' },
  { key: 'implied_kd', label: 'Implied cost of borrowings', group: 'Returns and reinvestment', fmt: 'pct', expr: divp(f('finance_costs'), avgM('total_debt')), desc: 'Finance costs over average borrowings (closing in the first year). A rough guide to what the company pays on its debt. It includes any interest on leases or other items booked in finance costs.' },
  { key: 'fcf_ai', label: 'Free cash flow after interest', group: 'Returns and reinvestment', fmt: 'money', expr: sub(m('fcf'), pos(sub(f('finance_costs'), f('interest_in_cfo')))), desc: 'Operating cash flow less capex, less any interest the statements show outside operating cash flow (finance costs less interest paid inside operating cash flow, never below zero). This is the cash left for shareholders before repaying debt. It assumes cash interest equals finance costs.' },
  { key: 'fcf_ai_margin', label: 'Free cash flow after interest, % of revenue', group: 'Returns and reinvestment', fmt: 'pct', expr: divp(m('fcf_ai'), f('revenue')), desc: 'Free cash flow after interest over revenue.' },
  { key: 'accruals', label: 'Accruals ratio', group: 'Returns and reinvestment', fmt: 'pct', expr: divp(sub(m('net_income'), f('cfo')), avgM('total_assets')), desc: 'Profit after tax less operating cash flow, over average total assets (closing in the first year). Lower is better. Persistently high positive values mean profit is not turning into cash.' },
];

export const METRIC_BY_KEY: Record<string, MetricDef> = Object.fromEntries(METRICS.map((x) => [x.key, x]));
