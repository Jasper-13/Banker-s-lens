# BankerLens

A personal decision-support web app for a banker. You enter or import a company's financial statements and it produces ratios, cash flow quality checks, a distress score and red flags. From Phase 2 it also rates a proposed loan: internal grade, probability of default, loss given default, expected credit loss, IFRS 9 stage, pricing, covenants and CBN checks. Every number can be exported to Excel as a live formula.

The long-term goal is a full workbench: company credit analysis, Nigeria and CBN context, global conditions, bond pricing, and a cash-flow based screener for strong investments. It is being built one phase at a time. This file shows where the work stands.

## Status

| Phase | Scope | State |
|---|---|---|
| 1 | Foundation, intake, financial analysis, Excel export and import | **Done and verified** |
| 2 | Credit risk: scorecard, PD, LGD, EAD, expected loss, IFRS 9, pricing, covenants, CBN checks | **Done and verified** |
| 3 | Macro engine and scenarios (domestic and global) | **Done and verified** |
| 4 | Fixed income: bond and T-bill pricing, duration, convexity | **Done and verified** |
| 5 | Valuation (DCF) and the cash flow screener | **Done and verified** |
| 6 | PDF statement extraction with Claude, memos to Word and PDF, optional sync | **Mostly built, not yet tried on real data.** PDF extraction, the credit memo and the investment memo are written, with a cover page, sign-off, version number, change log of inputs and charts. Optional sync is not started. |
| 7 | Business or Treasury bills: IRR, NPV, MIRR, payback and a Treasury bill benchmark | **Built, tested and checked in a browser; not yet used on real data.** Includes the equity view, the project view and the lender view in the credit memo. See the note on `dist/` under "What was and was not checked". |

If you are an AI picking this project up, read `docs/HANDOFF.md` first. It has the decisions made, the rules of the codebase, the traps already found and the plan for Phase 6.

## What Phase 1 does

- Keeps any number of companies, saved in the browser. A fictional sample company is included so you can see everything working.
- Entry grid by year with 29 line items. Type, or paste a block straight from Excel.
- 63 metrics across profitability, liquidity, leverage, coverage (including two DSCR versions), cash flow quality, working capital, the Altman Z'' distress score and (from Phase 5) returns and reinvestment.
- 18 red-flag rules, including data checks that catch a balance sheet that does not balance or profit that does not match the reported figure.
- Charts for revenue and profit, margins, leverage and cash generation. Light and dark mode.
- Exports: Excel workbook with live formulas, CSV of inputs and results, and a JSON backup of everything.
- Imports: a fill-in Excel template (download it from the sidebar) and the JSON backup.

## What Phase 2 adds: the Credit tab

You describe a proposed facility and score the borrower. The app does the rest and shows its working.

- **Rating.** A quantitative scorecard of 9 factors from the latest year (leverage, equity cushion, interest cover, DSCR, liquidity, margin, return on equity, cash conversion, Altman Z'') plus 8 qualitative factors you score 1 to 5 with a rubric beside each. They combine (70 / 30 by default) into a grade from 1 to 9, with analyst override in notches and a written reason. Grade 10 is default (90 or more days past due, or flagged).
- **Loss.** Probability of default by grade, exposure at default from drawn plus conversion factor times undrawn, loss given default from up to four collateral items after haircut, recovery cost and time to realise. Expected loss and a 10-year ECL schedule, bullet or amortising.
- **IFRS 9.** Stage 1, 2 or 3 from days past due, downgrade since origination and absolute grade. Stage 1 uses 12-month ECL, Stages 2 and 3 use lifetime.
- **Pricing.** Minimum rate (cost of funds, expected loss, operating cost and capital charge against a target return) and RAROC at the proposed rate.
- **Pro-forma and covenants.** Net debt to EBITDA, interest cover and DSCR before and after the facility, tested against policy limits, with suggested covenants and how far earnings can fall before breach. A covenant that is breached on day one is called out.
- **CBN checks.** Single obligor limit, large exposure, sector concentration trigger, TIN, loan classification, prudential provision, and the regulatory risk reserve transfer where the prudential provision exceeds the IFRS 9 charge.
- **Parameters.** Every table and threshold is editable on the Parameters tab. Each one shows its basis (CBN rule, IFRS 9 rule, or illustrative analyst assumption), its source and its date. Edits are marked and can be reset.
- **Excel.** The workbook gains a **Credit** sheet (inputs in blue, every result a live formula with the plain-words method beside it) and a **Credit parameters** sheet. Change a parameter in Excel and the whole assessment recalculates. Credit inputs also come back in when you re-import the workbook.

## What Phase 3 adds: the Macro and Scenarios tabs

**Macro tab.** Thirteen indicators: MPR, headline inflation, naira official and parallel rates, 364-day T-bill and FGN bond yields, external reserves, US federal funds rate, US 10-year yield, a broad dollar index, Brent, gold and wheat.

