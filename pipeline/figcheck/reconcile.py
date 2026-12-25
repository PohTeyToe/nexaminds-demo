"""Reconcile every workbook figure to the trusted Delta table with DuckDB SQL.

For each figure one SQL query lists the candidate values that could explain it,
each with the precision it is known to: the trusted figure, the other seasonal
adjustment, total plus e-commerce, an earlier or later month, every figure The
Daily printed for that coordinate, and the number read as dollars, millions or
billions instead of thousands. Plain code then applies one rule (`decide`), the
same rule lib/causes.ts applies for explain_difference, on exact decimals
(figcheck/exact.py), and one function (`sentence`) says it in the same words.
Nothing here reads the planted-error list."""
from __future__ import annotations

import re

import duckdb
import pandas as pd

from . import daily_refs, exact, subset
from .daily_refs import grouped, money_diff, money_precision, month_name

CHIPS = ["match", "definition difference", "timing difference", "unit error", "unexplained"]
TRUSTED_HYPOTHESES = ("same coordinate", "e-commerce / total")   # the trusted figure itself, not a rounded print of it
FITS = ("exact", "within precision", "published only", "within tolerance")
SHIFT = {"thousands": 0, "dollars": -3, "millions": 3, "billions": 6, "ratio": 0}


def _q(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def _shift(ref_date: str, months: int) -> str:
    y, m = map(int, ref_date.split("-"))
    k = y * 12 + (m - 1) - months
    return f"{k // 12:04d}-{k % 12 + 1:02d}"


def read(v, reading: str):
    """The quoted number in thousands (or as a ratio) under a reading, exactly."""
    return exact.shift(v, SHIFT[reading])


def reading_precision(v, reading: str):
    """Half a unit of the last digit written, in thousands, when the number is read in a
    coarser unit: 75.3 read as billions is good to 50,000 thousand either way, 75311.00001
    read as millions to 0.005 thousand. Mirrors readingPrecision in lib/causes.ts."""
    return exact.shift(5, SHIFT[reading] - exact.decimals(v) - 1)


def level_sql(fig: dict, lookback: int = 3) -> str:
    c, v = fig["claimed"], exact.dec(fig["value"])
    geo, sales, adj, m = _q(c["geo"]), _q(c["sales"]), _q(c["adjustment"]), _q(c["ref_date"])
    earliest, latest = _q(_shift(c["ref_date"], lookback)), _q(_shift(c["ref_date"], -lookback))
    total_plus_ecom = ""
    if c["sales"] == "Total retail sales":
        total_plus_ecom = f"""
  UNION ALL  -- e-commerce added on top of a total that already contains it
  SELECT 2, 'total plus e-commerce, ' || lower(t.adjustment), 'definition difference', t.value + e.value, 0, 'thousands',
         [t.csv_line, e.csv_line], [t.vector, e.vector], [t.coordinate, e.coordinate], t.ref_date, t.adjustment, NULL, 'CSV lines ' || t.csv_line || ' + ' || e.csv_line
  FROM statcan t JOIN statcan e USING (ref_date, geo, adjustment)
  WHERE t.sales = 'Total retail sales' AND e.sales = 'Retail e-commerce sales'
    AND t.geo = {geo} AND t.ref_date = {m}"""
    this = f"FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj} AND ref_date = {m}"
    return f"""-- {fig['figure_id']}: workbook value {grouped(v)} claims {c['geo']} | {c['sales']} | {c['adjustment']} | {c['ref_date']} | $ thousands
-- Each candidate with the precision it is known to: 0 for exact table values. Plain code then
-- reads the value in each candidate's unit and compares, all in exact decimals.
WITH candidates AS (
  SELECT 0 AS rank, 'same coordinate' AS hypothesis, 'match' AS chip, value AS expected, 0 AS precision, 'thousands' AS reads_input_as,
         [csv_line] AS csv_lines, [vector] AS vectors, [coordinate] AS coordinates, ref_date, adjustment, NULL AS explain, 'CSV line ' || csv_line AS source
  {this}
  UNION ALL  -- the other seasonal adjustment, same month
  SELECT 1, 'other adjustment: ' || lower(adjustment), 'definition difference', value, 0, 'thousands',
         [csv_line], [vector], [coordinate], ref_date, adjustment, NULL, 'CSV line ' || csv_line
  FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment <> {adj} AND ref_date = {m}{total_plus_ecom}
  UNION ALL  -- an earlier month of the same series carried forward
  SELECT 3, 'earlier month: ' || ref_date, 'timing difference', value, 0, 'thousands',
         [csv_line], [vector], [coordinate], ref_date, adjustment, NULL, 'CSV line ' || csv_line
  FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj}
    AND ref_date < {m} AND ref_date >= {earliest}
  UNION ALL  -- a later month of the same series filed under this one
  SELECT 4, 'later month: ' || ref_date, 'timing difference', value, 0, 'thousands',
         [csv_line], [vector], [coordinate], ref_date, adjustment, NULL, 'CSV line ' || csv_line
  FROM statcan WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj}
    AND ref_date > {m} AND ref_date <= {latest}
  UNION ALL  -- the figure as The Daily printed it: rounded, or first published before a revision
  SELECT 5, hypothesis, chip, printed_thousands, precision_thousands, 'thousands',
         CAST([] AS BIGINT[]), CAST([] AS VARCHAR[]), CAST([] AS VARCHAR[]), ref_date, adjustment, explain, string_agg(label, '; ' ORDER BY label)
  FROM printed WHERE geo = {geo} AND sales = {sales} AND adjustment = {adj} AND ref_date = {m}
  GROUP BY ALL
  UNION ALL  -- dollars entered where thousands were declared
  SELECT 6, 'dollars, not thousands', 'unit error', value, 0, 'dollars', [csv_line], [vector], [coordinate], ref_date, adjustment, NULL, 'CSV line ' || csv_line
  {this}
  UNION ALL  -- millions, as Table 1 prints them, good to half the last digit written ({exact.decimals(v)} decimals)
  SELECT 7, 'millions, not thousands', 'unit error', value, '{exact.plain(reading_precision(v, "millions"))}', 'millions', [csv_line], [vector], [coordinate], ref_date, adjustment, NULL, 'CSV line ' || csv_line
  {this}
  UNION ALL  -- billions, as the headline prints them, good to half the last digit written
  SELECT 8, 'billions, not thousands', 'unit error', value, '{exact.plain(reading_precision(v, "billions"))}', 'billions', [csv_line], [vector], [coordinate], ref_date, adjustment, NULL, 'CSV line ' || csv_line
  {this}
)
SELECT rank, hypothesis, chip, expected, CAST(precision AS VARCHAR) AS precision, reads_input_as,
       source, csv_lines, vectors, coordinates, ref_date, adjustment, explain
FROM candidates
ORDER BY rank, hypothesis"""


def share_sql(fig: dict) -> str:
    """A share is the double a sheet computes for e / t, compared as written (its shortest
    round-trip digits) with the workbook's value, so a copy of it fits exactly."""
    c = fig["claimed"]
    m, adj = _q(c["ref_date"]), _q(c["adjustment"])
    return f"""-- {fig['figure_id']}: workbook value {exact.plain(fig['value'])} claims e-commerce share of Canada retail sales | {c['adjustment']} | {c['ref_date']}
WITH t AS (SELECT * FROM statcan WHERE geo = 'Canada' AND sales = 'Total retail sales' AND ref_date = {m}),
     e AS (SELECT * FROM statcan WHERE geo = 'Canada' AND sales = 'Retail e-commerce sales' AND ref_date = {m}),
candidates AS (
  SELECT 0 AS rank, 'e-commerce / total' AS hypothesis, 'match' AS chip, e.value / t.value AS expected, 0 AS precision, 'ratio' AS reads_input_as,
         [e.csv_line, t.csv_line] AS csv_lines, [e.vector, t.vector] AS vectors, [e.coordinate, t.coordinate] AS coordinates, t.ref_date, t.adjustment,
         'CSV lines ' || e.csv_line || ' / ' || t.csv_line AS source
  FROM t JOIN e USING (adjustment) WHERE t.adjustment = {adj}
  UNION ALL  -- denominator already counts e-commerce twice
  SELECT 1, 'e-commerce / (total plus e-commerce)', 'definition difference', e.value / (t.value + e.value), 0, 'ratio',
         [e.csv_line, t.csv_line], [e.vector, t.vector], [e.coordinate, t.coordinate], t.ref_date, t.adjustment,
         'CSV lines ' || e.csv_line || ' / (' || t.csv_line || ' + ' || e.csv_line || ')'
  FROM t JOIN e USING (adjustment) WHERE t.adjustment = {adj}
)
SELECT rank, hypothesis, chip, expected, CAST(precision AS VARCHAR) AS precision, reads_input_as,
       source, csv_lines, vectors, coordinates, ref_date, adjustment
FROM candidates
ORDER BY rank, hypothesis"""


def fit(difference, precision, tolerance) -> str | None:
    """How a candidate fits: exactly (no precision, no tolerance needed), within the
    precision it is known to, within the caller's tolerance on top, or not at all.
    Exact comparisons. Mirrors fit() in lib/causes.ts."""
    if difference == 0 and precision == 0:
        return "exact"
    if difference <= precision:
        return "within precision"
    if difference <= exact.add(precision, tolerance):
        return "within tolerance"
    return None


def decide(value, rows: list[dict], tolerance=0) -> tuple[dict | None, list[dict], list[dict]]:
    """Rank explanations of a workbook cell with exact decimal arithmetic.
    A release can identify the published number but cannot widen the tolerance.
    A zero reads the same in every unit, so it is never evidence of a unit
    error: those readings are removed from `rows`.
    Break ties by table order and report all of them. Mirrors the bare-number
    rules in lib/causes.ts. Returns (hit, ties, fits) and annotates each row."""
    v, tol = exact.dec(value), exact.dec(tolerance)
    if v == 0:
        rows[:] = [r for r in rows if not SHIFT[r["reads_input_as"]]]
    for r in rows:
        r["expected"], r["precision"] = exact.dec(r["expected"]), exact.dec(r["precision"])
        r["difference"] = exact.sub(read(v, r["reads_input_as"]), r["expected"]).copy_abs()  # copy_abs: exact; builtin abs() rounds to 28 digits
        # A printed number can explain the source, never widen the input tolerance.
        if r.get("rank") == 5:
            current = r["chip"] == "match"
            table_fits = current and v == rows[0]["expected"]
            r["fit"] = "published only" if not r["difference"] and not table_fits else None
            if r["fit"] and current:
                r["chip"] = "rounded publication"
        else:
            r["fit"] = fit(r["difference"], r["precision"], tol)
    fits = [r for r in rows if r["fit"]]
    if not fits:
        return None, [], []
    best = min(fits, key=lambda r: (FITS.index(r["fit"]), r["difference"]))
    ties = [r for r in fits if r["fit"] == best["fit"] and r["difference"] == best["difference"]]
    return ties[0], ties[1:], fits


def cause_phrase(h: str) -> str:
    """A cause in plain words. Mirrors causePhrase in lib/causes.ts."""
    fixed = {"same coordinate": "Statistics Canada's figure", "e-commerce / total": "the real e-commerce share",
             "e-commerce / (total plus e-commerce)": "e-commerce divided by a total that counts it twice"}
    if h in fixed:
        return fixed[h]
    for pattern, phrase in (
            (r"^(dollars|millions|billions), not thousands$", lambda m: f"the figure in {m[1]} instead of thousands"),
            (r"^other adjustment: (.+)$", lambda m: f"the {m[1]} figure"),
            (r"^total plus e-commerce, (.+)$", lambda m: f"total plus e-commerce, both {m[1]}"),
            (r"^(?:earlier|later) month: (\d{4}-\d{2})$", lambda m: f"the {month_name(m[1])} figure"),
            (r"^rounded figure printed in The Daily (\S+) \((.+)\)$", lambda m: f"the rounded figure The Daily printed on {m[1]}, {m[2]}"),
            (r"^first-published figure in The Daily (\S+) \((.+)\), revised since$", lambda m: f"the figure first published on {m[1]}, {m[2]}, since revised"),
            (r"^figure printed in The Daily (\S+) \((.+)\), revised since$", lambda m: f"the figure The Daily printed on {m[1]}, {m[2]}, since revised")):
        m = re.match(pattern, h)
        if m:
            return phrase(m)
    return h


def money_long(thousands) -> str:
    """75311406 -> '$75.3 billion (75,311,406 thousand)'."""
    return f"{daily_refs.money(thousands)} ({grouped(thousands)} thousand)"


def sentence(c: dict, value, trusted, hit: dict | None, ties: list[dict], others: int, tolerance=0,
             explain: str | None = None, unit: str = "CAD thousands") -> str:
    """One sentence a business user can act on, from the claim, the fit and the cause alone.
    `explain` is what daily_refs.annotate wrote for a printed figure. `others` counts the
    other causes that fit, ties aside. Mirrors sentence() in lib/causes.ts; the share
    branches are the pipeline's own (the tools take levels only)."""
    if hit is None:
        if trusted is None:
            return "No known cause fits, and the table has no figure to compare it with. Ask the sheet's owner where it came from."
        if unit == "ratio":
            return (f"Differs from Statistics Canada's share by {exact.plain(exact.sub(value, trusted).copy_abs())}: "
                    f"{exact.plain(value)} against {exact.plain(trusted)}. No known cause fits; ask the sheet's owner where it came from.")
        return (f"Differs from Statistics Canada by {money_diff(exact.sub(value, trusted))}: {grouped(value)} against "
                f"{grouped(trusted)} thousand. No known cause fits; ask the sheet's owner where it came from.")
    # The same figure printed twice is not a second cause; a tie with another chip is.
    tie = "".join(f" It fits {cause_phrase(t['hypothesis'])} equally well, so the cause is not settled." for t in ties if t["chip"] != hit["chip"])
    h = hit["hypothesis"]
    if hit["chip"] == "rounded publication":
        dollars = exact.grouped(exact.shift(exact.sub(value, trusted).copy_abs(), 3))
        return (f"This equals the rounded published figure. It differs from the official amount of "
                f"{grouped(trusted)} CAD thousands by ${dollars}.")
    if hit["fit"] == "within tolerance":
        same = h == "same coordinate"
        return (f"Not an exact match: it is {money_diff(hit['difference'])} from {cause_phrase(h)}"
                + (f", {money_long(trusted)}" if same else f" ({grouped(hit['expected'])} thousand)")
                + f", inside your tolerance of {money_diff(tolerance)}."
                + (f" {others} other cause{'s are' if others > 1 else ' is'} also inside that tolerance, so it does not settle the cause." if others > 0 else "")
                + tie + ("" if same else f" Statistics Canada's figure is {money_long(trusted)}."))
    if explain:
        return f"{explain} {'The exact value is' if hit['chip'] == 'match' else 'Use'} {money_long(trusted)}.{tie}"
    if h in TRUSTED_HYPOTHESES:
        return f"Matches Statistics Canada exactly.{tie}"
    if h.startswith("other adjustment"):
        is_, claims = (("unadjusted", "seasonally adjusted") if c["adjustment"] == "Seasonally adjusted"
                       else ("seasonally adjusted", "unadjusted"))
        return f"This is the {is_} figure, but it claims to be {claims}. Use the {claims} value, {money_long(trusted)}.{tie}"
    if h.startswith("total plus e-commerce"):
        extra = " It also mixes in unadjusted figures." if h.endswith("unadjusted") and c["adjustment"] != "Unadjusted" else ""
        return f"E-commerce is already inside total retail sales; this number adds it a second time.{extra} Use {money_long(trusted)}.{tie}"
    if h.startswith("e-commerce / (total"):
        return f"The share divides by a total that counts e-commerce twice. The real share is {float(trusted):.1%}.{tie}"
    if h.startswith(("earlier month", "later month")):
        return (f"This is {c['geo']}'s {month_name(h.split(': ')[1])} figure under the {month_name(c['ref_date'])} label. "
                f"Update it to {money_long(trusted)}.{tie}")
    if h == "dollars, not thousands":
        return f"This number is in dollars, not thousands. Divide by 1,000 to get {money_long(trusted)}.{tie}"
    return (f"This is Statistics Canada's figure written in {hit['reads_input_as']} ({exact.plain(value)}), not thousands. "
            f"At the digits written it agrees, good to {money_precision(hit['precision'])} either way. In thousands it is {grouped(trusted)}.{tie}")


def run(con: duckdb.DuckDBPyConnection, figures: list[dict], delta_info: dict, csv_path, releases: dict,
        tolerance_thousands=0) -> dict:
    """`tolerance_thousands` applies to levels; a share has none (a tolerance in thousands means nothing for a ratio)."""
    results = []
    for fig in figures:
        is_ratio = fig["claimed"].get("measure") == "ecommerce_share"
        sql = share_sql(fig) if is_ratio else level_sql(fig)
        rows = con.execute(sql).fetchdf().to_dict("records")
        explains: dict[str, str | None] = {}
        for r in rows:
            for k in ("csv_lines", "vectors", "coordinates"):
                r[k] = [x.item() if hasattr(x, "item") else x for x in list(r[k])]
            explain = r.pop("explain", None)
            explains[r["hypothesis"]] = explain if isinstance(explain, str) else None
        unit = "ratio" if is_ratio else "CAD thousands"
        tol = 0 if is_ratio else tolerance_thousands
        hit, ties, fits = decide(fig["value"], rows, tol)
        same = next((r for r in rows if r["hypothesis"] in TRUSTED_HYPOTHESES), None)
        trusted = same["expected"] if same else None
        chip = hit["chip"] if hit else "unexplained"
        said = sentence(fig["claimed"], fig["value"], trusted, hit, ties, len(fits) - 1 - len(ties), tol,
                        explains.get(hit["hypothesis"]) if hit else None, unit)
        for r in rows:   # JSON numbers, from the exact values
            del r["rank"]
            r.update(expected=float(r["expected"]), precision=float(r["precision"]), difference=float(r["difference"]))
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
            "trusted_value": None if trusted is None else float(trusted),
            "difference": None if trusted is None else float(exact.sub(fig["value"], trusted)),
            "unit": unit,
            "chip": chip,
            "explained_by": hit["hypothesis"] if hit else None,
            "fit": hit["fit"] if hit else None,
            "ties": [t["hypothesis"] for t in ties],
            "sentence": said,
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
    keep = ("release_date", "url", "first_published", "kind", "id", "label", "text", "printed", "printed_unit", "flag")
    return [{**{k: r[k] for k in keep}, "agrees_with_today": r["agrees_with_today"], **({"note": r["note"]} if r["note"] else {})}
            for r in daily_refs.annotate(refs, ref_date, int(today), daily_refs.pinned_release(releases))]


PRINTED_COLUMNS = ["geo", "sales", "adjustment", "ref_date", "hypothesis", "chip", "printed_thousands", "precision_thousands", "explain", "label"]


def connect(table: pd.DataFrame, printed: list[dict]) -> duckdb.DuckDBPyConnection:
    """statcan: the Delta table. printed: every figure The Daily prints (daily_refs.printed_figures)."""
    con = duckdb.connect()
    con.register("statcan_df", table)
    con.execute("CREATE TABLE statcan AS SELECT * FROM statcan_df")
    con.register("printed_df", pd.DataFrame(printed, columns=PRINTED_COLUMNS) if printed else pd.DataFrame(columns=PRINTED_COLUMNS))
    con.execute("CREATE TABLE printed AS SELECT * FROM printed_df")
    return con
