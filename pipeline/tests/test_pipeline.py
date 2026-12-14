"""Tests of the pipeline's real behaviour: tracing, Delta versions, the
reconciler's classification, the generated tests, and the checks on Claude."""
import csv
import json
import re

import pandas as pd
import pytest
from openpyxl import load_workbook

from fractions import Fraction

from figcheck import (ai_checks, checks, daily_refs, datasets, delta_store, exact, paths, reconcile, sources,
                      subset, workbook)


# ---------- source and subset ----------

def test_every_row_traces_to_its_csv_line(table):
    """csv_line points at the exact line of the original file holding the row."""
    lines = subset.raw_lines(sources.csv_path(), table.csv_line.tolist())
    for r in table.itertuples():
        f = next(csv.reader([lines[r.csv_line]]))
        assert (f[0], f[1], f[4], f[5], f[10], f[11], int(f[12])) == (
            r.ref_date, r.geo, r.sales, r.adjustment, r.vector, r.coordinate, r.value), r.csv_line


def test_subset_shape(table):
    assert len(table) == 990   # 14 geographies x 33 months x 2 adjustments + Canada e-commerce x 33 x 2
    assert table.ref_date.min() == "2024-01" and table.ref_date.max() == "2026-09"
    assert table.groupby(["ref_date", "geo", "sales", "adjustment"]).size().max() == 1


def test_september_matches_the_daily(out):
    t = {f["id"]: f for f in out["trusted_figures.json"]["figures"]}
    assert t["canada_total_sa_2026_09"]["value"] == 75311406
    assert t["canada_total_sa_2026_09"]["daily_value"] == 75.3
    assert t["canada_ecommerce_sa_2026_09"]["value"] == 5682489
    assert t["canada_ecommerce_sa_2026_09"]["daily_value"] == 5.7
    assert out["trusted_figures.json"]["all_equal_daily"]


def test_daily_text_is_clean():
    for rel in paths.RELEASES.values():
        txt = (paths.SOURCES / f"{rel['slug']}.txt").read_text("utf-8")
        assert "\xa0" not in txt and "<" not in txt
        assert re.search(r"Retail sales (increased|decreased) [\d.]+% to \$[\d.]+ billion", txt)


def test_table1_cites_level_columns_only():
    """'September 2025 to September 2026' is a % change column; it must not be read as September 2025's level."""
    nov = daily_refs.load_releases()["2026-11-20"]
    cols = [nov["table1"]["columns"][j] for j, _, _ in daily_refs.level_columns(nov["table1"])]
    assert cols == ["September 2025", "August 2026 r", "September 2026 p"]
    refs = daily_refs.refs_for(daily_refs.load_releases(), "Canada", "Total retail sales", "Seasonally adjusted", "2025-09")
    assert [(r["id"], r["printed"], r["printed_unit"]) for r in refs] == [("Table 1, Canada, September 2025", 70059.0, "CAD millions")]


def test_release_status_comes_from_the_source_flags(table):
    status = table.groupby("ref_date").release_status.agg(set).to_dict()
    assert status["2026-09"] == {"provisional"} and status["2026-08"] == {"revised"}
    assert all(v == {"subject to revision"} for m, v in status.items() if m < "2026-08")
    assert "final" not in set(table.release_status)       # nothing in the source marks a month final
    with pytest.raises(ValueError, match="preliminary"):
        subset.release_status(pd.Series(["2026-08", "2026-09"]), {"2026-08": "p"})


def test_only_the_p_column_counts_as_first_published(out):
    rev = out["revision.json"]
    assert {r["ref_date"] for r in rev["by_geography"]} == {"2026-08"}
    assert all(r["first_published_column"] == "August 2026 p" for r in rev["by_geography"])
    assert [(x["column"], x["ref_date"]) for x in rev["not_first_published"]] == [("July 2026 r", "2026-07")]