- Nothing is pre-filled. You enter a value with its source and as-of date, or press **Fetch live data** for the ones that have a free source (FRED series for the US rates, dollar index and Brent, plus an exchange rate service for the naira). CBN, NBS, DMO and FMDQ have no free data feed, so those are always typed in.
- A value you enter always beats a fetched one, and the screen and the Excel file both say which is in use. A value with no source or no date is flagged, and an old value is flagged as stale.
- **Cost of funds link.** Turn it on in Credit, Parameters, Macro links. The cost of funds then follows the MPR or the T-bill yield plus a spread you set. It is off by default, so nothing from Phase 2 changes until you turn it on.

**Scenarios tab.** Base, downside and upside cases applied to the latest year of the company.

- Enter how exposed the company is: share of costs and revenue that moves with the dollar, share of debt in foreign currency, share of debt on floating rates. Blank counts as 0%.
- Edit the shocks for each scenario: naira move, interest rates, sales volume, selling prices, local cost inflation, change in PDs and change in the bank's cost of funds. The starting sizes are illustrative, not forecasts.
- The app builds the stressed figures (the balance sheet still balances), then re-runs every ratio and the whole credit assessment. The results table shows base, downside and upside side by side with the change against Base: EBITDA, cash, leverage, cover, DSCR, grade, PD, IFRS 9 stage and ECL, minimum rate, RAROC, pro-forma leverage and the number of policy and CBN checks failed.
- **Excel.** The workbook gains **Macro**, **Scenarios** and **Scenario credit** sheets. Shocks link to the Credit parameters sheet, the exposure inputs are blue cells that come back in when you re-import, and everything else is a live formula.

## What Phase 4 adds: the Fixed income tab

A bond and Treasury bill calculator that works without a company. Instruments are saved in the browser and in the JSON backup.

- **Bonds.** FGN bonds, Eurobonds, corporate bonds and other bullet bonds share one calculator. Enter the dates, coupon, coupons per year and day count (30/360, Actual/Actual, Actual/360, Actual/365 or 30E/360), then a yield, a clean price or a dirty price. The app gives the other two, accrued interest, current yield, effective annual yield, Macaulay and modified duration, convexity and DV01, plus the money value of the position if you enter a face amount. Switching the quote kind keeps the same instrument.
- **Price sensitivity.** A table of the exact price at eight yield shifts against the estimate from duration alone and from duration with convexity.
- **Treasury bills.** Quote by discount rate, price or true yield. The app shows all three, the effective annual yield, duration, convexity and DV01. The year basis (365 or 360) is yours to set.
- **Spread to a curve.** Type in a sovereign curve (the FGN curve, US Treasuries) with its source and as-of date. Nothing is pre-filled. The spread is the instrument yield less the curve yield at its remaining life, blank outside the curve. A curve with no source or date, or an old one, is flagged.
- **Examples.** Load examples adds three fictional instruments and a fictional curve so you can see every figure. They are not market quotes.
- **Excel.** Each instrument downloads as its own workbook. Dates, rates and the quote are blue cells. Accrued days and coupon dates use Excel's own coupon functions, the cash flow sheet discounts every cash flow, and price, duration, convexity, DV01, the sensitivity table and the spread are live formulas. For a price quote the app writes the solved yield into the sheet with a check cell, because Excel has no plain formula for it (use Goal Seek after changing inputs). Formulas are explained in `docs/FIXED_INCOME.md`.

## What Phase 5 adds: the Valuation and Screener tabs

**Valuation tab (per company).** A discounted cash flow you build yourself, with nothing filled in for you.

- **Inputs.** Share price and shares in issue, five years of revenue growth and EBIT margin, tax, depreciation, capex and working capital percentages, terminal growth, other claims and non-operating assets, and four governance and management scores. Every input starts blank, and a figure that needs a blank input shows n.m. instead of a made-up number. **Fill blanks from history** writes starting points from the company's own past, which you then review. It never sets terminal growth or any market input.
- **Discount rate.** Type one in, or build it from a risk-free rate, equity risk premium, beta, company premium, cost of borrowing and capital mix. The risk-free rate can be read off a curve you typed on the Fixed income tab, and the app records the curve, the tenor and its date beside it. Market inputs carry a source and an as-of date, and a missing or old one is flagged.
- **Results.** Forecast free cash flow to the firm, terminal value, enterprise value, equity value, value per share, and the DCF against market value. The implied exit multiple, the share of value that sits in the terminal value, and five sanity checks (discount rate above growth, growth at or below the risk-free rate, terminal value share, capex against depreciation, positive equity value). Two sensitivity grids (equity value and value per share) over discount rate and terminal growth.
- **Return on capital and market measures.** After tax ROIC against the discount rate, free cash flow yield (latest year and three year average, after interest), price to earnings, price to book, enterprise value to EBITDA and dividend yield.
- **Excel.** Every company workbook gains a **Valuation** sheet. Inputs are blue cells that come back in when you re-import. The DCF, the grids, the checks and the screen score are live formulas.

**Screener tab (all companies).** Ranks every company you have entered on cash generation, returns, balance sheet strength, value against the market and governance.

