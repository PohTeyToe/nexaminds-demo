"""The datasets the generated data tests run against:

- trusted: the Delta table (must pass everything)
- workbook_as_declared: the mock workbook's figures, labels taken at their word
- mutant_*: the trusted table with one seeded fault each, so every test can
  show which faults it catches (used to judge Claude's proposed tests too)
"""
from __future__ import annotations

import json
from functools import lru_cache

import pandas as pd

from . import delta_store, paths, workbook

SA, NSA = "Seasonally adjusted", "Unadjusted"
TOTAL, ECOM = "Total retail sales", "Retail e-commerce sales"


def _pick(df, **kw):
    m = pd.Series(True, index=df.index)
    for k, v in kw.items():
        m &= df[k] == v
    assert m.sum() == 1, kw
    return df.index[m][0]


def _mutants(t: pd.DataFrame) -> dict[str, tuple[str, pd.DataFrame]]:
    out = {}

    def mut(name, desc, fn):
        d = t.copy()
        d = fn(d)
        out[name] = (desc, d.reset_index(drop=True))

    def dup(d):
        i = _pick(d, geo="Ontario", sales=TOTAL, adjustment=SA, ref_date="2026-09")
        row = d.loc[[i]].assign(value=d.loc[i, "value"] + 1)
        return pd.concat([d, row])

    def null_value(d):
        d["value"] = d["value"].astype("Int64")
        d.loc[_pick(d, geo="Alberta", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "value"] = pd.NA
        return d

    def ecom_gt_total(d):
        tot = d.loc[_pick(d, geo="Canada", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "value"]
        d.loc[_pick(d, geo="Canada", sales=ECOM, adjustment=SA, ref_date="2026-09"), "value"] = tot + 1
        return d

    def province_dollars(d):
        d.loc[_pick(d, geo="Ontario", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "value"] *= 1000
        return d

    def canada_dollars(d):
        d.loc[_pick(d, geo="Canada", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "value"] *= 1000
        return d

    def missing_month(d):
        return d.drop(index=_pick(d, geo="Canada", sales=TOTAL, adjustment=SA, ref_date="2026-06"))

    def stale(d):
        aug = d.loc[_pick(d, geo="Quebec", sales=TOTAL, adjustment=SA, ref_date="2026-08"), "value"]
        d.loc[_pick(d, geo="Quebec", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "value"] = aug
        return d

    def adj_swap(d):
        nsa = d.loc[_pick(d, geo="Canada", sales=TOTAL, adjustment=NSA, ref_date="2026-03"), "value"]
        d.loc[_pick(d, geo="Canada", sales=TOTAL, adjustment=SA, ref_date="2026-03"), "value"] = nsa
        return d

    def double_count(d):
        e = d.loc[_pick(d, geo="Canada", sales=ECOM, adjustment=SA, ref_date="2026-09"), "value"]
        d.loc[_pick(d, geo="Canada", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "value"] += e
        return d

    def not_provisional(d):
        d.loc[d.ref_date == "2026-09", "release_status"] = "final"
        return d

    def bad_geo(d):
        d.loc[_pick(d, geo="Ontario", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "geo"] = "ON"
        return d

    def bad_month(d):
        d.loc[_pick(d, geo="Canada", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "ref_date"] = "2026-9"
        return d

    def negative(d):
        d.loc[_pick(d, geo="Yukon", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "value"] = -5
        return d

    def wrong_scalar(d):
        d.loc[_pick(d, geo="Canada", sales=TOTAL, adjustment=SA, ref_date="2026-09"), "scalar_factor"] = "units"
        return d

    def swap_digits(geo, sales, i, j):
        def fn(d):
            k = _pick(d, geo=geo, sales=sales, adjustment=SA, ref_date="2026-09")
            v = list(str(int(d.loc[k, "value"])))
            v[i], v[j] = v[j], v[i]
            d.loc[k, "value"] = int("".join(v))
            return d
        return fn

    mut("mutant_duplicate_key", "Two values for Ontario, total, seasonally adjusted, September 2026", dup)
    mut("mutant_null_value", "Alberta September 2026 value is blank", null_value)
    mut("mutant_ecommerce_above_total", "Canada e-commerce September 2026 set above the total", ecom_gt_total)
    mut("mutant_province_in_dollars", "Ontario September 2026 entered in dollars", province_dollars)
    mut("mutant_canada_in_dollars", "Canada total September 2026 entered in dollars", canada_dollars)
    mut("mutant_missing_month", "Canada total, seasonally adjusted, June 2026 row removed", missing_month)
    mut("mutant_stale_month", "Quebec September 2026 holds its August value", stale)
    mut("mutant_adjustment_swap", "Canada March 2026 seasonally adjusted total replaced by the unadjusted value", adj_swap)
    mut("mutant_ecommerce_added_to_total", "Canada September 2026 total has e-commerce added on top", double_count)
    mut("mutant_latest_not_provisional", "September 2026 marked final", not_provisional)
    mut("mutant_bad_geo_label", "Ontario relabelled ON", bad_geo)
    mut("mutant_bad_month_format", "A month written 2026-9", bad_month)
    mut("mutant_negative_value", "Yukon September 2026 set to -5", negative)
    mut("mutant_wrong_scalar_factor", "Canada September 2026 scalar factor set to units", wrong_scalar)
    # Typos, added after reviewing Claude's proposed tests: they probe whether any
    # test catches a value that is wrong for no known reason. A province typo
    # breaks the provinces-sum-to-Canada check; a typo in Canada's e-commerce
    # series has no such internal check.
    mut("mutant_typo_province", "Ontario September 2026 with two digits swapped (28,717,737 to 27,817,737)",
        swap_digits("Ontario", TOTAL, 1, 2))
    mut("mutant_typo_ecommerce_large", "Canada e-commerce September 2026 with two digits swapped (5,682,489 to 5,862,489)",
        swap_digits("Canada", ECOM, 1, 2))
    mut("mutant_typo_ecommerce_small", "Canada e-commerce September 2026 with its last two digits swapped (5,682,489 to 5,682,498)",
        swap_digits("Canada", ECOM, 5, 6))
    return out


@lru_cache(maxsize=1)
def load() -> dict[str, pd.DataFrame]:
    trusted = delta_store.read().sort_values("csv_line").reset_index(drop=True)
    wb = json.loads((paths.DATA / "mock_workbook.json").read_text("utf-8"))
    sets = {"trusted": trusted, "workbook_as_declared": workbook.as_declared(wb["figures"])}
    for name, (_, df) in _mutants(trusted).items():
        sets[name] = df
    return sets


def mutant_descriptions() -> dict[str, str]:
    t = delta_store.read()
    return {k: v[0] for k, v in _mutants(t).items()}


def row_ids(bad: pd.DataFrame, df: pd.DataFrame | None = None) -> list[str]:
    """Failing rows as workbook cells or CSV lines. A result that lacks both
    (e.g. an aggregate) is joined back to the dataset on the grain keys and
    value it kept."""
    if "figure_id" not in bad.columns and "csv_line" not in bad.columns and df is not None:
        keys = [k for k in ("ref_date", "geo", "sales", "adjustment", "value") if k in bad.columns]
        if [k for k in keys if k != "value"]:
            bad = bad[keys].dropna().drop_duplicates().merge(df, on=keys)
    if "figure_id" in bad.columns:
        return sorted(set(bad["figure_id"].astype(str)))
    if "csv_line" in bad.columns:
        return sorted({f"csv line {int(x)}" for x in bad["csv_line"].dropna()})
    return [f"{len(bad)} rows (no key columns returned)"]