def test_extract_follows_the_zip(tmp_path, monkeypatch):
    """A refresh that brings a new zip re-extracts instead of keeping the old CSV."""
    import zipfile
    monkeypatch.setattr(paths, "SOURCES", tmp_path / "sources")
    monkeypatch.setattr(paths, "CACHE", tmp_path / "cache")
    (tmp_path / "sources").mkdir()

    def pin(text):
        with zipfile.ZipFile(sources.pinned_zip(), "w") as z:
            for n in sources.CSV_NAMES:
                z.writestr(n, text)
        return sources._sha256(sources.pinned_zip().read_bytes())

    sha_a = pin("old release\n")
    assert sources.ensure_extracted(sha_a).read_text() == "old release\n"
    sha_b = pin("new release\n")
    assert sources.ensure_extracted(sha_b).read_text() == "new release\n"
    with pytest.raises(ValueError, match="differs from retrieval.json"):
        sources.ensure_extracted(sha_a)


# ---------- Delta ----------

def test_delta_writes_a_new_version_only_when_the_rows_change(tmp_path, monkeypatch, table):
    monkeypatch.setattr(paths, "DELTA", tmp_path / "t")
    a = delta_store.write_if_changed(table, "sha-a", "u", "r")
    b = delta_store.write_if_changed(table, "sha-a", "u", "r")
    assert (a["version"], a["written_this_run"], b["version"], b["written_this_run"]) == (0, True, 0, False)
    changed = table.assign(value=table.value + 1)
    c = delta_store.write_if_changed(changed, "sha-b", "u", "r")
    assert c["version"] == 1
    assert delta_store.read(0).value.sum() == table.value.sum()     # time travel keeps the old vintage
    assert delta_store.read(1).value.sum() == changed.value.sum()
    # Same source file, but the code now derives a column differently: a new version, not a stale one.
    relabelled = changed.assign(release_status="subject to revision")
    d = delta_store.write_if_changed(relabelled, "sha-b", "u", "r")
    assert (d["version"], d["written_this_run"]) == (2, True)
    assert set(delta_store.read(2).release_status) == {"subject to revision"}


def test_delta_commit_records_the_source(out):
    d = out["delta_commit.json"]
    assert d["commit"]["source_sha256"] == out["statcan_subset.json"]["source"]["sha256"]
    assert d["row_count"] == 990


# ---------- workbook ----------

def test_workbook_every_record_is_mock(out):
    wb = load_workbook(paths.DATA / "mock_workbook.xlsx")
    for ws in wb.worksheets:
        assert str(ws["A1"].value).startswith("MOCK")
        mock_col = [c.column for c in ws[4] if c.value == "Mock"][0]
        for row in range(5, ws.max_row + 1):
            if ws.cell(row=row, column=2).value is not None:
                assert ws.cell(row=row, column=mock_col).value is True
    with open(paths.DATA / "mock_workbook.csv", encoding="utf-8") as f:
        assert {r["mock"] for r in csv.DictReader(f)} == {"true"}
    assert all(f["mock"] for f in out["mock_workbook.json"]["figures"])


def test_headline_is_total_plus_ecommerce(out):
    wbv = out["mock_workbook.json"]["september_headline"]["value_thousands"]
    assert wbv == 75311406 + 5682489
    h = out["headline.json"]["gap"]
    assert h["gap"]["value"] == h["ecommerce_september"]["value"] and h["gap_equals_ecommerce"]["value"] is True


# ---------- reconciliation ----------

EXPECTED_CHIP = {"definition": "definition difference", "unit": "unit error", "timing": "timing difference"}


def test_each_planted_error_gets_the_right_chip(out):
    by = {f["figure_id"]: f for f in out["reconciliation.json"]["figures"]}
    planted = {}
    for p in out["mock_workbook.json"]["planted_errors"]:
        for c in p["cells"]:
            planted.setdefault(c, set()).add(p["kind"])
    for cell, kinds in planted.items():
        assert by[cell]["chip"] in {EXPECTED_CHIP[k] for k in kinds}, (cell, by[cell]["chip"])
    for fid, f in by.items():
        if fid not in planted:
            assert f["chip"] == "match", fid


def test_reconciler_never_reads_the_planted_list():
    src = (paths.PIPELINE / "figcheck" / "reconcile.py").read_text("utf-8")
    assert "planted" not in src.lower().replace("planted-error list", "")