- Twelve factors, each scored from 1 to 5 on a straight line between bands you can edit, with weights (the last is the accruals ratio). Seven gates (enough years of data, free cash flow after interest positive in enough of the last three years, positive EBITDA, net debt to EBITDA, interest cover, Altman Z'', and a balancing balance sheet) with limits you can edit. Companies that pass every gate are ranked first. The rest are listed below, still with their scores. Companies with the same score share a place.
- Select a company to see why it scores as it does: what helps the score, what holds it back, failed gates, and what is missing. A score is marked **provisional** while there is no market value, no DCF comparison or an unscored governance factor.
- Import several Excel files at once (the sidebar button takes many), or **Load fictional examples** to see the ranking with two made-up companies beside the sample.
- **Exports.** Download the screen as CSV, or as an Excel workbook with one column per company. In the workbook the factor scores, gates, screen score and rank are live formulas on the weights, bands and gates on the Credit parameters sheet, so changing one in Excel re-ranks the companies.
- **A ranking aid, not advice.** It shows which companies look strongest on the numbers entered. It does not predict returns. The formulas and choices are in `docs/VALUATION.md`.

## Run it

Needs Node 20 or newer.

```bash
npm install
npm run dev        # development server
npm test           # 471 tests
npm run build      # type check and production build into dist/
npm run preview    # serve the production build locally
```

## Deploy to Netlify

The app is a static site plus one Netlify Function that fetches live macro data. There are two ways to deploy, and they differ in one thing.

1. **Drag the prebuilt `dist` folder** onto https://app.netlify.com/drop (no Node needed). Everything works except **Fetch live data**, because a dragged folder does not include the function. Macro values are then typed in by hand.
2. **Connect a Git repository in Netlify, or use the Netlify CLI.** `netlify.toml` sets the build command (`npm run build`), the publish folder (`dist`), the functions folder (`netlify/functions`) and the single-page-app redirect. This deploys the function too.

To switch on live data with option 2:

1. Get a free API key at https://fred.stlouisfed.org/docs/api/api_key.html.
2. In Netlify, open the site, then Site configuration, Environment variables, and add `FRED_API_KEY` with that key.
3. Redeploy, open the Macro tab and press **Fetch live data**.

The key lives only in Netlify and is never sent to the browser. Without it the exchange rate still fetches and the FRED series report that the key is missing. You can try the function locally with `npx netlify dev`.

The function was tested here against fixed example responses, not against the live FRED and exchange rate services (the build environment cannot reach them). Check the first live fetch by eye: each fetched value shows its source and date.

### Memos (Phase 6)

The **Memos** tab has a credit memo and an investment memo. The credit memo builds a credit memorandum from the Credit, Analysis, Scenarios and Macro tabs: request and facility, financial summary, internal rating and scorecard, repayment capacity against covenants, security and expected loss, IFRS 9, CBN and policy checks, pricing, red flags, stress scenarios, economic backdrop, and a basis of preparation. Every number is calculated by the same code as the other tabs. The only words that are not generated are the ones you type in the tab (purpose, strengths, risks, conditions, recommendation, prepared by). Nothing is written by a model, so it costs nothing and needs no key. A "Read this first" box lists what is missing (no facility entered, unscored factors, bank figures not entered, illustrative parameters, PDF figures still waiting).

The **investment memo** has the same layout and rules: summary and recommendation, financial summary, your valuation assumptions, the DCF forecast and equity bridge, two sensitivity grids (equity value and per share), return on capital and the DCF checks, the market comparison, the cash flow screen (score, place among your companies, every factor, failed gates), red flags, and a basis note that says the DCF rests on your own inputs and is not a price target.

**Cover page.** Each memo starts with a cover page: document control (version, date, financial year), a sign-off table with prepared by, reviewed by and approved by (names you type on the Memos tab, with room to sign and date by hand) and the change log of inputs, then a page break. **Record this version** on the Memos tab saves every input as it is now; the cover then lists each input that changed since the last recorded version (entered, changed from X to Y, or cleared) and the recorded versions with their notes. The log is saved with the company, in the browser and in the JSON backup, and **Clear the change log** removes it without touching any input.

**Charts.** Both memos carry charts of revenue and EBITDA, EBITDA and net margin, and net debt to EBITDA for up to the last six years, and the investment memo adds equity value by discount rate with one line for each terminal growth rate. They repeat figures the tabs already calculate. On screen and in print they are drawn as SVG; in Word they are pictures painted in the browser. If a picture cannot be made, Word gets the same figures as a table instead.

**Download Word (.docx)** writes the file in the browser. **Print or save as PDF** opens the browser print dialog; choose "Save as PDF". The Word writer is in `src/memo/` and uses no library.

### PDF reading (Phase 6, extraction)

The **Import PDF** tab sends a statement PDF to a second function, `netlify/functions/extract.ts`, which asks Claude to read the figures. Add these in Netlify (Site configuration, Environment variables), then redeploy:

| Variable | What it is |
|---|---|
| `ANTHROPIC_API_KEY` | Your Anthropic API key. Only the function sees it. |
| `EXTRACT_ACCESS_CODE` | A code you choose. The app asks for it before sending a PDF, so nobody who finds the address can spend your key. Without it the function refuses every request. |
| `ANTHROPIC_MODEL` | Optional. Overrides the default model. |

