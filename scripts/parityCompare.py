"""
Compare a LibreOffice-recalculated BankerLens workbook with the TypeScript engine's expected values.

Usage:  python3 scripts/parityCompare.py <dir containing sample.xlsx and expected.json>
Exit code 0 means every metric cell, every flag, every credit calculation, the macro values in use, every
scenario figure (stress calculations, stressed inputs, stressed ratios, summary and scenario credit) and every
valuation and screen figure (Phase 5) matches.
Used by scripts/parity.sh.
"""
import json
import sys

from openpyxl import load_workbook

d = sys.argv[1]
exp = json.load(open(f"{d}/expected.json"))
wb = load_workbook(f"{d}/sample.xlsx", data_only=True)
an = wb["Analysis"]
fl = wb["Flags"]
years = exp["years"]
FIRST = 3  # column C: first year on the Analysis sheet
FLAG_FIRST = 7  # column G: first year on the Flags sheet

checked = mismatches = 0
bad = []
for key, row in exp["analysisRows"].items():
    for yi, _ in enumerate(years):
        e = exp["metrics"][key][yi]
        got = an.cell(row=row, column=FIRST + yi).value
        if got == "":
            got = None
        checked += 1
        if e is None and got is None:
            continue
        if e is None or got is None or abs(float(got) - float(e)) > 1e-9 * max(1.0, abs(float(e))):
            mismatches += 1
            bad.append((key, years[yi], e, got))

exp_flags = {(h["ruleId"], h["year"]) for h in exp["flags"]}
got_flags = set()
for rid, row in exp["flagRows"].items():
    for yi, y in enumerate(years):
        if fl.cell(row=row, column=FLAG_FIRST + yi).value == "FLAG":
            got_flags.add((rid, y))

# ---- Phase 2: every credit calculation on the Credit sheet (column B), matched by row.
credit_checked = credit_bad = 0
credit_rows = []
if "credit" in exp:
    cr = wb["Credit"]
    for key, row in exp["credit"]["calcRows"].items():
        e = exp["credit"]["values"][key]
        got = cr.cell(row=row, column=2).value
        if got == "":
            got = None
        credit_checked += 1
        if e is None and got is None:
            continue
        if e is None or got is None or abs(float(got) - float(e)) > 1e-9 * max(1.0, abs(float(e))):
            credit_bad += 1
            credit_rows.append((key, e, got))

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


# ---- Phase 3: the value in use on the Macro sheet (column B) and which source is in use (column C).
macro_checked = macro_bad = 0
macro_rows = []
if "macro" in exp:
    mc = wb["Macro"]
    for key, row in exp["macro"]["rows"].items():
        e = exp["macro"]["values"][key]
        macro_checked += 2
        got = mc.cell(row=row, column=2).value
        mode = mc.cell(row=row, column=3).value
        if not same(e["value"], got):
            macro_bad += 1
            macro_rows.append((key, "value", e["value"], got))
        if mode != e["mode"]:
            macro_bad += 1
            macro_rows.append((key, "mode", e["mode"], mode))

# ---- Phase 3: scenarios. Columns C, D, E are Base, Downside, Upside.
scen_checked = scen_bad = 0
scen_rows = []
if "scenarios" in exp:
    sc = wb["Scenarios"]
    scc = wb["Scenario credit"]
    S = exp["scenarios"]
    for i, run in enumerate(S["runs"]):
        col = 3 + i
        for key, row in S["stressRows"].items():
            scen_checked += 1
            if not same(run["values"][key], sc.cell(row=row, column=col).value):
                scen_bad += 1
                scen_rows.append((run["id"], "stress", key, run["values"][key], sc.cell(row=row, column=col).value))
        for key, row in S["fieldRows"].items():
            e = run["fields"].get(key)
            got = sc.cell(row=row, column=col).value
            if S["yearIndex"] >= 0 and e is None and key != "ni_reported":
                e = 0  # blank counts as 0 in a year that has data
            scen_checked += 1
            if not same(e, got):
                scen_bad += 1
                scen_rows.append((run["id"], "field", key, e, got))
        for key, row in S["metricRows"].items():
            scen_checked += 1
            got = sc.cell(row=row, column=col).value
            if not same(run["metrics"][key], got):
                scen_bad += 1
                scen_rows.append((run["id"], "metric", key, run["metrics"][key], got))
        for key, row in S["creditRows"].items():
            scen_checked += 1
            got = scc.cell(row=row, column=col).value
            if not same(run["credit"][key], got):
                scen_bad += 1
                scen_rows.append((run["id"], "credit", key, run["credit"][key], got))
    for item in S["summary"]:
        row = S["summaryRows"][item["key"]]
        for i, e in enumerate(item["values"]):
            scen_checked += 1
            got = sc.cell(row=row, column=3 + i).value
            if not same(e, got):
                scen_bad += 1
                scen_rows.append(("summary", item["key"], i, e, got))

# ---- Phase 5: every valuation and screen figure on the Valuation sheet, matched by row and column.
val_checked = val_bad = 0
val_rows = []
if "valuation" in exp:
    vs = wb["Valuation"]
    for key, pos in exp["valuation"]["cells"].items():
        e = exp["valuation"]["values"][key]
        got = vs.cell(row=pos["row"], column=pos["col"]).value
        val_checked += 1
        if not same(e, got):
            val_bad += 1
            val_rows.append((key, e, got))

print(f"metric cells compared: {checked}, mismatches: {mismatches}")
print(f"macro values compared: {macro_checked}, mismatches: {macro_bad}")
print(f"scenario figures compared: {scen_checked}, mismatches: {scen_bad}")
for b in macro_rows[:20]:
    print("  MACRO MISMATCH", b)
for b in scen_rows[:30]:
    print("  SCENARIO MISMATCH", b)
print(f"credit calculations compared: {credit_checked}, mismatches: {credit_bad}")
for b in credit_rows[:20]:
    print("  CREDIT MISMATCH", b)
print(f"valuation figures compared: {val_checked}, mismatches: {val_bad}")
for b in val_rows[:30]:
    print("  VALUATION MISMATCH", b)
for b in bad[:20]:
    print("  MISMATCH", b)
print(f"flags expected: {len(exp_flags)}, flags in workbook: {len(got_flags)}")
print("  only in engine:", sorted(exp_flags - got_flags))
print("  only in workbook:", sorted(got_flags - exp_flags))
sys.exit(1 if mismatches or credit_bad or macro_bad or scen_bad or val_bad or exp_flags != got_flags else 0)