def test_an_unknown_error_is_unexplained(table, out):
    """A typo matches no known cause, so it must not be forced into a chip."""
    fig = {"figure_id": "X!B1", "row_label": "Ontario", "column_label": "Retail sales", "formula": None,
           "value": 28717773, "mock": True,
           "claimed": {"geo": "Ontario", "sales": "Total retail sales", "adjustment": "Seasonally adjusted",
                       "ref_date": "2026-09", "unit": "thousands"}}
    rel = daily_refs.load_releases()
    r = reconcile.run(reconcile.connect(table, daily_refs.printed_figures(table, rel)), [fig], out["delta_commit.json"],
                      sources.csv_path(), rel)
    assert r["figures"][0]["chip"] == "unexplained"
    assert r["figures"][0]["difference"] == 36


def _claim(value, geo, month, sales="Total retail sales"):
    return {"figure_id": "X!B1", "row_label": geo, "column_label": "Retail sales", "formula": None, "value": value, "mock": True,
            "claimed": {"geo": geo, "sales": sales, "adjustment": "Seasonally adjusted", "ref_date": month, "unit": "thousands"}}


def _run(table, out, *figs):
    rel = daily_refs.load_releases()
    con = reconcile.connect(table, daily_refs.printed_figures(table, rel))
    return {f["workbook_value"]: f for f in reconcile.run(con, list(figs), out["delta_commit.json"], sources.csv_path(), rel)["figures"]}


# One row per cause: (value, geo, month, sales, chip, cause, fit). Every cause the engine knows appears here.
CAUSES = [
    (75311406, "Canada", "2026-09", "Total retail sales", "match", "same coordinate", "exact"),
    (75340101, "Canada", "2026-09", "Total retail sales", "definition difference", "other adjustment: unadjusted", "exact"),
    (80993895, "Canada", "2026-09", "Total retail sales", "definition difference", "total plus e-commerce, seasonally adjusted", "exact"),
    (16293287, "Quebec", "2026-09", "Total retail sales", "timing difference", "earlier month: 2026-08", "exact"),
    (16431182, "Quebec", "2026-08", "Total retail sales", "timing difference", "later month: 2026-09", "exact"),
    (75300000, "Canada", "2026-09", "Total retail sales", "rounded publication", "rounded figure printed in The Daily 2026-11-20 ($75.3 billion)", "published only"),
    (74567000, "Canada", "2026-08", "Total retail sales", "timing difference",
     "first-published figure in The Daily 2026-10-23 (74,567 million), revised since", "published only"),
    (74600000, "Canada", "2026-08", "Total retail sales", "timing difference",
     "first-published figure in The Daily 2026-10-23 ($74.6 billion), revised since", "published only"),
    (75311406000, "Canada", "2026-09", "Total retail sales", "unit error", "dollars, not thousands", "exact"),
    (75311, "Canada", "2026-09", "Total retail sales", "unit error", "millions, not thousands", "within precision"),
    (75.3, "Canada", "2026-09", "Total retail sales", "unit error", "billions, not thousands", "within precision"),
    (28717773, "Ontario", "2026-09", "Total retail sales", "unexplained", None, None),
]


@pytest.mark.parametrize("value,geo,month,sales,chip,cause,how", CAUSES)
def test_one_rule_names_every_cause(table, out, value, geo, month, sales, chip, cause, how):
    f = _run(table, out, _claim(value, geo, month, sales))[value]
    assert (f["chip"], f["explained_by"], f["fit"]) == (chip, cause, how)
    assert "$0 " not in f["sentence"] and "$0.0 " not in f["sentence"]


def test_rule_tiers_and_ties():
    """Exact beats within precision beats within tolerance; then the smallest difference; equal ones tie."""
    # Quoted 0, so each row's difference is its expected value.
    row = lambda h, d, p, chip="match": {"hypothesis": h, "expected": d, "precision": p, "chip": chip, "reads_input_as": "thousands"}
    hit, ties, _ = reconcile.decide(0, [row("near", 4, 0), row("print", 40, 50)], tolerance=10)
    assert (hit["hypothesis"], hit["fit"]) == ("print", "within precision")
    hit, ties, _ = reconcile.decide(0, [row("a", 0, 0), row("b", 0, 500)], tolerance=0)
    assert (hit["hypothesis"], hit["fit"], ties) == ("a", "exact", [])
    hit, ties, _ = reconcile.decide(0, [row("a", 7, 0), row("b", 7, 0, "unit error"), row("c", 3, 0)], tolerance=7)
    assert hit["hypothesis"] == "c" and ties == []
    hit, ties, fits = reconcile.decide(0, [row("a", 7, 0), row("b", 7, 0, "unit error")], tolerance=7)
    assert hit["hypothesis"] == "a" and [t["hypothesis"] for t in ties] == ["b"] and len(fits) == 2
    assert reconcile.decide(0, [row("a", 11, 0)], tolerance=10) == (None, [], [])