Keep the PDF under about 4 MB (Netlify allows 6 MB per request and the PDF grows by a third when sent), so save only the pages with the three statements if the report is larger. Reading can take up to a minute. The figures come back as a review table with the page and line each came from. **Nothing enters the Financials tab or any calculation until you accept it.** Figures with a warning, or ones that would replace a figure you entered, are never accepted in bulk. The balance sheet check and the profit check run on the extracted figures before you accept them. The function has only been tested against mocked replies so far.

## What Phase 7 adds: the Business or T-bills tab

The tab answers one question on figures: do the cash flows of a business return more than the same money kept in Treasury bills? It is a comparison, not advice. Bills carry almost no credit risk and a business does, so a business has to beat them by enough to pay for the risk. The application never picks that margin for you.

**Treasury bills tab.** You type the latest auction rate with its source and date, or leave it blank and the app uses the 364-day yield from the Macro tab (taken as a true yield). Choose the bill tenor (91, 182 or 364 days), whether the typed rate is a discount rate or a true yield, how much the rate moves each year, the tax on the interest and inflation. The money is rolled into a new bill whenever one matures, and the table shows the value after tax each year, the interest and tax, the value in today's money and the annual and real return. The compound annual return over the whole horizon is the **Treasury bill return**, the benchmark.

**Business cash flows tab.** (The tab has four views: Business cash flows, Equity view, Project view and Treasury bills. All but the last share one cash flow table.) Enter year 0 (the money put in, negative) and the cash back each later year, for 1 to 15 years. The button **Fill from the DCF** copies the enterprise value at market as the price paid, the five DCF free cash flows and the terminal value (added to year 5). It fills only what the Valuation tab can give and names what is missing. You get IRR (or a warning when several rates solve it, or none), IRR after inflation, MIRR, NPV at the required return, profitability index, payback and discounted payback, NPV against Treasury bills, money out against money back carried to the last year at the bill return, how far every inflow can fall before the business only matches bills, and the final-year cash flow that would exactly match bills. The required return is typed, or is the Treasury bill return plus a premium you type (blank means no premium).

**Equity view tab.** Builds the cash flows of owning shares: the price paid in year 0 (typed, or the market value of equity from the Valuation tab), a first dividend and its yearly change, the year of sale, and the sale value taken from a typed value, from a multiple of the DCF forecast EBITDA (less net debt, other claims and non-operating assets, held at their latest figures), or from the DCF equity value at that year (which equals the Valuation tab equity value when the year is 0). **Use these in the cash flow table** copies the result into the same table the other views use, and the tab names anything still missing instead of guessing. Dividends are before any tax on them. A multiple or DCF sale value is for all the shares, so the tab warns if a typed price may be for a different holding.

**Project view tab.** A project's free cash flows (after tax, before interest) are typed in the same table, and the **required return** can be set to come from the Valuation tab: its discount rate (suits a project or the whole business) or its cost of equity (suits shares). This overrides a typed required return and the tab says so. If the Valuation tab has no such rate yet, the tab says that and shows no required return rather than falling back to another rate.

**Lender view (credit memo).** In section 7, when a facility is entered, a table sets the pricing beside the Treasury bill yield: the bill yield (effective annual, before tax, from the typed rate or the Macro tab), the proposed rate and its gap to the bill yield, the expected loss rate and the gap after it, the minimum rate and its gap, and the cost of funds in use. It reuses the existing pricing figures and adds no pricing maths, and the sentences only describe the gaps. Without a bill rate it says so.

**Investment memo.** When cash flows are entered, the investment memo gains a section "Return against Treasury bills" and the later sections move down by one. With no cash flows the memo is unchanged.

Rules this tab keeps: it supplies no rate, tax rate, premium or inflation of its own (a blank tax or inflation is treated as 0% and the tab says so); a typed rate without a source or date, and any rate older than the Macro staleness limit (21 days), is flagged; and every sentence it writes only describes the numbers.

## Using it

1. Click **New company** (or open the sample). Set the name, sector, currency and units.
2. Open **Financials** and enter the statements. Costs and outflows go in as positive numbers. Blank counts as 0. Use **+ Earlier year** or **+ Later year** to change the range.
3. Check the bottom of the grid: the balance sheet check and the profit check should both show a tick.
4. Open **Analysis** for the key indicators, charts and the full metric table. Hover a metric name for its meaning.
5. Open **Red flags** to see what fired and in which year. Flags are prompts to look closer, not decisions.
6. Open **Credit**. On **Proposal**, enter the facility, collateral, your bank's shareholders' funds and exposures, any days past due, and score the eight qualitative factors. The summary at the top updates as you type. **Assessment** shows the working behind every figure. **Parameters** holds the editable tables.
7. Open **Scenarios** to see the base, downside and upside cases, and **Macro** to enter or fetch the indicators behind them.
8. Open **Valuation** to build a DCF. Type the share price and shares in issue, use **Fill blanks from history** for starting points, then set terminal growth and the discount rate yourself. Check the sanity checks and the sensitivity grids before trusting the result.
9. Open **Screener** to rank every company you have entered. Edit the weights, bands and gates on its Parameters tab to match what you look for.
10. Open **Fixed income** to price a bond or a Treasury bill. It does not need a company.
11. **Download Excel** for the live-formula workbook, or use the CSV buttons. **Backup all** saves companies (with their valuation inputs), your edited parameters, the macro data and your fixed income instruments and curves together.

