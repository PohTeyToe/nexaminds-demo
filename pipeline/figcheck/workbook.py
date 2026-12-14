"""Build the MOCK business-user workbook from the real table, with four planted
errors. Every record carries mock=True. The planted list is ground truth for the
pipeline's own tests only; the reconciler never reads it."""
from __future__ import annotations

import csv
import json

import pandas as pd
from openpyxl import Workbook
from openpyxl.styles import Font

from . import paths

MOCK_BANNER = "MOCK: a made-up business workbook built from real Statistics Canada figures, with planted errors (see data/SOURCES.md)."
SA, NSA = "Seasonally adjusted", "Unadjusted"
TOTAL, ECOM = "Total retail sales", "Retail e-commerce sales"
UNIT_NOTE = "Seasonally adjusted, $ thousands. Source: Statistics Canada table 20-10-0056-01."

CANADA_MONTHS = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]
MIXED_MONTHS = {"2026-05", "2026-07"}          # planted: pasted from the unadjusted view
EAST = ["Newfoundland and Labrador", "Prince Edward Island", "Nova Scotia", "New Brunswick", "Quebec", "Ontario"]
WEST = ["Manitoba", "Saskatchewan", "Alberta", "British Columbia"]
STALE_GEO, STALE_FROM = "Quebec", "2026-08"   # planted: Quebec still holds August
FIRST_DATA_ROW = 5                              # row 1 banner, 2 title, 3 unit note, 4 headers

PLANTED_ERRORS = [
    {
        "id": "P1_ecommerce_added_to_total",
        "kind": "definition",
        "description": "Column D 'Total retail sales (incl. e-commerce)' is =B+C: e-commerce added on top of total retail sales, which already contains it. The Summary headline and the e-commerce share both read from column D.",
        "cells": [f"Canada!D{FIRST_DATA_ROW + i}" for i in range(len(CANADA_MONTHS))] + ["Summary!B5", "Summary!B6"],
    },
    {
        "id": "P2_adjusted_and_unadjusted_mixed",
        "kind": "definition",
        "description": "May and July 2026 on the Canada sheet were pasted from the unadjusted view; the sheet says seasonally adjusted and the other months are.",
        "cells": [f"Canada!{c}{FIRST_DATA_ROW + CANADA_MONTHS.index(m)}" for m in sorted(MIXED_MONTHS) for c in "BCD"],
    },
    {
        "id": "P3_dollars_not_thousands",
        "kind": "unit",
        "description": "Sheet Provinces_West holds values in dollars while its header says $ thousands (1000 times too large).",
        "cells": [f"Provinces_West!B{FIRST_DATA_ROW + i}" for i in range(len(WEST))],
    },
    {
        "id": "P4_stale_month",
        "kind": "timing",
        "description": "Quebec on sheet Provinces_East still holds its August 2026 value under a September 2026 header.",
        "cells": [f"Provinces_East!B{FIRST_DATA_ROW + EAST.index(STALE_GEO)}"],
    },
]


def _v(t: pd.DataFrame, geo, sales, adj, month) -> int:
    r = t[(t.geo == geo) & (t.sales == sales) & (t.adjustment == adj) & (t.ref_date == month)]
    assert len(r) == 1, (geo, sales, adj, month)
    return int(r.value.iloc[0])


def build_figures(t: pd.DataFrame) -> list[dict]:
    """Every figure cell in the workbook, with its value, formula and the
    coordinate the workbook's own labels claim for it."""
    figs = []

    def add(sheet, row, col, row_label, col_label, value, claimed, formula=None):
        figs.append({
            "figure_id": f"{sheet}!{col}{row}", "sheet": sheet, "cell": f"{col}{row}",
            "row_label": row_label, "column_label": col_label, "value": value,
            "formula": formula, "claimed": claimed, "mock": True,
        })

    for i, m in enumerate(CANADA_MONTHS):
        row = FIRST_DATA_ROW + i
        adj = NSA if m in MIXED_MONTHS else SA
        retail, ecom = _v(t, "Canada", TOTAL, adj, m), _v(t, "Canada", ECOM, adj, m)
        claim = {"geo": "Canada", "adjustment": SA, "ref_date": m, "unit": "thousands"}
        add("Canada", row, "B", m, "Retail sales", retail, {**claim, "sales": TOTAL})
        add("Canada", row, "C", m, "E-commerce sales", ecom, {**claim, "sales": ECOM})
        add("Canada", row, "D", m, "Total retail sales (incl. e-commerce)", retail + ecom,
            {**claim, "sales": TOTAL}, formula=f"=B{row}+C{row}")

    sep_row = FIRST_DATA_ROW + CANADA_MONTHS.index("2026-09")
    total_sep = next(f for f in figs if f["figure_id"] == f"Canada!D{sep_row}")["value"]
    ecom_sep = next(f for f in figs if f["figure_id"] == f"Canada!C{sep_row}")["value"]
    add("Summary", 5, "B", "Canada retail sales, September 2026 ($ thousands)", "Value", total_sep,
        {"geo": "Canada", "sales": TOTAL, "adjustment": SA, "ref_date": "2026-09", "unit": "thousands"},
        formula=f"=Canada!D{sep_row}")
    add("Summary", 6, "B", "E-commerce share of retail sales, September 2026", "Value", ecom_sep / total_sep,
        {"measure": "ecommerce_share", "geo": "Canada", "adjustment": SA, "ref_date": "2026-09", "unit": "ratio"},
        formula=f"=Canada!C{sep_row}/Canada!D{sep_row}")

    for i, g in enumerate(EAST):
        month = STALE_FROM if g == STALE_GEO else "2026-09"
        add("Provinces_East", FIRST_DATA_ROW + i, "B", g, "Retail sales", _v(t, g, TOTAL, SA, month),
            {"geo": g, "sales": TOTAL, "adjustment": SA, "ref_date": "2026-09", "unit": "thousands"})
    for i, g in enumerate(WEST):
        add("Provinces_West", FIRST_DATA_ROW + i, "B", g, "Retail sales", _v(t, g, TOTAL, SA, "2026-09") * 1000,
            {"geo": g, "sales": TOTAL, "adjustment": SA, "ref_date": "2026-09", "unit": "thousands"})
    return figs


