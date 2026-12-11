"""Reconcile every workbook figure to the trusted Delta table with DuckDB SQL.

For each figure one SQL query lists the candidate values that could explain it,
each with the precision it is known to: the trusted figure, the other seasonal
adjustment, total plus e-commerce, an earlier or later month, every figure The
Daily printed for that coordinate, and the number read as dollars, millions or
billions instead of thousands. Plain code then applies one rule (`decide`), the
same rule lib/causes.ts applies for explain_difference. Nothing here reads the
planted-error list."""
from __future__ import annotations

import duckdb
import pandas as pd

from . import daily_refs, subset

CHIPS = ["match", "definition difference", "timing difference", "unit error", "unexplained"]
TOLERANCE = {"CAD thousands": 0, "ratio": 1e-9}   # workbook levels are exact copies; a ratio carries float rounding
TRUSTED_HYPOTHESES = ("same coordinate", "e-commerce / total")   # the trusted figure itself, not a rounded print of it
FITS = ("exact", "within precision", "within tolerance")


def _q(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def _shift(ref_date: str, months: int) -> str:
    y, m = map(int, ref_date.split("-"))
    k = y * 12 + (m - 1) - months
    return f"{k // 12:04d}-{k % 12 + 1:02d}"


def decimals(v: float) -> int:
    """Digits typed after the point: 75.3 -> 1, 75311 -> 0. Mirrors decimals() in lib/causes.ts."""
    for d in range(7):
        x = v * 10 ** d
        if abs(round(x) - x) < 1e-9 * max(1.0, abs(x)):
            return d
    return 7


def reading_precision(v: float, thousands_per_unit: float) -> float:
    """Half a unit of the last digit typed, in thousands, when the number is read in a
    coarser unit: 75.3 read as billions is good to 50,000 thousand either way."""
    return 0.5 * 10 ** -decimals(v) * thousands_per_unit


def level_sql(fig: dict, lookback: int = 3) -> str:
    c, v = fig["claimed"], fig["value"]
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
    return f"""-- {fig['figure_id']}: workbook value {v:,} claims {c['geo']} | {c['sales']} | {c['adjustment']} | {c['ref_date']} | $ thousands
WITH reading(reads_input_as, input) AS (  -- the number as declared, and read in another unit
  VALUES ('thousands', {v!r}::DOUBLE), ('dollars', {v!r}::DOUBLE / 1000), ('millions', {v!r}::DOUBLE * 1000), ('billions', {v!r}::DOUBLE * 1000000)
),
candidates AS (  -- each with the precision it is known to: 0 for exact table values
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
  UNION ALL  -- millions, as Table 1 prints them, good to half the last digit typed
  SELECT 7, 'millions, not thousands', 'unit error', value, {reading_precision(v, 1e3)}, 'millions', [csv_line], [vector], [coordinate], ref_date, adjustment, NULL, 'CSV line ' || csv_line
  {this}
  UNION ALL  -- billions, as the headline prints them, good to half the last digit typed
  SELECT 8, 'billions, not thousands', 'unit error', value, {reading_precision(v, 1e6)}, 'billions', [csv_line], [vector], [coordinate], ref_date, adjustment, NULL, 'CSV line ' || csv_line
  {this}
)
SELECT rank, hypothesis, chip, expected, precision, reads_input_as, CAST(abs(input - expected) AS DOUBLE) AS difference,
       source, csv_lines, vectors, coordinates, ref_date, adjustment, explain
FROM candidates JOIN reading USING (reads_input_as)
ORDER BY rank, hypothesis"""


def share_sql(fig: dict) -> str:
    c, v = fig["claimed"], float(fig["value"])
    m, adj = _q(c["ref_date"]), _q(c["adjustment"])
    return f"""-- {fig['figure_id']}: workbook value {v:.6f} claims e-commerce share of Canada retail sales | {c['adjustment']} | {c['ref_date']}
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
SELECT rank, hypothesis, chip, expected, precision, reads_input_as, abs({v} - expected) AS difference,
       source, csv_lines, vectors, coordinates, ref_date, adjustment
FROM candidates
ORDER BY rank, hypothesis"""


def fit(difference: float, precision: float, tolerance: float) -> str | None:
    """How a candidate fits: exactly (no precision, no tolerance needed), within the
    precision it is known to, within the caller's tolerance on top, or not at all."""
    if difference == 0 and precision == 0:
        return "exact"
    if difference <= precision:
        return "within precision"
    if difference <= precision + tolerance:
        return "within tolerance"
    return None


def decide(rows: list[dict], tolerance: float) -> tuple[dict | None, list[dict]]:
    """The one rule. A candidate fits when |input - candidate| <= its precision + the
    tolerance. An exact fit beats a fit at the candidate's precision, which beats a
    fit that needs the tolerance; among equals the smallest difference wins, and
    candidates at the same difference are ties, all reported. Rows come in table
    order (rank, hypothesis), which breaks a tie. Mirrors decide() in lib/causes.ts."""
    for r in rows:
        r["fit"] = fit(r["difference"], r["precision"], tolerance)
    fits = [r for r in rows if r["fit"]]
    if not fits:
        return None, []
    best = min(fits, key=lambda r: (FITS.index(r["fit"]), r["difference"]))
    ties = [r for r in fits if r["fit"] == best["fit"] and r["difference"] == best["difference"]]
    return ties[0], ties[1:]


def money(thousands: float) -> str:
    """75311406 -> '$75.3 billion (75,311,406 thousand)'."""
    return f"{daily_refs.money(thousands)} ({daily_refs.grouped(thousands)} thousand)"


def plain_sentence(fig: dict, hit: dict | None, ties: list[dict], trusted: float | None, explain: str | None = None) -> str:
    """One sentence a business user can act on. `explain` is what daily_refs.annotate wrote for a printed figure."""
    c = fig["claimed"]
    if hit is None:
        gap = "" if trusted is None else (f" by {daily_refs.money_diff(fig['value'] - trusted)} "
                                          f"({daily_refs.grouped(fig['value'])} against {daily_refs.grouped(trusted)} thousand)")
        return f"Differs from Statistics Canada{gap} and no known cause fits. Ask the sheet's owner where it came from."
    # The same figure printed twice is not a second cause; a tie with another chip is.
    tie = "".join(f" It fits {t['hypothesis']} equally well, so the cause is not settled." for t in ties if t["chip"] != hit["chip"])
    h = hit["hypothesis"]
    if h in TRUSTED_HYPOTHESES:
        return "Matches Statistics Canada exactly." + tie
    if h.startswith("other adjustment"):
        return (f"This is the unadjusted figure in a sheet labelled seasonally adjusted. "
                f"Use the seasonally adjusted value, {money(trusted)}.{tie}")
    if h.startswith("total plus e-commerce"):
        extra = " It also mixes in unadjusted figures." if "unadjusted" in h and c["adjustment"] != "Unadjusted" else ""
        return (f"E-commerce is already inside total retail sales; this cell adds it a second time.{extra} "
                f"Use {money(trusted)}.{tie}")
    if h.startswith("e-commerce / (total"):
        return f"The share divides by a total that counts e-commerce twice. The real share is {trusted:.1%}.{tie}"
    if h.startswith(("earlier month", "later month")):
        other = h.split(": ")[1]
        return (f"This is {c['geo']}'s {daily_refs.month_name(other)} figure under the "
                f"{daily_refs.month_name(c['ref_date'])} header. Update it to {money(trusted)}.{tie}")
    if explain:
        return f"{explain} {'The exact value is' if hit['chip'] == 'match' else 'Use'} {money(trusted)}.{tie}"
    unit = h.split(",")[0]
    if unit == "dollars":
        return f"This sheet is in dollars, not thousands. Divide by 1,000 to get {money(trusted)}.{tie}"
    return (f"This is Statistics Canada's figure written in {unit} ({fig['value']:g}), not thousands. At the digits written it agrees, "
            f"good to {daily_refs.money(hit['precision'])} either way. In thousands it is {daily_refs.grouped(trusted)}.{tie}")


def run(con: duckdb.DuckDBPyConnection, figures: list[dict], delta_info: dict, csv_path, releases: dict) -> dict:
    results = []
    for fig in figures:
        is_ratio = fig["claimed"].get("measure") == "ecommerce_share"
        sql = share_sql(fig) if is_ratio else level_sql(fig)
        rows = con.execute(sql).fetchdf().to_dict("records")
        explains: dict[str, str | None] = {}
        for r in rows:
            for k in ("csv_lines", "vectors", "coordinates"):
                r[k] = [x.item() if hasattr(x, "item") else x for x in list(r[k])]
            r["expected"] = float(r["expected"])
            r["precision"] = float(r["precision"])
            r["difference"] = round(float(r["difference"]), 9 if is_ratio else 6)
            del r["rank"]
            explain = r.pop("explain", None)
            explains[r["hypothesis"]] = explain if isinstance(explain, str) else None
        same = next((r for r in rows if r["hypothesis"] in TRUSTED_HYPOTHESES), None)
        trusted = same["expected"] if same else None
        unit = "ratio" if is_ratio else "CAD thousands"
        hit, ties = decide(rows, TOLERANCE[unit])
        chip = hit["chip"] if hit else "unexplained"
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
            "unit": unit,
            "chip": chip,
            "explained_by": hit["hypothesis"] if hit else None,
            "fit": hit["fit"] if hit else None,
            "ties": [t["hypothesis"] for t in ties],
            "sentence": plain_sentence(fig, hit, ties, trusted, explains.get(hit["hypothesis"]) if hit else None),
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