To bring in many years at once, download the Excel template from the sidebar, fill the blue cells, then use **Import Excel files** (you can pick several at once).

## How the numbers are produced

Every metric is defined once, as a small expression tree in `src/engine/metrics.ts`. Every credit figure is defined once in `src/credit/defs.ts` in the same way, the scenario stress rules once in `src/scenario/defs.ts`, and every valuation and screen figure once in `src/valuation/defs.ts`. The same definition is evaluated in TypeScript for the screen and rendered as an Excel formula for the export, so the two cannot drift apart. `docs/FORMULAS.md` lists every definition in plain words and is regenerated from the code with `npm run docs`.

Conventions worth knowing:

- A year with no inputs shows n.m. everywhere. Inside a year with data, a blank line counts as 0.
- A ratio shows n.m. when its denominator is zero or negative, so a meaningless number never appears. In the credit module n.m. flows through every figure that depends on it.
- Return and turnover ratios use average balances when a prior year exists.
- Credit ratios come from the latest year that has data.

## Project map

```
src/engine/    The financial analysis core. No UI code.
  fields.ts      Input line items (keys are permanent)
  expr.ts        Expression builders, TypeScript evaluator, Excel formula renderer
  metrics.ts     All metric definitions
  flags.ts       Red-flag rules and thresholds
  analyze.ts     Runs metrics and flags over a company
  sample.ts      The fictional demo company, with fictional credit inputs
src/credit/    The credit core. No UI code.
  calc.ts        Calculation expression builders, evaluator, Excel renderer
  defs.ts        Every credit calculation, in order (171 of them)
  inputs.ts      Credit inputs the analyst enters (keys are permanent)
  params.ts      Every parameter and table with basis, source and date
  run.ts         Evaluates the calculations for a company
  rubrics.ts     Scoring guidance for the qualitative factors
  describe.ts    Plain-words formulas
src/macro/     Macro indicators, value in use, live data providers, browser client. No UI code.
src/fixedincome/ Bond and bill maths, day counts, dates, curves, instruments and their stored form. No UI code.
  bond.ts        Coupon schedule, accrued, price, yield solver, duration, convexity, DV01, sensitivity
  tbill.ts       Discount, price and true yield conversions and risk for bills
  curve.ts       Benchmark curve, interpolation, checks
  instrument.ts  Instrument type, sanitising, and runInstrument (what the screen shows)
  examples.ts    The fictional examples
src/appraisal/ Business or T-bills core. No UI code. Plain TypeScript, not in the expression DSL and not written to Excel (see the handoff, rule 13).
  bills.ts       Rolling Treasury bill value: tenor, discount or yield quote, yearly drift, tax, inflation
  metrics.ts     NPV, IRR (finds every root), MIRR, payback, profitability index, cushion, required final flow
  inputs.ts      Appraisal inputs (keys are permanent), sanitising
  run.ts         Resolves the bill rate (typed, else Macro), runs the benchmark and the appraisal, words the findings, DCF fill
src/scenario/  Stress rules (defs.ts), company exposures, scenario runner, comparison list. No UI code.
src/valuation/ Valuation and screen core. No UI code.
  defs.ts        Every DCF, check, factor, gate and score calculation, in order (209 of them)
  inputs.ts      Valuation inputs (keys are permanent), sanitising, history suggestions, risk-free rate from a curve
  run.ts         Evaluates the calculations for a company, and the three year statistics
  screen.ts      Scores every company, sorts, and words the reasons
  screenSet.ts   The part of the list the Screener workbook writes as live formulas
  describe.ts    Plain-words formulas
netlify/functions/macro.ts   The Netlify Function for live macro data
src/io/        Excel export and import, CSV, JSON backup, shared sheet layouts (fixedIncomeSheets.ts writes the Phase 4 workbook, valuationSheet.ts the Valuation sheet and screenerSheet.ts the Screener workbook)
src/ui/        React components. src/ui/credit holds the Credit tab, MacroView and ScenariosView the Phase 3 tabs, FixedIncomeView the Phase 4 tab, ValuationView and ScreenerView the Phase 5 tabs
src/store/     Browser storage
tests/         Engine, credit, macro, scenario, fixed income, valuation, extraction, memo, investment memo, appraisal, import/export and chart axis tests
scripts/       genFormulas.ts, parity.sh (Excel vs engine: company, fixed income and screener), e2e.cjs (browser check)
docs/          HANDOFF.md, the generated FORMULAS.md, FIXED_INCOME.md and VALUATION.md
```

## Common changes

**Add a metric.** Append an entry to `METRICS` in `src/engine/metrics.ts` with a group, format, formula and description. It shows up on screen, in the Excel Analysis sheet and in the Definitions sheet automatically. Run `npm test` (it checks that references are valid and ordered), then `npm run docs`.

