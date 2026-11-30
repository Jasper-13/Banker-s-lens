export type PhaseStatus = 'done' | 'next' | 'planned';

export interface Phase {
  id: number;
  title: string;
  status: PhaseStatus;
  items: string[];
}

/** Single source for the in-app Roadmap tab. Keep in sync with README.md and docs/HANDOFF.md. */
export const ROADMAP: Phase[] = [
  {
    id: 1,
    title: 'Foundation, intake and financial analysis',
    status: 'done',
    items: [
      'Company records saved in the browser, with a fictional sample',
      'Entry grid by year (typed, or pasted straight from Excel)',
      'About 60 ratios: profitability, liquidity, leverage, coverage, cash flow quality, working capital, returns and reinvestment',
      "Altman Z'' distress score and 18 red-flag rules with data-quality checks",
      'Excel export with live formulas, fill-in Excel template and re-import, CSV, JSON backup',
    ],
  },
  {
    id: 2,
    title: 'Credit risk module',
    status: 'done',
    items: [
      'Quantitative scorecard (9 factors) and qualitative scoring (8 factors with rubrics), combined into a grade from 1 to 10',
      'PD by grade, LGD from collateral, EAD, expected loss and a 10-year ECL schedule with IFRS 9 staging',
      'Risk-based minimum rate and RAROC, pro-forma leverage, cover and DSCR, suggested covenants with headroom',
      'CBN checks: single obligor limit, sector trigger, TIN, loan classification, prudential provision and regulatory risk reserve',
      'Every parameter editable, with its source and date. Excel Credit and Credit parameters sheets with live formulas',
    ],
  },
  {
    id: 3,
    title: 'Macro engine and scenarios',
    status: 'done',
    items: [
      'Macro tab: MPR, inflation, naira official and parallel rates, T-bill and FGN yields, reserves, Fed funds, US 10-year, dollar index, Brent, gold, wheat. Every value has a source and date, and a value you enter beats a fetched one',
      'Live fetch through a Netlify Function where a free source exists (FRED, exchange rate). CBN and NBS numbers are entered by hand',
      'Base, downside and upside scenarios stress the latest year: naira on imports, exports and foreign debt, rates on floating debt, volume, prices, local inflation, with the balance sheet kept in balance',
      'Each scenario re-runs the ratios and the full credit assessment (PD, ECL, stage, minimum rate, RAROC, limits), and can link the cost of funds to MPR or the T-bill yield',
      'Excel gets Macro, Scenarios and Scenario credit sheets with live formulas, checked against the app by the parity script',
    ],
  },
  {
    id: 4,
    title: 'Fixed income',
    status: 'done',
    items: [
      'Bond and Treasury bill pricing from a yield or a price: clean and dirty price, accrued interest on five day count conventions, yield solver',
      'Macaulay and modified duration, convexity, DV01 and a price sensitivity table, with the money value of a position',
      'T-bills quoted by discount rate, price or true yield, with the effective annual yield. FGN bonds, Eurobonds and corporate bonds share one bond calculator',
      'Spread to a sovereign curve you type in with its source and date. Excel workbook per instrument with live formulas, checked against the app by the parity script',
    ],
  },
  {
    id: 5,
    title: 'Valuation and gem screener',
    status: 'done',
    items: [
      'DCF with five editable forecast years, a discount rate built from a risk-free rate you can read off your own curve, a terminal value and sanity checks, with a sensitivity grid',
      'Free cash flow after interest, free cash flow yield, return on invested capital against the discount rate, and market multiples. Market data is typed in with its source and date',
      'A cash flow screen that ranks every company you have entered, with gates, weights and bands you can edit and the reasons shown for every score',
      'Import several Excel files at once, a Screener workbook with live scoring, and a Valuation sheet with live formulas in every company workbook, checked against the app by the parity script',
    ],
  },
  {
    id: 6,
    title: 'Memos, statement extraction and polish',
    status: 'next',
    items: [
      'Upload PDF statements and extract figures with Claude via a Netlify Function, every number confirmed by you (written, not yet tried on a real PDF)',
      'Credit and investment memos to Word and PDF, now with a cover page and sign-off, a version number, a change log of inputs and charts as pictures (checked in LibreOffice and the browser, not yet opened in Word)',
      'Optional cloud sync if you want the same data on several devices',
    ],
  },
  {
    id: 7,
    title: 'Business or Treasury bills: investment appraisal',
    status: 'next',
    items: [
      'Business or T-bills tab: IRR, MIRR, NPV, payback, profitability index and a rolling Treasury bill benchmark with tax and inflation (built 25 November 2026, tested, not yet used on real data)',
      'Investment memo section: return against Treasury bills (built, appears when cash flows are entered)',
      'Equity view (price paid, dividends, sale value from a typed value, a multiple or the DCF) and project view (the Valuation tab discount rate or cost of equity as the required return), both feeding the same cash flow table',
      'Lender view in the credit memo: the proposed rate, expected loss and minimum rate set beside the Treasury bill yield, with no new pricing maths',
      'Tested on a real company (Meyer Plc, 27 and 28 November 2026): part-filled years show n.m. instead of made-up figures, the rating uses the latest year with revenue, a year can be marked as an interim (months in the period, annualised everywhere), and new flags cover cash held with related parties and earnings that depend on interest income',
      'Not built: a live auction rate fetch, cloud sync, seasonal adjustment for interim years',
    ],
  },
];