UNIT = {"thousands": 1, "dollars": Fraction(1, 1000), "millions": 1000, "billions": 10 ** 6}


def _raw_fits(value: str, c: dict, tolerance: Fraction) -> bool:
    """Whether a candidate fits, worked out here with Fractions from the number as written,
    not from the difference the reconciler reports."""
    precision = Fraction(exact.plain(c["precision_exact"]))
    return abs(Fraction(value) * UNIT[c["reads_input_as"]] - Fraction(exact.plain(c["expected_exact"]))) <= precision + tolerance


def test_every_exact_table_value_matches_itself_and_nothing_fits_outside_its_precision(table, out):
    """Property over a sample of rows and offsets down to 1e-7 thousand: the trusted value fits
    exactly; every candidate fits if and only if its raw difference, computed here, is within its
    precision plus the tolerance; a value one thousand off fits nothing exact."""
    sample = table[table.adjustment == "Seasonally adjusted"].iloc[::37]
    rel = daily_refs.load_releases()
    con = reconcile.connect(table, daily_refs.printed_figures(table, rel))
    for r in sample.itertuples():
        fig = _claim(int(r.value), r.geo, r.ref_date, r.sales)
        f = reconcile.run(con, [fig], out["delta_commit.json"], sources.csv_path(), rel)["figures"][0]
        assert f["fit"] == "exact", r
        for offset in ("0", "0.0000001", "-0.0000004", "0.0078125", "250", "500.0000001"):
            for tol in ("0", "0.0078125"):
                value = exact.plain(exact.add(int(r.value), offset))
                rows = con.execute(reconcile.level_sql({**fig, "value": value})).fetchdf().to_dict("records")
                for c in rows:
                    c["expected_exact"], c["precision_exact"] = exact.dec(c["expected"]), exact.dec(c["precision"])
                reconcile.decide(value, rows, tol)
                for c in rows:
                    if c["rank"] == 5:
                        same = Fraction(value) == Fraction(c["expected_exact"])
                        covered = c["hypothesis"].startswith("rounded figure") and Fraction(value) == int(r.value)
                        assert c["fit"] == ("published only" if same and not covered else None)
                        continue
                    assert (c["fit"] is not None) == _raw_fits(value, c, Fraction(tol)), (value, tol, c["hypothesis"])
    for r in sample.itertuples():
        printed = {p["printed_thousands"] for p in daily_refs.printed_figures(table[(table.geo == r.geo) & (table.ref_date == r.ref_date)
                                                                                   & (table.sales == r.sales)], rel)}
        if int(r.value) + 1 in printed:
            continue
        f = _run(table, out, _claim(int(r.value) + 1, r.geo, r.ref_date, r.sales))[int(r.value) + 1]
        assert f["fit"] != "exact", r


def test_money_never_shows_zero_for_a_real_difference():
    for k in (0.0004, 0.1, 0.5, 1, 119, 999.999, 1000, 147475, 50000, 5682489, 1_000_000):
        assert daily_refs.money_diff(k) not in ("$0", "$0.0 million", "$0.0 billion"), k
        assert daily_refs.money_diff(-k) == daily_refs.money_diff(k)
    assert daily_refs.money_diff(0.1) == "$100"
    assert daily_refs.money_diff(exact.sub("75311406.1", 75311406)) == "$100"
    assert daily_refs.money_diff(exact.sub(75311406.000004, 75311406)) == "less than $0.01"
    assert daily_refs.money_diff(147475) == "$147.5 million (147,475 thousand)"