**Add or change a red flag.** Edit `FLAG_RULES` in `src/engine/flags.ts`. The Excel export picks it up and writes the threshold into an editable cell.

**Add an input line.** Add it to `FIELDS` in `src/engine/fields.ts`. Never rename or reuse an existing key. Update the sample company if the new line affects the balance check.

**Add a credit calculation.** Add a `def(...)` line in `src/credit/defs.ts`, below the calculations it uses. It appears in the Excel Credit sheet and on the Assessment tab's "Every calculation" list automatically. Show it in a panel in `src/ui/credit/Assessment.tsx` if it deserves one. Run `npm test` and `bash scripts/parity.sh`.

**Add or change a parameter.** Edit `SCALARS` or `TABLES` in `src/credit/params.ts`. Give it a basis, a source and an as-of date. A test fails if any of these is missing. Table row order is part of the Excel layout, so add rows at the end.

**Add a macro indicator.** Append an entry to `INDICATORS` in `src/macro/indicators.ts` with a permanent key, a pointer to where to look and a staleness limit. Do not give it a value. It appears on the Macro tab and in the Excel Macro sheet. To use it in a credit calculation, reference it with `K('key')` in `src/credit/defs.ts`.

**Add a scenario shock.** Add a row at the end of the `scn` table in `src/credit/params.ts`, add its key at the end of `SHOCK_KEYS`, and use it in `src/scenario/defs.ts` with `S('key')`. Rows are only ever added at the end.

**Add or change a stress rule.** Edit `src/scenario/defs.ts`, below the calcs it uses. Set `field` to make a calc replace an input line in the stressed company. Keep the balance sheet balanced: a test checks it.

**Add a day count convention.** Add it to `DayCount` and `DAY_COUNTS` in `src/fixedincome/daycount.ts` with its Excel basis code, and to `couponPeriod`. Run `npm test` and `bash scripts/parity.sh`. Excel only supports basis codes 0 to 4, so a convention outside them cannot use the Excel coupon functions.

**Add an instrument type.** Add it to `InstrumentType`, `TYPE_LABEL` and `TYPE_DEFAULTS` in `src/fixedincome/instrument.ts`. Type ids are stored in browsers and backups, so never rename one.

**Add an appraisal input.** Add it to `A_INPUTS` in `src/appraisal/inputs.ts` with a permanent key (stored in browsers and backups, never renamed), use it in `src/appraisal/run.ts`, add a row to `src/ui/AppraisalView.tsx`, and add a test in `tests/appraisal.test.ts`. It is not in Excel.

**Add a valuation input.** Add it to `V_INPUTS` in `src/valuation/inputs.ts` with a permanent key that does not clash with a calculation key (a test checks). It appears on the Valuation sheet automatically. Add it to the Inputs tab in `src/ui/ValuationView.tsx` too, so it can be edited on screen.

**Add or change a valuation or screen calculation.** Add a `def(...)` line in `src/valuation/defs.ts`, below the calculations it uses. It appears in the Valuation sheet, in the Screener workbook if it is in a screen group, and in `docs/FORMULAS.md` after `npm run docs`. Run `npm test` and `bash scripts/parity.sh`.

**Add a screen factor.** Add a row at the end of the `gem` table in `src/credit/params.ts`, a matching entry at the end of `GEM_FACTORS` and `FACTOR_VALUES` in `src/valuation/defs.ts`. A test checks that the table and the list have the same length. Existing rows are never reordered.

**Add a credit input.** Add it to `INPUT_DEFS` in `src/credit/inputs.ts` with a permanent key. It appears in the form and the Excel Credit sheet.

## Checks

```bash
npm test                      # unit tests
bash scripts/parity.sh        # LibreOffice recalculates the Excel formulas, compared to the engine
node scripts/e2e.cjs <dir>    # browser check (needs Playwright, and the app served on port 4173)
```

At the end of Phase 5 these all pass: 307 tests, 100 browser checks, and parity on every metric cell, every flag, all 171 credit calculations, the macro values in use, 900 scenario figures and all 209 valuation and screen figures per variant, across eight company variants (normal, financial edge cases, a defaulted loan, an undrawn revolver with limit breaches and edited parameters, a company with no data, a case with the macro cost of funds link on, edited shocks and macro values, a valuation with blank inputs and edited screen parameters, and a net cash company with a typed discount rate), plus eight fixed income workbooks (a mid period FGN bond on Actual/Actual, a Eurobond quoted by clean price settled on a coupon date with a February month end maturity, a quarterly zero coupon on 30E/360 quoted by dirty price, one coupon left, an annual bond maturing on a month end, two bills on 365 and 360 day years, and a bond beyond the end of the curve), plus two Screener workbooks (default and edited parameters, with a tie, a company with no data, a single year company and a company with missing inputs: 413 figures each). The comparisons were also proven able to fail: a deliberately wrong expected value makes them exit with an error.

At the end of Phase 7 first slice (25 November 2026): `npx tsc --noEmit` clean, 341 tests pass, `npm run build` succeeds, and the Business or T-bills tab, the investment memo section and the memo downloads were exercised in headless Chromium.

