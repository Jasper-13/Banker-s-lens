import type { Company } from './types';

/**
 * FICTIONAL sample company for demonstration only. Not a real entity and not
 * real financial data. Built so the balance sheet balances and computed profit
 * matches reported profit, with a deliberately stressed story (rising finance
 * costs, FX losses, working capital build) so the red flags have something to show.
 * Amounts are in NGN millions.
 */
export function sampleCompany(): Company {
  return {
    id: 'sample_demo_foods',
    name: 'Demo Foods Plc (fictional sample)',
    sector: 'Food manufacturing',
    currency: 'NGN',
    unit: 'millions',
    notes: 'Fictional data for demonstration. Delete this company once you have entered a real one.',
    years: [2022, 2023, 2024, 2025],
    data: {
      '2022': {
        revenue: 48000, cogs: 33600, opex: 7200, other_op_income: 400, da: 1900,
        finance_costs: 1500, finance_income: 200, other_non_op: 0, tax: 1890, ni_reported: 4410,
        cash: 2500, receivables: 6000, inventory: 8500, other_ca: 1200, ppe: 20000, intangibles: 800, other_nca: 1500,
        payables: 7800, st_debt: 5500, other_cl: 1900, lt_debt: 9000, other_ncl: 2300, equity: 14000, retained: 9200,
        cfo: 6200, capex: 3800, dividends: 1000, principal_repaid: 2800, interest_in_cfo: 1500,
      },
      '2023': {
        revenue: 61500, cogs: 44300, opex: 9000, other_op_income: 500, da: 2300,
        finance_costs: 2600, finance_income: 250, other_non_op: -900, tax: 1635, ni_reported: 3815,
        cash: 3100, receivables: 8800, inventory: 12500, other_ca: 1500, ppe: 24500, intangibles: 800, other_nca: 1600,
        payables: 11200, st_debt: 9500, other_cl: 2600, lt_debt: 9985, other_ncl: 2900, equity: 16615, retained: 11815,
        cfo: 4900, capex: 6500, dividends: 1200, principal_repaid: 3200, interest_in_cfo: 2600,
      },
      '2024': {
        revenue: 84000, cogs: 63000, opex: 12600, other_op_income: 700, da: 2900,
        finance_costs: 5300, finance_income: 300, other_non_op: -2400, tax: 510, ni_reported: 1190,
        cash: 1800, receivables: 12500, inventory: 17800, other_ca: 2000, ppe: 31000, intangibles: 800, other_nca: 1800,
        payables: 16500, st_debt: 16000, other_cl: 3300, lt_debt: 11095, other_ncl: 3600, equity: 17205, retained: 12405,
        cfo: 3100, capex: 9700, dividends: 600, principal_repaid: 4200, interest_in_cfo: 5300,
      },
      '2025': {
        revenue: 98500, cogs: 74900, opex: 14800, other_op_income: 600, da: 3400,
        finance_costs: 7100, finance_income: 350, other_non_op: 300, tax: 885, ni_reported: 2065,
        cash: 2400, receivables: 14600, inventory: 20500, other_ca: 2200, ppe: 36500, intangibles: 800, other_nca: 2000,
        payables: 19000, st_debt: 19500, other_cl: 3800, lt_debt: 13430, other_ncl: 4000, equity: 19270, retained: 14470,
        cfo: 5600, capex: 9000, dividends: 0, principal_repaid: 5100, interest_in_cfo: 7100,
      },
    },
    // Fictional proposed facility, collateral and bank context so the Credit tab has something to show.
    credit: {
      v: {
        f_type: 1, f_amount: 8000, f_funded: 8000, f_refinanced: 0, f_tenor: 5, f_amort: 1, f_rate: 0.32,
        col1_type: 5, col1_value: 9000, col2_type: 6, col2_value: 6000,
        b_sf: 400000, b_portfolio: 900000, b_existing: 25000, b_sector: 60000, tin: 1,
        q1: 3, q2: 3, q3: 4, q4: 3, q5: 2, q6: 3, q7: 2, q8: 3,
      },
      reason: '',
    },
    // Fictional market data, forecast drivers, discount rate and governance scores so the Valuation tab has something to show.
    // The price and the risk-free rate are made up. They are not market quotes.
    valuation: {
      v: {
        price: 14, shares: 2400,
        g1: 0.18, g2: 0.15, g3: 0.12, g4: 0.1, g5: 0.08,
        m1: 0.1, m2: 0.105, m3: 0.11, m4: 0.115, m5: 0.12,
        tax: 0.3, da_pct: 0.035, capex_pct: 0.055, nwc_pct: 0.16, tg: 0.07,
        rf: 0.17, erp: 0.07, beta: 1.1, csp: 0.02, kd: 0.24, wd: 0.4,
        gv1: 3, gv2: 4, gv3: 2, gv4: 3,
      },
      text: {
        px_source: 'Fictional demo value, not a market quote', px_asof: '2026-11-12',
        rf_source: 'Fictional demo value, not a market quote', rf_asof: '2026-11-12',
      },
    },
  };
}