def test_round_three_repros(table, out):
    r = _run(table, out, _claim(75311406.1, "Canada", "2026-09"), _claim(86000, "Northwest Territories", "2026-08"))
    assert r[75311406.1]["chip"] == "unexplained"
    assert "by $100: 75,311,406.1 against 75,311,406 thousand." in r[75311406.1]["sentence"]
    nwt = r[86000]
    assert (nwt["chip"], nwt["fit"]) == ("rounded publication", "published only")
    assert nwt["ties"] == ["rounded figure printed in The Daily 2026-11-20 (86 million)"]   # the same figure, printed twice
    assert "not settled" not in nwt["sentence"]


def _cand(f, hypothesis):
    return next(c for c in f["candidates"] if c["hypothesis"] == hypothesis)


def test_r4_precision_comes_from_the_digits_written(table, out):
    """75311.00001 read as millions is typed to 0.005 thousand: it misses by 405.99 thousand."""
    r = _run(table, out, _claim(75311.00001, "Canada", "2026-09"), _claim("75311.000", "Canada", "2026-09"))
    f = r[75311.00001]
    assert (f["chip"], f["fit"]) == ("unexplained", None)
    m = _cand(f, "millions, not thousands")
    assert (m["precision"], m["difference"], m["fit"]) == (0.005, 405.99, None)
    assert _cand(r["75311.000"], "millions, not thousands")["precision"] == 0.5


def test_r4_differences_are_compared_unrounded(table, out):
    """75311406.0000001 is not an exact match; a 0.0078125 difference against a 0.007812 tolerance does not fit."""
    f = _run(table, out, _claim(75311406.0000001, "Canada", "2026-09"))[75311406.0000001]
    assert (f["chip"], f["fit"]) == ("unexplained", None)
    assert f["difference"] == 1e-7
    assert f["sentence"].startswith("Differs from Statistics Canada by less than $0.01: 75,311,406.0000001 against 75,311,406 thousand.")
    rows = lambda: [{"hypothesis": "same coordinate", "chip": "match", "expected": 75311406, "precision": 0, "reads_input_as": "thousands"}]
    assert reconcile.decide(75311406.0078125, rows(), 0.007812)[0] is None
    assert reconcile.decide(75311406.0078125, rows(), 0.0078125)[0]["fit"] == "within tolerance"


def test_r4_never_zero_dollars():
    assert daily_refs.money_diff(0.000004) == "less than $0.01"
    assert daily_refs.money_diff(0.0078125) == "$7.8125"


def test_r4_precision_is_said_with_a_precision_formatter(table, out):
    r = _run(table, out, _claim(75311.406, "Canada", "2026-09"), _claim(75.3114, "Canada", "2026-09"))
    assert (r[75311.406]["explained_by"], r[75311.406]["fit"]) == ("millions, not thousands", "within precision")
    assert "good to $500 either way" in r[75311.406]["sentence"]
    assert "(75311.406)" in r[75311.406]["sentence"]
    assert "good to $50,000 either way" in r[75.3114]["sentence"]


def test_r4_sentences_follow_the_fit_and_the_claim(table, out):
    """The unadjusted claim names the right adjustment; a share off by 7.5e-10 is not called an exact match."""
    fig = _claim(75311406, "Canada", "2026-09")
    fig["claimed"]["adjustment"] = "Unadjusted"
    f = _run(table, out, fig)[75311406]
    assert f["sentence"] == ("This is the seasonally adjusted figure, but it claims to be unadjusted. "
                             "Use the unadjusted value, $75.3 billion (75,340,101 thousand).")
    share = next(x for x in out["mock_workbook.json"]["figures"] if x["figure_id"] == "Summary!B6")
    off = {**share, "value": 5682489 / 75311406 + 7.5e-10}
    s = _run(table, out, off)[off["value"]]
    assert "exactly" not in s["sentence"]


PARITY = json.loads((paths.DEMO / "tests" / "parity_cases.json").read_text("utf-8"))["cases"]


