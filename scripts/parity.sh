#!/usr/bin/env bash
# Proves the Excel formulas agree with the TypeScript engine.
#
#   1. exports the sample company and five edge-case variants (financial edge cases, a defaulted
#      loan, an undrawn revolver with limit breaches and edited parameters, a company with no data, and a
#      Phase 3 case with the macro cost of funds link on, edited scenario shocks and macro values) to .xlsx
#   2. has LibreOffice, a separate spreadsheet engine, recalculate every formula
#   3. compares every metric cell, every red flag, every credit calculation, the macro values in use and every
#      scenario figure (stress calcs, stressed inputs and ratios, summary, scenario credit) with the engine's own numbers
#      Phase 5 adds every valuation and screen figure (DCF, sensitivity grids, checks, screen factors, gates, score) on the
#      Valuation sheet, including two variants (valpartial, valwacc) built to exercise blank inputs and edited parameters,
#      then the Screener workbook (every factor, gate, score, rank and status, with ties, unranked and partial companies)
#   4. Phase 4: exports eight fixed income workbooks (bonds on every day count, quoted by yield and by clean and
#      dirty price, a zero coupon, one coupon left, month end maturity, two bills, a curve that does not reach the
#      bond) and compares dates, accrual, price, yield, duration, convexity, DV01, spread and every cash flow row
#
# Usage: bash scripts/parity.sh [outputDir]       (needs: node, python3 with openpyxl, LibreOffice)
set -euo pipefail
OUT="${1:-/tmp/bankerlens-parity}"
cd "$(dirname "$0")/.."

for variant in normal edge stage3 revolver nodata macro valpartial valwacc partialyear cashquality interim; do
  dir="$OUT/$variant"
  rm -rf "$dir" && mkdir -p "$dir"
  npx tsx scripts/exportSample.ts "$dir" "$variant"

  # Recalculate with LibreOffice (rewrites the file with computed values).
  mkdir -p "$dir/recalc"
  soffice --headless --calc --convert-to xlsx:"Calc MS Excel 2007 XML" --outdir "$dir/recalc" "$dir/sample.xlsx" >/dev/null 2>&1
  mv "$dir/recalc/sample.xlsx" "$dir/sample.xlsx"

  echo "== $variant"
  python3 scripts/parityCompare.py "$dir"
done
for variant in fgn euro zero last eom bill bill360 outside; do
  dir="$OUT/fi_$variant"
  rm -rf "$dir" && mkdir -p "$dir/recalc"
  npx tsx scripts/exportFixedIncome.ts "$dir" "$variant"
  soffice --headless --calc --convert-to xlsx:"Calc MS Excel 2007 XML" --outdir "$dir/recalc" "$dir/sample.xlsx" >/dev/null 2>&1
  mv "$dir/recalc/sample.xlsx" "$dir/sample.xlsx"
  echo "== fixed income $variant"
  python3 scripts/parityFixedIncome.py "$dir"
done
# Phase 5: the Screener workbook (companies across, live scoring), default and edited parameters, with a tie, a company
# with no data, one with a single year and one with missing inputs
for variant in normal edited; do
  dir="$OUT/screener_$variant"
  rm -rf "$dir" && mkdir -p "$dir/recalc"
  npx tsx scripts/exportScreener.ts "$dir" "$variant"
  soffice --headless --calc --convert-to xlsx:"Calc MS Excel 2007 XML" --outdir "$dir/recalc" "$dir/sample.xlsx" >/dev/null 2>&1
  mv "$dir/recalc/sample.xlsx" "$dir/sample.xlsx"
  echo "== screener $variant"
  python3 scripts/parityScreener.py "$dir"
done
echo "PARITY OK"
