"""
Compare a LibreOffice-recalculated BankerLens Screener workbook with the TypeScript screen.

Usage:  python3 scripts/parityScreener.py <dir containing sample.xlsx and expected.json>
Exit code 0 means every factor value, factor score, gate, screen score, rank and status matches.
Used by scripts/parity.sh.
"""
import json
import sys

from openpyxl import load_workbook

d = sys.argv[1]
exp = json.load(open(f"{d}/expected.json"))
wb = load_workbook(f"{d}/sample.xlsx", data_only=True)
ws = wb["Screener"]
FIRST = exp["firstCol"]
L = exp["layout"]
STATUS = {"ranked": "Ranked", "gated": "Fails a gate", "not_ranked": "Not ranked"}


def same(e, got):
    if got == "":
        got = None
    if e is None and got is None:
        return True
    if e is None or got is None:
        return False
    try:
        return abs(float(got) - float(e)) <= 1e-9 * max(1.0, abs(float(e)))
    except (TypeError, ValueError):
        return False


checked = bad = 0
rows = []
for i, c in enumerate(exp["companies"]):
    col = FIRST + i
    for key in exp["calcKeys"]:
        checked += 1
        got = ws.cell(row=L["calcRows"][key], column=col).value
        if not same(c["values"][key], got):
            bad += 1
            rows.append((c["name"], key, c["values"][key], got))
    for what, e, r in (("rank", c["rank"], L["rank"]), ("score", c["score"], L["score"]), ("gates failed", c["gatesFailed"], L["gates"])):
        checked += 1
        got = ws.cell(row=r, column=col).value
        if not same(e, got):
            bad += 1
            rows.append((c["name"], what, e, got))
    checked += 1
    got = ws.cell(row=L["status"], column=col).value
    if got != STATUS[c["status"]]:
        bad += 1
        rows.append((c["name"], "status", STATUS[c["status"]], got))

print(f"screener figures compared: {checked}, mismatches: {bad}")
for b in rows[:30]:
    print("  SCREENER MISMATCH", b)
sys.exit(1 if bad else 0)