SHEETS = {
    "Summary": ("Retail dashboard inputs", "Values in $ thousands unless noted."),
    "Canada": ("Canada retail sales, April to September 2026", UNIT_NOTE),
    "Provinces_East": ("Retail sales by province, September 2026", UNIT_NOTE),
    "Provinces_West": ("Retail sales by province, September 2026", UNIT_NOTE),
}


def write_xlsx(figs: list[dict], path) -> None:
    wb = Workbook()
    wb.remove(wb.active)
    bold = Font(bold=True)
    for name, (title, note) in SHEETS.items():
        ws = wb.create_sheet(name)
        ws["A1"], ws["A2"], ws["A3"] = MOCK_BANNER, title, note
        ws["A2"].font = bold
        headers = {"Summary": ["Figure", "Value", "Mock"],
                   "Canada": ["Month", "Retail sales", "E-commerce sales", "Total retail sales (incl. e-commerce)", "Mock"],
                   "Provinces_East": ["Province", "Retail sales", "Mock"],
                   "Provinces_West": ["Province", "Retail sales", "Mock"]}[name]
        for j, h in enumerate(headers):
            ws.cell(row=4, column=j + 1, value=h).font = bold
        mock_col = len(headers)
        for f in (f for f in figs if f["sheet"] == name):
            ws[f["cell"]] = f["formula"] or f["value"]
            row = int(f["cell"][1:])
            ws.cell(row=row, column=1, value=f["row_label"])
            ws.cell(row=row, column=mock_col, value=True)
        ws.column_dimensions["A"].width = 52
        for c in "BCD":
            ws.column_dimensions[c].width = 22
    wb.save(path)


def write_csv_copy(figs: list[dict], path) -> None:
    cols = ["sheet", "cell", "row_label", "column_label", "value", "formula", "sheet_title", "sheet_note", "mock"]
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for fig in figs:
            title, note = SHEETS[fig["sheet"]]
            w.writerow({"sheet": fig["sheet"], "cell": fig["cell"], "row_label": fig["row_label"],
                        "column_label": fig["column_label"], "value": fig["value"], "formula": fig["formula"] or "",
                        "sheet_title": title, "sheet_note": note, "mock": "true"})


def as_declared(figs: list[dict]) -> pd.DataFrame:
    """The workbook's level figures as contract rows, taking its own labels at
    their word. This is what the data tests run against."""
    rows = []
    for f in figs:
        c = f["claimed"]
        if c.get("measure"):
            continue
        rows.append({"figure_id": f["figure_id"], "ref_date": c["ref_date"], "geo": c["geo"],
                     "naics": "Retail trade [44-45]", "sales": c["sales"], "adjustment": c["adjustment"],
                     "uom": "Dollars", "scalar_factor": c["unit"], "value": int(f["value"]), "mock": True})
    return pd.DataFrame(rows)


def build(t: pd.DataFrame) -> dict:
    figs = build_figures(t)
    write_xlsx(figs, paths.DATA / "mock_workbook.xlsx")
    write_csv_copy(figs, paths.DATA / "mock_workbook.csv")
    out = {
        "mock": True,
        "note": MOCK_BANNER,
        "files": {"xlsx": "data/mock_workbook.xlsx", "csv": "data/mock_workbook.csv"},
        "sheets": {k: {"title": v[0], "note": v[1]} for k, v in SHEETS.items()},
        "figures": figs,
        "planted_errors": PLANTED_ERRORS,
        "september_headline": {
            "cell": "Summary!B5",
            "value_thousands": next(f for f in figs if f["figure_id"] == "Summary!B5")["value"],
        },
    }
    (paths.DATA / "mock_workbook.json").write_text(json.dumps(out, indent=2) + "\n", "utf-8")
    return out