### What was and was not checked in the Phase 7 completion (26 and 27 November 2026)

The 26 November update was written with no network access, so it could not run `npm ci`, `npm test` or `npm run build`. A second session on 27 November 2026 ran all of them on the real packages. Results:

- **Passed.** `npm ci`; `npx tsc --noEmit` clean; `npm test` 442 of 442 (including the 30 Excel dependent tests); `npm run build`; `bash scripts/parity.sh` PARITY OK (fixed income 185 figures, screener 770 figures twice, no mismatches); `E2E_ONLY=phase67 node scripts/e2e.cjs` 21 of 21; the full `node scripts/e2e.cjs` 120 of 120 on a build served by `vite preview`; the credit and investment memos downloaded from the running app and converted to PDF with LibreOffice (cover page with sign-off block, three charts matching the tables, the lender section); and a dark-mode print gave white pages.
- **One test fixed.** The browser check "the curve shows no warnings while source and date are set" failed on 27 November because the example curves are dated 10 November and the app flags a curve after 14 days. The check now sets each curve's date to today first. Expect the example curve to show a stale warning in the app after 14 days: that is correct.
- **Not done.** A memo has not been opened in Microsoft Word itself, the PDF reader has not been run against the real Anthropic API, and nothing has been tried on real figures or a real auction rate. The tax treatment of Treasury bill interest must be checked and typed by the owner.
- **Meyer Plc follow-up (28 November 2026).** After the period-length, assessed-year, cash-quality and net-cash changes: `npx tsc --noEmit` clean, `npm test` 471 of 471, `npm run build`, `bash scripts/parity.sh` PARITY OK across all company variants (including the new `partialyear`, `cashquality` and `interim`), and the full `node scripts/e2e.cjs` 127 of 127. The Meyer Plc memos were downloaded from the running app and converted to PDF with LibreOffice.
- **`dist/` is in this zip** and was built from this source on 27 November 2026. Netlify rebuilds it anyway from `npm run build`.
- **Fixed in this update, found by auditing the previous one.** Spaces could not be typed into the source boxes on the Business or T-bills and Valuation tabs (the saved value is trimmed and was written straight back into the box on every key); the bill table's interest and tax columns are running totals and are now labelled "to date"; the results table is shown whenever cash flows exist, not only when a required return does; the IRR note no longer says "Needs cash flows" when the real cause is a missing bill rate or several IRR solutions; the DCF fill uses the forecast length constant. The Financials grid cells still have no accessible labels (not changed).

## Limits to know

- **An interim year must be marked with its months.** On the Financials tab, set "Months in the period" for a year shorter than 12 months (for example 9). Its income statement and cash flow lines are then multiplied by 12 over the months in every ratio, the rating, the scenarios, the valuation, the screen, the memos and the Excel export. Balance sheet lines are not changed. This is a straight annualisation with no seasonal adjustment, so annualised growth needs care. The app cannot read the period from a PDF: set the months yourself after accepting extracted figures. Left at 12, a nine-month year is treated as a full year and its days come out about a third too long.
- **Excel carries annualised figures.** A workbook written from a company with an interim year holds that year's income statement and cash flow multiplied by 12 over the months, with a note on the year header. It has no months row, so importing such a file back gives a 12 month year. The JSON backup keeps the months.
- **The assessed year is the latest year with revenue.** If the latest year has a balance sheet but no revenue, every profit-based figure for it is n.m. and the rating, pro-forma tests, scenarios, valuation, screen, memos and the fixed Excel columns use the latest year that has revenue instead. The memos say so under "Read this first". The Analysis tab still shows the latest year with any data. Enter the whole income statement to use that year.
- **The Business or T-bills tab and the change log are not in the Excel export.** The tab's inputs and cash flows, and the memo change log, are saved with the company in the browser and in the JSON backup. The tab appears in the investment memo and the lender view in the credit memo, but they are not written to or read from Excel, and `scripts/parity.sh` does not check them. Its maths is covered by `tests/appraisal.test.ts`, which compares against hand-worked numbers.
- **The Treasury bill model is a simplification.** A 365 day year, one tenor rolled at the same quote (plus a fixed yearly drift), tax as a flat share of the interest, and a year end inside a bill earns the same yield for the days elapsed. It does not model auction allotment, secondary market prices or reinvestment at a different tenor. The tax status of Treasury bill interest must be checked and typed by you: the app assumes none.
- **IRR can mislead.** With more than one change of sign in the cash flows the tab shows no IRR and lists every rate that solves it. Use NPV then. NPV and IRR can also rank two businesses differently.

