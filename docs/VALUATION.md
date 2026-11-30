# Valuation and cash flow screen: the formulas in words

This is the Phase 5 method note. Every figure below is defined once in `src/valuation/defs.ts` (the DCF, the checks and the screen) and `src/engine/metrics.ts` (the group "Returns and reinvestment"). The screen and the Excel sheets are built from those same definitions. `FORMULAS.md` lists every calculation with its exact formula in words. This file explains the choices behind them.

## Conventions

- **Valuation date.** The end of the latest year that has data. Nothing is rolled forward to today. Net debt is the balance at that date.
- **Currency and unit.** Everything is in the company's own currency and unit, the same as its statements. Forecast growth is in that currency, so it includes inflation. Shares in issue are in the same unit as the statements: if the statements are in millions, enter millions of shares. Price times shares is then the market value in the same unit, and equity value over shares is a price per share.
- **Five forecast years, then a terminal value.** The number of years is fixed, because the Excel layout depends on it.
- **Year end discounting.** Each cash flow is discounted from the end of its year. There is no mid-year adjustment, which is slightly conservative.
- **Nothing is filled in for you.** Every valuation input starts blank. A calculation that needs a blank input shows n.m., and so does everything that uses it. A blank company risk premium, other claims or non-operating assets count as 0, and the label says so. The "Fill blanks from history" button writes starting points from the company's own history. They hold the recent past flat, they are not forecasts, and they never include terminal growth, the risk-free rate, the equity risk premium or beta.
- **Market data is typed in.** Share price and risk-free rate carry a source and an as-of date. A missing source or date, or a date more than 14 days old, is flagged. The risk-free rate can be read off a curve typed on the Fixed income tab: the app stores the rate, a note of the curve and tenor, and the curve date.
- **Three year window.** Averages used by the screen cover the last three years that end at the latest year with data, or fewer when the company has fewer. A year with no data is left out. In Excel the window is three fixed columns of the Analysis sheet, chosen at export.

## Free cash flow after interest

Operating cash flow less capex, less any interest the statements show outside operating cash flow. That outside amount is finance costs less the interest you entered as paid inside operating cash flow, and never below zero. If your statements put interest paid under financing activities, enter 0 for "Interest paid included in operating cash flow" and this measure deducts the full finance cost. It assumes cash interest equals finance costs. The Phase 1 measure "Free cash flow" is unchanged and is before that deduction.

## The DCF

Year 0 is the latest year. For each forecast year t from 1 to 5:

- Revenue = revenue of year t minus 1 times (1 plus growth of year t).
- EBIT = revenue times the EBIT margin of year t.
- Tax on EBIT = the tax rate times EBIT, and nothing when EBIT is negative. No tax credit or loss carry forward is modelled.
- Depreciation = revenue times the depreciation percentage. Capex = revenue times the capex percentage.
- Increase in working capital = the change in revenue times the working capital percentage.
- Free cash flow to the firm = EBIT less tax, plus depreciation, less capex, less the increase in working capital.
- Discount factor = (1 plus the discount rate) to the power of minus t. Present value = free cash flow times the discount factor.

**Terminal value** at the end of year 5 = year 5 free cash flow times (1 plus terminal growth), over (discount rate minus terminal growth). It is n.m. unless the discount rate is at least the minimum gap above terminal growth (parameter `v_gap`, default 1 point), because the value is not reliable when the two are close. Its present value uses the year 5 discount factor.

**Enterprise value** = present value of years 1 to 5 plus the present value of the terminal value.
**Equity value** = enterprise value less net debt and other claims, plus non-operating assets.
**Per share** = equity value over shares in issue. **DCF against market** = equity value over market value, less one.

## The discount rate

Type one in directly, or build it:

- Cost of equity = risk-free rate + beta times the equity risk premium + any company or country premium.
- Cost of borrowing after tax = pre-tax cost of borrowing times (1 minus the tax rate).
- Discount rate = (1 minus the debt share) times the cost of equity, plus the debt share times the cost of borrowing after tax.

A typed rate overrides the build-up. No default is supplied for the risk-free rate, the equity risk premium or beta: for a naira DCF these depend on views that the analyst has to own and cite.

## Sanity checks

A check is pass, breach, or not tested (n.m.). Only breaches are counted.

1. The discount rate is at least the minimum gap above terminal growth. Needed for the terminal value to exist and be reliable.
2. Terminal growth is at or below the risk-free rate. A common rule of thumb, not a law. Not tested when only a typed discount rate is used.
3. The terminal value is not more than a set share of enterprise value (default 75%, a parameter).
4. Year 5 capex covers year 5 depreciation.
5. Equity value is positive.