type Row = Record<string, number>;

/** Profit follows from the lines above it, and one balance sheet line is solved so that assets equal liabilities plus equity. */
function peerYear(r: Row, equity: number, plug: 'cash' | 'lt_debt'): Row {
  const ebit = r.revenue - r.cogs - r.opex + r.other_op_income;
  const ni = ebit - r.finance_costs + r.finance_income - r.tax;
  const row: Row = { ...r, other_non_op: 0, ni_reported: ni, equity, retained: equity - 3000 };
  const others = ['receivables', 'inventory', 'other_ca', 'ppe', 'intangibles', 'other_nca', 'payables', 'st_debt', 'other_cl', 'other_ncl'];
  const sum = (keys: string[]) => keys.reduce((a, k) => a + (row[k] ?? 0), 0);
  const assetsNoCash = sum(['receivables', 'inventory', 'other_ca', 'ppe', 'intangibles', 'other_nca']);
  const liabNoDebt = sum(['payables', 'st_debt', 'other_cl', 'other_ncl']);
  void others;
  if (plug === 'cash') row.cash = equity + liabNoDebt + row.lt_debt - assetsNoCash;
  else row.lt_debt = assetsNoCash + row.cash - equity - liabNoDebt;
  return row;
}

function peer(id: string, name: string, sector: string, eq0: number, plug: 'cash' | 'lt_debt', rows: Row[], valuation: Company['valuation']): Company {
  const years = [2022, 2023, 2024, 2025];
  const data: Record<string, Row> = {};
  let equity = eq0;
  rows.forEach((r, i) => {
    if (i > 0) equity += r.revenue - r.cogs - r.opex + r.other_op_income - r.finance_costs + r.finance_income - r.tax - (rows[i].dividends ?? 0);
    data[String(years[i])] = peerYear(r, equity, plug);
  });
  return { id, name, sector, currency: 'NGN', unit: 'millions', notes: 'Fictional data for demonstration. Delete this company once you have entered real ones.', years, data, valuation };
}

/**
 * Two more FICTIONAL companies so the Screener has something to rank next to the sample: a strong cash generator and a thin
 * margin, heavily indebted retailer. They balance by construction and are not meant to reconcile to a cash flow statement.
 */
