# Fixed income formulas (Phase 4)

Plain words definitions of everything the Fixed income tab and its Excel workbook calculate. The code is in `src/fixedincome/`. Unlike the metrics, credit calculations and stress rules, these are written as ordinary tested functions rather than expression trees, because a bond has a variable number of cash flows. Screen and Excel are kept identical by `scripts/parity.sh`, which has LibreOffice recalculate eight exported workbooks and compares every figure with the TypeScript result.

Prices are per 100 of face value. Redemption is 100. Rates are fractions inside the code (0.18 means 18%).

## Bonds

**Coupon dates.** Counted back from the maturity date in regular periods of 12 / f months, where f is the coupons per year (1, 2 or 4). A day that does not exist in a shorter month is cut back to the last day of that month. If the maturity date is the last day of its month, every coupon date is the last day of its month. The previous coupon date is the latest one on or before settlement and the next is the first one after it. A bond settled on a coupon date has no accrued interest.

**Day counts.** Three numbers describe the coupon period around settlement.

| Convention | Excel basis | A, days accrued | E, days in period | DSC, days to next coupon |
|---|---|---|---|---|
| 30/360 (US) | 0 | 30/360 days from previous coupon to settlement | 360 / f | E less A |
| Actual/Actual | 1 | actual days | actual days between the two coupon dates | actual days |
| Actual/360 | 2 | actual days | 360 / f | actual days |
| Actual/365 | 3 | actual days | 365 / f | actual days |
| 30E/360 (European) | 4 | European 30/360 days | 360 / f | E less A |

These follow Excel's COUPDAYBS, COUPDAYS and COUPDAYSNC. The 30/360 US rule includes the end of February adjustment that Excel uses.

**Accrued interest** = c x A / E, where c = 100 x coupon rate / f.

**Share of the period still to run** tau = DSC / E. The cash flow number k (1 is the next coupon, N is the maturity) is discounted for k - 1 + tau periods.

**Dirty price at yield y.** With v = 1 + y / f and N coupons left:

- N above 1: sum of c / v^(k - 1 + tau) for k = 1 to N, plus 100 / v^(N - 1 + tau).
- N equal to 1: (100 + c) / (1 + tau x y / f). One coupon left uses simple interest, as Excel PRICE does.

**Clean price** = dirty price less accrued interest.

**Yield from a price.** The yield that makes the dirty price equal the quoted dirty price (or the quoted clean price plus accrued). Found by bisection between -50% and 10,000%, which works because the price falls steadily as the yield rises. If no yield in that range reproduces the price the app says so.

**Effective annual yield** = (1 + y / f)^f - 1. **Current yield** = 100 x coupon rate / clean price.

**Risk, measured on the dirty price P.**

- Macaulay duration (years) = sum of (t / f) x PV / P, with t = k - 1 + tau and PV the present value of each cash flow. With one coupon left it is tau / f.
- Modified duration = Macaulay duration / v. With one coupon left, divide by 1 + tau x y / f instead.
- Convexity (years squared) = sum of PV x t x (t + 1) / (f^2 x v^2) / P. With one coupon left it is 2 x (tau / f)^2 / (1 + tau x y / f)^2.
- DV01 = modified duration x P / 10,000, the fall in price per 100 for a one basis point rise in yield.

**Price sensitivity.** For each shift in basis points the table shows the exact clean price at the shifted yield, the exact change, the change estimated by duration alone (minus modified duration x dy x P) and by duration with convexity (adding half the convexity x dy^2 x P). Because accrued interest does not depend on the yield, a change in the clean price equals the change in the dirty price.

**Position.** Face amount held x price / 100 for market value (dirty), accrued interest and DV01.

## Treasury bills

Days = maturity less settlement. B is the days in the year for rates, 365 by default and 360 if you choose.

- Price from discount rate d: 100 x (1 - d x days / B).
- Discount rate from price: (100 - price) / 100 x B / days.
- True yield (simple interest on the price paid): (100 / price - 1) x B / days. Price from true yield: 100 / (1 + y x days / B).
- Effective annual yield: (100 / price)^(365 / days) - 1.
- Risk, with s = days / B: Macaulay duration s, modified duration s / (1 + y x s), convexity 2 x s^2 / (1 + y x s)^2, DV01 = modified duration x price / 10,000.

The native Excel bill functions (TBILLPRICE, TBILLYIELD) use a 360 day year, so the workbook does not use them.

## Spread to a curve

Years to maturity = days from settlement to maturity / 365. The curve yield at that point is read by straight line interpolation between the two nearest points you entered. The spread in basis points is (instrument yield - curve yield) x 10,000. It is blank when the remaining life is outside the first and last point, when the curve has fewer than two points, or when two points share a maturity. This is a yield spread. It is not a Z-spread or an option adjusted spread.

## What was checked

- Microsoft's published examples for PRICE, YIELD, DURATION and MDURATION are tests.
- 309 random bonds across all five day counts, all three frequencies, zero coupons and month end maturities gave exactly the same price, accrued days, period days, coupon count and coupon dates as LibreOffice's PRICE and COUP functions. The one place they differ is the last coupon period, where LibreOffice compounds and Excel's documentation uses simple interest. The app follows the documentation.
- Duration and convexity are tested against bumping the yield for seven bonds, including both one coupon left cases, and against closed forms for par bonds and zero coupon bonds.
- The yield solver is tested by round trip on 300 random bonds, including negative and very high yields.
- LibreOffice's YIELD function was not used. It was off by up to about 0.0004 on some low coupon, long bonds. The Excel workbook therefore writes the yield the app solved, with a check cell that shows the price it implies.
