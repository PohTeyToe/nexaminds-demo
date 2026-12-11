"""Reconcile every workbook figure to the trusted Delta table with DuckDB SQL.

For each figure one SQL query lists the candidate trusted values that could
explain it (same coordinate, other adjustment, total plus e-commerce, an
earlier or later month, the figure as The Daily printed it, thousand times). Plain code then picks the first candidate that equals
the workbook value exactly, in a fixed order, and names the chip. Nothing here
reads the planted-error list."""
from __future__ import annotations

import re

import duckdb
import pandas as pd

from . import daily_refs, subset

CHIPS = ["match", "definition difference", "timing difference", "unit error", "unexplained"]
TOL_THOUSANDS = 0          # workbook values are exact copies; any difference is real
TOL_RATIO = 1e-9
TRUSTED_HYPOTHESES = ("same coordinate", "e-commerce / total")   # the trusted figure itself, not a rounded print of it


def _q(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def _shift(ref_date: str, months: int) -> str:
    y, m = map(int, ref_date.split("-"))
    k = y * 12 + (m - 1) - months
    return f"{k // 12:04d}-{k % 12 + 1:02d}"


def level_sql(fig: dict, lookback: int = 3) -> str:
    c, v = fig["claimed"], int(fig["value"])
    geo, sales, adj, m = _q(c["geo"]), _q(c["sales"]), _q(c["adjustment"]), _q(c["ref_date"])
    earliest, latest = _q(_shift(c["ref_date"], lookback)), _q(_shift(c["ref_date"], -lookback))
    total_plus_ecom = ""
    if c["sales"] == "Total retail sales":
        total_plus_ecom = f"""
  UNION ALL  -- e-commerce added on top of a total that already contains it
  SELECT 'total plus e-commerce, ' || lower(t.adjustment), 'definition difference', t.value + e.value,
         [t.csv_line, e.csv_line], [t.vector, e.vector], [t.coordinate, e.coordinate], t.ref_date, t.adjustment
  FROM statcan t JOIN statcan e USING (ref_date, geo, adjustment)
  WHERE t.sales = 'Total retail sales' AND e.sales = 'Retail e-commerce sales'
    AND t.geo = {geo} AND t.ref_date = {m}"""
    return f"""-- {fig['figure_id']}: workbook value {v:,} claims {c['geo']} | {c['sales']} | {c['adjustment']} | {c['ref_date']} | $ thousands
WITH candidates AS (
  SELECT 'same coordinate' AS hypothesis, 'match' AS chip, value AS expected,
         [csv_line] AS csv_lines, [vector] AS vectors, [coordinate] AS coordinates, ref_date, adjustment
  FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj} AND ref_date = {m}
  UNION ALL  -- the other seasonal adjustment, same month
  SELECT 'other adjustment: ' || lower(adjustment), 'definition difference', value,
         [csv_line], [vector], [coordinate], ref_date, adjustment
  FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment <> {adj} AND ref_date = {m}{total_plus_ecom}
  UNION ALL  -- an earlier month of the same series carried forward
  SELECT 'earlier month: ' || ref_date, 'timing difference', value,
         [csv_line], [vector], [coordinate], ref_date, adjustment
  FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj}
    AND ref_date < {m} AND ref_date >= {earliest}
  UNION ALL  -- a later month of the same series filed under this one
  SELECT 'later month: ' || ref_date, 'timing difference', value,
         [csv_line], [vector], [coordinate], ref_date, adjustment
  FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj}
    AND ref_date > {m} AND ref_date <= {latest}
  UNION ALL  -- the figure as The Daily printed it: rounded, or first published before a revision
  SELECT hypothesis, chip, printed_thousands,
         CAST([] AS BIGINT[]), CAST([] AS VARCHAR[]), CAST([] AS VARCHAR[]), ref_date, adjustment
  FROM (SELECT DISTINCT hypothesis, chip, printed_thousands, ref_date, adjustment FROM printed
        WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj} AND ref_date = {m})
  UNION ALL  -- dollars entered where thousands were declared
  SELECT 'dollars, not thousands', 'unit error', value * 1000,
         [csv_line], [vector], [coordinate], ref_date, adjustment
  FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj} AND ref_date = {m}
)
SELECT hypothesis, chip, expected, abs({v} - expected) AS difference,
       csv_lines, vectors, coordinates, ref_date, adjustment
FROM candidates
ORDER BY difference, hypothesis"""


def share_sql(fig: dict) -> str:
    c, v = fig["claimed"], float(fig["value"])
    m, adj = _q(c["ref_date"]), _q(c["adjustment"])
    return f"""-- {fig['figure_id']}: workbook value {v:.6f} claims e-commerce share of Canada retail sales | {c['adjustment']} | {c['ref_date']}
WITH t AS (SELECT * FROM statcan WHERE geo = 'Canada' AND sales = 'Total retail sales' AND ref_date = {m}),
     e AS (SELECT * FROM statcan WHERE geo = 'Canada' AND sales = 'Retail e-commerce sales' AND ref_date = {m}),
candidates AS (
  SELECT 'e-commerce / total' AS hypothesis, 'match' AS chip, e.value / t.value AS expected,
         [e.csv_line, t.csv_line] AS csv_lines, [e.vector, t.vector] AS vectors, [e.coordinate, t.coordinate] AS coordinates, t.ref_date, t.adjustment
  FROM t JOIN e USING (adjustment) WHERE t.adjustment = {adj}
  UNION ALL  -- denominator already counts e-commerce twice
  SELECT 'e-commerce / (total plus e-commerce)', 'definition difference', e.value / (t.value + e.value),
         [e.csv_line, t.csv_line], [e.vector, t.vector], [e.coordinate, t.coordinate], t.ref_date, t.adjustment
  FROM t JOIN e USING (adjustment) WHERE t.adjustment = {adj}
)
SELECT hypothesis, chip, expected, abs({v} - expected) AS difference,
       csv_lines, vectors, coordinates, ref_date, adjustment
FROM candidates
ORDER BY difference, hypothesis"""


PRIORITY = {"match": 0, "definition difference": 1, "timing difference": 2, "unit error": 3}


def classify(rows: list[dict], is_ratio: bool) -> dict | None:
    tol = TOL_RATIO if is_ratio else TOL_THOUSANDS
    hits = [r for r in rows if r["difference"] <= tol]
    if not hits:
        return None
    return sorted(hits, key=lambda r: PRIORITY[r["chip"]])[0]


def money(thousands: float) -> str:
    """75311406 -> '$75.3 billion (75,311,406 thousand)'."""
    k = int(round(thousands))
    short = f"${k / 1e6:.1f} billion" if k >= 1_000_000 else f"${k / 1e3:.1f} million"
    return f"{short} ({k:,} thousand)"


def plain_sentence(fig: dict, hit: dict | None, trusted: float | None) -> str:
    c = fig["claimed"]
    if hit is None:
        gap = "" if trusted is None else f" by {money(abs(fig['value'] - trusted))}"
        return f"Differs from Statistics Canada{gap} and no known cause fits. Ask the sheet's owner where it came from."
    h = hit["hypothesis"]
    if hit["chip"] == "match" and not h.startswith("rounded figure printed"):
        return "Matches Statistics Canada exactly."
    if h.startswith("other adjustment"):
        return (f"This is the unadjusted figure in a sheet labelled seasonally adjusted. "
                f"Use the seasonally adjusted value, {money(trusted)}.")
    if h.startswith("total plus e-commerce"):
        extra = " It also mixes in unadjusted figures." if "unadjusted" in h and c["adjustment"] != "Unadjusted" else ""
        return (f"E-commerce is already inside total retail sales; this cell adds it a second time.{extra} "
                f"Use {money(trusted)}.")
    if h.startswith("e-commerce / (total"):
        return f"The share divides by a total that counts e-commerce twice. The real share is {trusted:.1%}."
    if h.startswith(("earlier month", "later month")):
        other = h.split(": ")[1]
        return (f"This is {c['geo']}'s {daily_refs.month_name(other)} figure under a "
                f"{daily_refs.month_name(c['ref_date'])} header. Update it to {money(trusted)}.")
    printed = re.search(r"The Daily (\S+) \((.+?)\)", h)
    if printed and h.startswith("rounded figure printed"):
        return (f"This is the rounded figure The Daily printed on {printed[1]} ({printed[2]}); it agrees at that precision. "
                f"The exact value is {money(trusted)}.")
    if printed:
        return (f"This is the figure The Daily printed on {printed[1]} ({printed[2]}), before a revision. "
                f"Statistics Canada has revised it since; use {money(trusted)}.")
    if hit["chip"] == "unit error":
        return f"This sheet is in dollars, not thousands. Divide by 1,000 to get {money(trusted)}."
    return h


def run(con: duckdb.DuckDBPyConnection, figures: list[dict], delta_info: dict, csv_path, releases: dict) -> dict:
    results = []
    for fig in figures:
        is_ratio = fig["claimed"].get("measure") == "ecommerce_share"
        sql = share_sql(fig) if is_ratio else level_sql(fig)
        rows = con.execute(sql).fetchdf().to_dict("records")
        for r in rows:
            for k in ("csv_lines", "vectors", "coordinates"):
                r[k] = [x.item() if hasattr(x, "item") else x for x in list(r[k])]
            r["expected"] = float(r["expected"])
            r["difference"] = float(r["difference"])
        same = next((r for r in rows if r["hypothesis"] in TRUSTED_HYPOTHESES), None)
        trusted = same["expected"] if same else None
        hit = classify(rows, is_ratio)
        chip = hit["chip"] if hit else "unexplained"
        causes = [r["hypothesis"] for r in rows if r["difference"] <= (TOL_RATIO if is_ratio else TOL_THOUSANDS)]
        trace_rows = []   # (role, csv_line, vector, coordinate)
        for role, src in (("trusted figure", same), ("explains the workbook value", hit)):
            if src is None or (role != "trusted figure" and src is same):
                continue
            for n, vec, coord in zip(src["csv_lines"], src["vectors"], src["coordinates"]):
                if not any(t[1] == n and t[0] == role for t in trace_rows):
                    trace_rows.append((role, n, vec, coord))
        lines = subset.raw_lines(csv_path, [t[1] for t in trace_rows])
        c = fig["claimed"]
        series = ([("Canada", "Retail e-commerce sales"), ("Canada", "Total retail sales")] if is_ratio
                  else [(c["geo"], c["sales"])])
        refs = [r for geo, sales in series for r in _cited(con, releases, geo, sales, c["adjustment"], c["ref_date"])]
        if is_ratio:
            refs = [r for r in refs if r["kind"] == "sentence" and "e-commerce" in r["text"]]
        results.append({
            "figure_id": fig["figure_id"],
            "mock": True,
            "workbook_value": fig["value"],
            "trusted_value": trusted,
            "difference": None if trusted is None else fig["value"] - trusted,
            "unit": "ratio" if is_ratio else "CAD thousands",
            "chip": chip,
            "explained_by": hit["hypothesis"] if hit else None,
            "all_matching_hypotheses": causes,
            "sentence": plain_sentence(fig, hit, trusted),
            "candidates": rows,
            "trace": {
                "workbook_cell": {"cell": fig["figure_id"], "row_label": fig["row_label"],
                                  "column_label": fig["column_label"], "formula": fig["formula"], "value": fig["value"]},
                "transform": {
                    "claimed_coordinate": c,
                    "how_claimed": "Read from the sheet's unit note, the column header and the row label, taken at their word.",
                    "sql": sql,
                    "engine": "DuckDB over the Delta table, read through deltalake and Arrow",
                },
                "delta": {"table": delta_info["table_uri"], "version": delta_info["version"], "row_key": "csv_line",
                          "rows": [{"role": role, "csv_line": n} for role, n, _, _ in trace_rows]},
                "statcan": {"table": "20-10-0056-01", "file": "20100056.csv", "zip": "https://www150.statcan.gc.ca/n1/tbl/csv/20100056-eng.zip",
                            "rows": [{"role": role, "vector": vec, "coordinate": coord, "csv_line": n, "text": lines.get(n)}
                                     for role, n, vec, coord in trace_rows]},
                "daily": refs,
            },
        })
    counts = {k: sum(r["chip"] == k for r in results) for k in CHIPS}
    return {"mock_workbook": True, "delta_version": delta_info["version"], "chip_counts": counts,
            "figure_count": len(results), "figures": results}


def _cited(con: duckdb.DuckDBPyConnection, releases: dict, geo: str, sales: str, adjustment: str, ref_date: str) -> list[dict]:
    """The places The Daily prints this figure, each marked with whether the pinned
    table still agrees with it and, when it does not, the same revision note the tools give."""
    refs = daily_refs.refs_for(releases, geo, sales, adjustment, ref_date)
    if not refs:
        return []
    today = con.execute("SELECT value FROM statcan WHERE geo = ? AND sales = ? AND adjustment = ? AND ref_date = ?",
                        [geo, sales, adjustment, ref_date]).fetchone()[0]
    pinned = daily_refs.pinned_release(releases)
    out = []
    for r in refs:
        note = daily_refs.revision_note(r, int(today), pinned)
        out.append({**r, "agrees_with_today": note is None, **({"note": note} if note else {})})
    return out


PRINTED_COLUMNS = ["geo", "sales", "adjustment", "ref_date", "hypothesis", "chip", "printed_thousands"]


def connect(table: pd.DataFrame, printed: list[dict]) -> duckdb.DuckDBPyConnection:
    """statcan: the Delta table. printed: every figure The Daily prints (daily_refs.printed_figures)."""
    con = duckdb.connect()
    con.register("statcan_df", table)
    con.execute("CREATE TABLE statcan AS SELECT * FROM statcan_df")
    con.register("printed_df", pd.DataFrame(printed, columns=PRINTED_COLUMNS) if printed else pd.DataFrame(columns=PRINTED_COLUMNS))
    con.execute("CREATE TABLE printed AS SELECT * FROM printed_df")
    return con