- **PD, LGD, conversion factors, collateral times to realise, scorecard bands, pricing inputs and policy limits are illustrative assumptions.** They are not calibrated to any bank's loss history. They are marked as such in the app and in Excel. Replace them with your bank's figures before relying on any output.
- **CBN numbers were read from CBN documents on 8, 9 and 11 November 2026** (Prudential Guidelines for Deposit Money Banks, August 2019, effective 1 January 2020, the Guidelines on Regulatory Capital, September 2021, and, for the 100% corporate risk weight, the Guidance Notes on the Calculation of Capital Requirement for Credit Risk) through a document reader. Confirm them against the originals and against any newer circular before regulatory reporting. The CBN credit risk weight guidance notes were not read, so the 100% risk weight is an assumption.
- **Excel parity was proven with LibreOffice, not Microsoft Excel.** The formulas use only Excel 2007 era functions, so they should behave the same, but it has not been tested in Microsoft Excel itself.
- **The Excel Credit sheet takes ratios from one fixed year column** (the latest year with data when the file was exported). If you add a later year in Excel, re-export from the app. Credit parameters are not read back from Excel, because they are shared across companies and edited in the app.
- **Storage is the browser only.** Clearing browser data deletes your companies and edited parameters, and nothing syncs between devices. Use **Backup all** in the sidebar regularly.
- **The shock sizes and the stress rules are illustrative.** The downside and upside shocks are the author's round numbers, not forecasts and not a CBN stress test. Set your own. The stress is one step on the latest year, not a projection, and it leaves out refinancing, covenant waivers, management actions and anything that happens after year one. The full list is on the Scenarios tab.
- **Live data was not tested against the live services.** The Netlify Function and its parsers were tested on fixed example responses only. The FRED series codes (DFF, DGS10, DTWEXBGS, DCOILBRENTEU) and the exchange rate endpoint were confirmed from their public documentation, but check your first fetch by eye. The naira rate it fetches is an aggregated market rate, not the CBN or FMDQ official rate, so overwrite it by hand if you need that exactly.
- **Macro data and scenario shocks are not read back from Excel.** They are shared across companies and are edited in the app. Only the company exposure inputs on the Scenarios sheet come back in on import.
- **Dragging `dist` onto Netlify does not deploy the function.** Use a Git connection or the Netlify CLI if you want live data.
- **Flag thresholds are generic.** They are screening levels, not your bank's credit policy. Tune them to the sector.
- **Altman Z'' is a screen.** It is designed for non-financial companies. Do not use it on banks or insurers.
- **The sample company and its credit inputs are fictional.** Delete the sample once you have entered real data.
- **Excel previewers.** The workbook is set to recalculate when opened in Excel. A previewer that does not calculate (some phone and email viewers) can show blank cells for formulas that evaluate to zero.
- **Fixed income covers bullet bonds only.** No amortising, callable, floating rate, inflation linked or convertible paper. Redemption is always 100. Coupon dates run back from maturity in regular periods, so an odd first coupon is not modelled. Dates are calendar dates: there is no holiday calendar, no business day adjustment and no settlement lag.
- **Day count and frequency presets are assumptions.** Each instrument type starts with common market practice (for example semiannual coupons, Actual/Actual for naira bonds, 30/360 for Eurobonds, a 365 day year for bills). They were not read from the DMO, FMDQ or any term sheet. Confirm them for every instrument and change them on the instrument.
- **One coupon left.** The price then uses simple interest for the last period, as Microsoft's documentation for PRICE and YIELD describes. LibreOffice compounds in that period and gives a slightly different price. Excel itself was not available, so this was not compared with Excel.
- **The spread is a yield spread to an interpolated curve you typed in.** It is not a Z-spread or an option adjusted spread, and the curve is not extrapolated. Enter curve yields on the same basis as the instrument yield. The naira and dollar curves are separate curves, so pick the right one.
- **Fixed income Excel workbooks hold one instrument and are not read back.** If you change the dates in Excel the number of coupons may change, and the cash flow rows will not follow (a note on the sheet says so). Re-export from the app instead. For a price quote the yield is written as a value, with a check cell to use with Goal Seek.
- **Withholding tax, fees and yield conventions of a specific market** (for example how a given exchange quotes a bill) are not modelled.
- **The DCF is only as good as the assumptions you type.** Nothing is pre-filled and no default is supplied for the risk-free rate, equity risk premium or beta. It has five explicit years then one terminal growth rate forever, year end discounting, no tax loss carry forward, no leases or pensions beyond the other claims you type, and no share options. It values the company at the end of the latest year of data and is not rolled forward to today. Market prices and rates are typed in. Nothing is fetched.
- **The screen is a ranking aid, not a forecast.** The weights, score bands and gates are illustrative starting points. Growth bands are in naira terms, so in a high inflation economy they need to sit higher than elsewhere. There is no sector adjustment or peer comparison, and governance scores are your own judgement. A company with no market value, no DCF or unscored governance is ranked on a neutral score for that part and marked provisional.
- **Free cash flow after interest assumes cash interest equals finance costs.** If your statements show interest paid inside operating cash flow, enter that amount on the Financials tab. If they show it under financing activities, enter 0 and the measure deducts the full finance cost.
- **The Screener workbook holds figures as values.** The figures each score starts from are values taken from the companies at export (they are live on each company's own Valuation sheet). The scores, gates and ranks are live formulas. To change the figures themselves, change them in the app and export again.
- **Decision support, not a credit decision.** There is no login or access control. If you ever use it with client data at your bank, check the bank's data policy first.
