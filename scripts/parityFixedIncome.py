"""
Compare a LibreOffice-recalculated BankerLens fixed income workbook with the TypeScript engine's expected values.

Usage:  python3 scripts/parityFixedIncome.py <dir containing sample.xlsx and expected.json>
Exit code 0 means every figure matches: dates, accrual, price, yield, duration, convexity, DV01, the position,
the spread to the curve (including blanks), the sensitivity table and every cash flow row.
Used by scripts/parity.sh.
"""
import datetime
import json
import sys

from openpyxl import load_workbook

d = sys.argv[1]
exp = json.load(open(f"{d}/expected.json"))
wb = load_workbook(f"{d}/sample.xlsx", data_only=True)

checked = bad = 0
rows = []
for c in exp["checks"]:
    got = wb[c["sheet"]][c["cell"]].value
    if got == "":
        got = None
    ok = False
    if c["kind"] == "blank":
        ok = got is None
    elif c["kind"] == "date":
        ok = isinstance(got, datetime.datetime) and got.strftime("%Y-%m-%d") == c["value"]
    else:
        try:
            ok = got is not None and abs(float(got) - float(c["value"])) <= c["tol"] * max(1.0, abs(float(c["value"])))
        except (TypeError, ValueError):
            ok = False
    checked += 1
    if not ok:
        bad += 1
        rows.append((c["sheet"], c["cell"], c["kind"], c["value"], got))

print(f"fixed income figures compared: {checked}, mismatches: {bad}")
for r in rows[:30]:
    print("  MISMATCH", r)
if checked == 0:
    print("  NOTHING WAS COMPARED")
sys.exit(1 if bad or checked == 0 else 0)