## Sensitivity grids

Five discount rates (down) by five terminal growth rates (across), with the base case in the middle. The steps between them are parameters (defaults 1 point and 0.5 point). Each cell is the whole DCF recomputed at that pair, using the same forecast cash flows, so the middle cell equals the equity value. A cell is n.m. where the discount rate is less than the minimum gap above growth. One grid shows equity value, the other value per share.

## Return on capital and market measures

- **Invested capital** = equity plus net debt. **ROIC before tax** (in the Analysis) = EBIT over average invested capital. **ROIC after tax** (Valuation) = EBIT times (1 minus your tax rate), over average invested capital. The spread to the discount rate is the quickest read on whether growth creates value.
- **Free cash flow yield** = free cash flow after interest over market value of equity, for the latest year and as a three year average.
- Price to earnings, price to book, enterprise value to EBITDA and dividend yield use market value and the latest year. Each is n.m. when its denominator is not positive.

## The cash flow screen

It ranks every company in the app. It is a ranking aid: it shows which companies look strongest on the numbers entered. It does not predict returns.

**Twelve factors**, each scored from 1 to 5 on a straight line between bands you can edit (the table "Gem screen: weights and score bands"): free cash flow yield, free cash flow margin, share of years with positive free cash flow, cash conversion, ROIC before tax, revenue growth, net debt to EBITDA (lower is better), interest cover, Altman Z'', DCF margin of safety, governance and management, and the accruals ratio (lower is better: profit after tax less operating cash flow, over average assets, three year average). For a higher is better factor the thresholds t1 to t4 earn 2, 3, 4 and 5 points, the score moves in a straight line between them, and below t1 it slides to 1 over one more band width. For a lower is better factor they earn 5, 4, 3 and 2 points and above t4 the score slides to 1. A small change in a figure therefore never moves a score by a whole point. Equal thresholds act as a step. If the value cannot be worked out, the table's n.m. score is used.

**Score** = the weighted average of the factor scores, rescaled so that 1 is 0 and 5 is 100.

**Provisional.** The score is marked provisional while there is no market value (so no cash flow yield), no DCF comparison, or an unscored governance factor. In those cases the neutral n.m. score stands in.

**Gates** are pass or fail tests, each with a threshold you can edit: enough years of data, free cash flow after interest positive in at least a set number of the last three years, EBITDA positive, net debt to EBITDA within a limit, interest cover above a minimum, Altman Z'' above a minimum, and the balance sheet balancing. A gate that cannot be tested is not counted as a failure. A company with no finance costs passes the interest cover gate.

**Order.** Companies that pass every gate come first, by score. Then companies that fail a gate, by score. Then companies that cannot be ranked (no data, or fewer years than the minimum). Companies with the same score (compared to six decimals) share a place and the next place is skipped, so two firms on 80 are both 1 and the next is 3. Equal scores are listed by name, so the list never jumps about. With "list a company that fails a gate below the others" switched to 0, the gates are still shown but the ranking follows the score alone.

**Reasons.** For each company the screen names up to three factors that help the score (score 4 or 5), up to three that hold it back (score 1 or 2), any failed gates, and anything missing.

## Excel

- **Every company workbook has a Valuation sheet.** Inputs are blue cells with a Code column the importer reads back. Everything else, the DCF, the grids, the checks, the factors, the gates and the score, is a live formula. A blank input is guarded so that it stays n.m. instead of counting as 0. Valuation and screen parameters sit on the Credit parameters sheet in their own groups.
- **The Screener workbook** has one column per company, in ranking order. The figures each score starts from (the latest year and three year averages) are blue values taken from the company at export, because they come from each company's own workbook, where they are live. Factor scores, gates, the score, the rank and the status are live formulas on the Credit parameters sheet's weights, bands and gates, so changing one re-ranks the companies in Excel.
- `scripts/parity.sh` recalculates both in LibreOffice and compares every figure with the app.

## Limits

- One explicit forecast of five years, then a single growth rate forever. No fade, no multi-stage terminal value and no scenarios inside the DCF.
- No tax loss carry forward, no leases, no pensions or minorities beyond the "other claims" amount you type, and no share options.
- The DCF values the company at the end of the latest year of data. It does not roll forward to today.
- No market data is fetched. Prices and rates are typed in.
- The screen has no sector adjustment and no comparison against a peer group, and its bands are illustrative. Growth bands are in naira terms, so in a high inflation economy they need to sit higher than elsewhere.
- Governance scores are the analyst's judgement. They are not computed.