@pytest.mark.parametrize("case", PARITY, ids=lambda c: f"{c['value']}-{c['geo']}-{c['month']}-{c['adjustment']}-tol{c['tolerance_thousands']}")
def test_reconciler_and_explain_difference_say_the_same_thing(table, out, case):
    """tests/retail.test.ts holds explain_difference to the same expected words."""
    fig = _claim(case["value"], case["geo"], case["month"], case["sales"])
    fig["claimed"]["adjustment"] = case["adjustment"]
    rel = daily_refs.load_releases()
    con = reconcile.connect(table, daily_refs.printed_figures(table, rel))
    f = reconcile.run(con, [fig], out["delta_commit.json"], sources.csv_path(), rel, tolerance_thousands=case["tolerance_thousands"])["figures"][0]
    got = {k: f[k] for k in ("chip", "explained_by", "fit", "ties", "sentence")}
    assert got == {k: case[k] for k in got}


def test_a_revision_is_claimed_only_beyond_rounding(table):
    """NWT August: first published 86 million, 86,119 thousand now: the same within rounding.
    Canada August: 74,567 million then, 74,714,475 thousand now: revised by +147,475 thousand.
    August e-commerce: "$5.6 billion" then, 5,692,241 thousand now: outside $5.55 to $5.65 billion, so revised."""
    rel = daily_refs.load_releases()
    by = {(p["geo"], p["sales"], p["id"], p["release_date"]): p for p in daily_refs.printed_figures(table, rel) if p["ref_date"] == "2026-08"}
    nwt = by[("Northwest Territories", "Total retail sales", "Table 1, Northwest Territories, August 2026 p", "2026-10-23")]
    assert (nwt["revision_thousands"], nwt["agrees_with_today"], nwt["note"]) == (None, True, None)
    can = by[("Canada", "Total retail sales", "Table 1, Canada, August 2026 p", "2026-10-23")]
    assert (can["revision_thousands"], can["precision_thousands"]) == (147475, 500)
    head = by[("Canada", "Total retail sales", "P1.S1", "2026-10-23")]
    assert head["revision_thousands"] == 147475 and head["precision_thousands"] == 0   # it rounds the Table 1 cell
    assert "Revised since by +$147.5 million (74,714,475 minus 74,567,000 thousand)" in head["explain"]
    ecom = by[("Canada", "Retail e-commerce sales", "P12.S1", "2026-10-23")]
    assert (ecom["revision_thousands"], ecom["precision_thousands"]) == (92241, 50000)
    rows = {g["geo"]: g for g in _revision(table, rel)["by_geography"]}
    assert rows["Northwest Territories"]["revised"] is False and rows["Canada"]["revised"] is True


def _revision(table, rel):
    from figcheck import trusted
    return trusted.revision_check(table, rel, 0)


def test_trace_reaches_csv_line_and_daily_sentence(out):
    f = next(x for x in out["reconciliation.json"]["figures"] if x["figure_id"] == "Summary!B5")
    rows = f["trace"]["statcan"]["rows"]
    trusted = next(r for r in rows if r["role"] == "trusted figure")
    assert trusted["vector"] == "v1446859483" and trusted["coordinate"] == "1.1.1.2"
    assert trusted["text"].endswith('"75311406","A","","","0"')
    assert any("75.3 billion" in d["text"] for d in f["trace"]["daily"])
    assert f["trace"]["delta"]["version"] == out["delta_commit.json"]["version"]


def test_trace_marks_citations_printed_before_a_revision(out):
    """Canada!B9 (August) is cited by the October release too: those citations carry the revision note."""
    f = next(x for x in out["reconciliation.json"]["figures"] if x["figure_id"] == "Canada!B9")
    notes = {d["id"]: d.get("note") for d in f["trace"]["daily"]}
    assert notes["Table 1, Canada, August 2026 r"] is None
    assert notes["Table 1, Canada, August 2026 p"] == (
        "Printed before a revision: 74,567 million then, 74,714 million at that precision in the 2026-11-20 table. "
        "Revised since by +$147.5 million (74,714,475 minus 74,567,000 thousand), give or take $0.5 million.")
    assert notes["P1.S1"] == (
        "Printed before a revision: $74.6 billion then, $74.7 billion at that precision in the 2026-11-20 table. "
        "It rounds 74,567 million (Table 1, Canada, August 2026 p) in the same release. "
        "Revised since by +$147.5 million (74,714,475 minus 74,567,000 thousand), give or take $0.5 million.")