export function samplePeers(): Company[] {
  const north = peer(
    'sample_northern_cement', 'Northern Cement Plc (fictional peer)', 'Building materials', 84000, 'cash',
    [
      { revenue: 120000, cogs: 78000, opex: 14000, other_op_income: 500, da: 8000, finance_costs: 3000, finance_income: 800, tax: 7500, receivables: 9000, inventory: 14000, other_ca: 3000, ppe: 90000, intangibles: 2000, other_nca: 4000, payables: 12000, st_debt: 6000, other_cl: 4000, lt_debt: 30000, other_ncl: 6000, cfo: 30000, capex: 14000, dividends: 8000, principal_repaid: 5000, interest_in_cfo: 3000 },
      { revenue: 140000, cogs: 90000, opex: 16000, other_op_income: 600, da: 8500, finance_costs: 2800, finance_income: 1000, tax: 9500, receivables: 10500, inventory: 15500, other_ca: 3200, ppe: 96000, intangibles: 2000, other_nca: 4200, payables: 13500, st_debt: 5000, other_cl: 4500, lt_debt: 24000, other_ncl: 6200, cfo: 40000, capex: 15000, dividends: 10000, principal_repaid: 6000, interest_in_cfo: 2800 },
      { revenue: 165000, cogs: 104000, opex: 18500, other_op_income: 700, da: 9200, finance_costs: 2300, finance_income: 1500, tax: 12000, receivables: 12500, inventory: 17000, other_ca: 3500, ppe: 105000, intangibles: 2000, other_nca: 4500, payables: 15500, st_debt: 4000, other_cl: 5000, lt_debt: 18000, other_ncl: 6500, cfo: 50000, capex: 18000, dividends: 14000, principal_repaid: 6000, interest_in_cfo: 2300 },
      { revenue: 190000, cogs: 118000, opex: 21000, other_op_income: 800, da: 9800, finance_costs: 1900, finance_income: 2200, tax: 15000, receivables: 14000, inventory: 18500, other_ca: 3800, ppe: 116000, intangibles: 2000, other_nca: 5000, payables: 17500, st_debt: 3000, other_cl: 5500, lt_debt: 12000, other_ncl: 7000, cfo: 60000, capex: 20000, dividends: 18000, principal_repaid: 6000, interest_in_cfo: 1900 },
    ],
    {
      v: { price: 62, shares: 1900, rf: 0.17, gv1: 4, gv2: 4, gv3: 4, gv4: 5 },
      text: { px_source: 'Fictional demo value, not a market quote', px_asof: '2026-11-12', rf_source: 'Fictional demo value, not a market quote', rf_asof: '2026-11-12' },
    },
  );
  const coastal = peer(
    'sample_coastal_retail', 'Coastal Retail Plc (fictional peer)', 'Retail', 1400, 'lt_debt',
    [
      { revenue: 70000, cogs: 56000, opex: 11500, other_op_income: 300, da: 2200, finance_costs: 2500, finance_income: 100, tax: 150, cash: 1500, receivables: 2500, inventory: 9000, other_ca: 1000, ppe: 14000, intangibles: 500, other_nca: 600, payables: 9500, st_debt: 8000, other_cl: 2000, other_ncl: 1200, cfo: 1800, capex: 2500, dividends: 0, principal_repaid: 1500, interest_in_cfo: 0 },
      { revenue: 76000, cogs: 61000, opex: 12500, other_op_income: 300, da: 2400, finance_costs: 3300, finance_income: 100, tax: 100, cash: 1000, receivables: 2800, inventory: 10500, other_ca: 1100, ppe: 15000, intangibles: 500, other_nca: 600, payables: 10500, st_debt: 9500, other_cl: 2300, other_ncl: 1300, cfo: 900, capex: 1800, dividends: 0, principal_repaid: 1000, interest_in_cfo: 0 },
      { revenue: 80000, cogs: 64000, opex: 13200, other_op_income: 300, da: 2500, finance_costs: 3500, finance_income: 80, tax: 80, cash: 800, receivables: 3000, inventory: 11000, other_ca: 1100, ppe: 15500, intangibles: 500, other_nca: 600, payables: 10800, st_debt: 10000, other_cl: 2300, other_ncl: 1300, cfo: 1400, capex: 1600, dividends: 0, principal_repaid: 1200, interest_in_cfo: 0 },
      { revenue: 83000, cogs: 66400, opex: 13500, other_op_income: 300, da: 2600, finance_costs: 3600, finance_income: 80, tax: 80, cash: 800, receivables: 3100, inventory: 11500, other_ca: 1100, ppe: 16500, intangibles: 500, other_nca: 600, payables: 11000, st_debt: 10500, other_cl: 2400, other_ncl: 1400, cfo: 1200, capex: 1700, dividends: 0, principal_repaid: 1300, interest_in_cfo: 0 },
    ],
    {
      v: { price: 3.2, shares: 4200, gv1: 2, gv2: 3, gv3: 2, gv4: 2 },
      text: { px_source: 'Fictional demo value, not a market quote', px_asof: '2026-11-12' },
    },
  );
  return [north, coastal];
}