# ---------- revision ----------

def test_revision_uses_first_published_august(out):
    r = out["revision.json"]["headline"]
    assert r["first_published"]["millions"] == 74567 and r["first_published"]["text_value_billions"] == 74.6
    assert r["today"]["thousands"] == 74714475
    assert r["revision_millions"] == pytest.approx(147.475)
    assert out["revision.json"]["today_matches_nov_release"]
    assert out["revision.json"]["latest_month"]["ref_date"] == "2026-09"


# ---------- generated data tests ----------

def test_trusted_table_passes_every_generated_test(out):
    s = out["test_results.json"]["summary"]
    assert s["trusted"]["failed"] == 0 and s["trusted"]["skipped"] == 0


def test_each_planted_error_is_caught_by_a_named_test(out):
    failing = out["test_results.json"]["summary"]["workbook_failing_cells"]
    caught = {c for cells in failing.values() for c in cells}
    for p in out["mock_workbook.json"]["planted_errors"]:
        level_cells = [c for c in p["cells"] if c != "Summary!B6"]   # the share is a ratio, not a contract row
        assert set(level_cells) & caught, p["id"]
    assert "Provinces_East!B9" in failing["test_value_is_current_month"]
    assert set(failing["test_unit_is_thousands"]) == {f"Provinces_West!B{i}" for i in range(5, 9)}
    assert {"Canada!B6", "Canada!B8", "Canada!C6", "Canada!C8"} <= set(failing["test_adjustment_matches_label"])


def test_every_contract_check_catches_something(out):
    res = out["test_results.json"]["results"]
    for c in out["contract_docs.json"]["checks"]:
        r = res[c["test"]]
        assert any(v["outcome"] == "failed" for k, v in r.items() if k != "trusted"), c["test"]


def test_generated_file_matches_contract():
    from figcheck import contract
    c = contract.load_contract()
    src = (paths.GENERATED / "test_data_contract.py").read_text("utf-8")
    for t in contract.column_tests(c) + contract.check_tests(c):
        assert f"def {t['test']}(ds):" in src


def test_non_numeric_text_fails_the_numeric_rules():
    """'oops' coerces to NaN, which a plain comparison would pass."""
    df = pd.DataFrame({"value": [10, "oops", "12.5", None]})
    assert checks.integer(df, "value").index.tolist() == [1, 2]
    assert checks.min_value(df, "value", 0).index.tolist() == [1]
    assert checks.required(df, "value", numeric=True).index.tolist() == [1, 3]
    assert checks.required(df, "value").index.tolist() == [3]


# ---------- checks on Claude ----------

def _wb_recon(out):
    return out["mock_workbook.json"], out["reconciliation.json"]


def test_mapping_check_corrects_a_wrong_multiplier(out, table):
    wb, recon = _wb_recon(out)
    saved = {"models_reported_by_cli": ["x"], "run_utc": "t", "parsed": {"profile": {}, "mapping": [
        {"id": "M1", "sheet": "Provinces_West", "column": "B", "load": True,
         "target": {"geo": "row label", "sales": "Total retail sales", "adjustment": "Seasonally adjusted",
                    "ref_date": "2026-09", "multiplier_to_thousands": 1}, "suspect_cells": []},
        {"id": "M2", "sheet": "Canada", "column": "D", "load": True,
         "target": {"geo": "Canada", "sales": "Total retail sales", "adjustment": "Seasonally adjusted",
                    "ref_date": "row label", "multiplier_to_thousands": 1}, "suspect_cells": []}]}}
    v = ai_checks.check_mapping(saved, wb, recon, table)
    assert [l["verdict"] for l in v["lines"]] == ["corrected", "corrected"]
    assert "0.001" in v["lines"][0]["reason"] and "not be loaded" in v["lines"][1]["reason"]
    assert v["lines"][0]["missed_cells"] == ["B5", "B6", "B7", "B8"]


def test_claude_is_scored_only_on_what_the_prompt_did_not_give(out):
    """The contract in its prompt said e-commerce is inside the total: the double count is guided, not scored."""
    v = out["ai/profile_mapping_verdicts.json"]
    s = v["summary"]
    assert (s["cells_wrong_scored"], s["cells_caught"], s["cells_missed"], s["cells_guided"]) == (9, 5, 4, 8)
    assert s["cells_in_columns_not_loaded"] == 8 and s["cells_handled_by_not_loading"] == 0
    guided = {c["figure_id"] for l in v["lines"] for c in l["cells"] if c["guided"]}
    assert guided == {f"Canada!D{i}" for i in range(5, 11)} | {"Summary!B5", "Summary!B6"}
    given = {p["item"]: p for p in v["profile_checks"]}
    assert given["grain_columns"]["pass"] is None and given["keys"]["pass"] is None
    assert (s["profile_checks_passed"], s["profile_checks_total"]) == (3, 3)
    assert "less 2 of rounding" in v["observation_checks"][0]["reason"]
    # It called earlier months final: wrong, but the contract in its prompt said so, so not scored.
    tc = given["time_convention"]
    assert (tc["graded"], tc["pass"]) == ("wrong", None) and "subject to revision, not final" in tc["rule"]


def _extracted(**over):
    f = {"release_date": "2026-11-20", "ref_month": "2026-09", "geo": "Canada", "series": "total_retail_sales",
         "measure": "level", "adjustment": "Seasonally adjusted", "value": 75.3, "unit": "CAD billions",
         "source_sentence": "Retail sales increased 0.8% to $75.3 billion in September."}
    return {**f, **over}


def _check_extracted(table, figures):
    saved = {"models_reported_by_cli": ["x"], "run_utc": "t", "parsed": {"figures": figures}}
    return ai_checks.check_extraction(saved, table, daily_refs.load_releases())["figures"]


def test_extraction_check_fails_invented_or_wrong_figures(table):
    v = _check_extracted(table, [_extracted(), _extracted(value=75.4),
                                 _extracted(source_sentence="Retail sales soared to $75.3 billion.")])
    assert [f["status"] for f in v] == ["pass", "fail", "fail"]


def test_extraction_check_validates_the_unit_with_the_number(table):
    """75.3 is in the sentence, but as billions: called a percent, it must fail."""
    v = _check_extracted(table, [_extracted(unit="percent"), _extracted(unit=None),
                                 _extracted(measure="monthly_pct_change", value=0.8, unit="percent"),
                                 _extracted(measure="monthly_pct_change", value=0.8, unit="CAD billions")])
    assert [f["status"] for f in v] == ["fail", "fail", "pass", "fail"]
    assert "does not fit" in v[0]["why"] and v[0]["checks"]["number_in_sentence"] is False


def test_proposed_test_rules(out):
    sets = datasets.load()
    base = out["test_results.json"]
    recon = out["reconciliation.json"]
    saved = {"models_reported_by_cli": ["x"], "run_utc": "t", "parsed": {"tests": [
        {"name": "broken", "description": "", "sql": "SELECT * FROM nowhere"},
        {"name": "noisy", "description": "", "sql": "SELECT * FROM dataset WHERE value > 0"},
        {"name": "silent", "description": "", "sql": "SELECT * FROM dataset WHERE value < -1e12"},
        {"name": "dup", "description": "", "sql": "SELECT * FROM dataset WHERE value < 0"}]}}
    v = ai_checks.check_proposed_tests(saved, sets, base, recon)
    assert [t["verdict"] for t in v["tests"]] == ["dropped"] * 4
    reasons = [t["reason"] for t in v["tests"]]
    assert reasons[0].startswith("does not run") and reasons[1].startswith("false alarm")
    assert reasons[2].startswith("caught none") and "test_value_min" in reasons[3]


def test_saved_claude_outputs_are_verbatim():
    from figcheck import ai_steps
    for step in ("profile_mapping", "proposed_tests", "extraction"):
        s = ai_steps.load_saved(step)
        assert s["parsed"] == ai_steps.parse_json(s["raw_output"])
        assert s["prompt"] and s["models_reported_by_cli"]


# ---------- prose rules ----------

def test_no_em_dashes_in_written_prose():
    files = [paths.DATA / "SOURCES.md", paths.PIPELINE / "README.md", paths.CONTRACT]
    for f in files:
        if f.exists():
            assert "\u2014" not in f.read_text("utf-8"), f.name
