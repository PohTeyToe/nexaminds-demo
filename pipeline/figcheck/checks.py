"""Check templates the generated data tests call. Each returns the failing
rows as a DataFrame (empty = pass), or raises NotApplicable."""
from __future__ import annotations

import re

import duckdb
import numpy as np
import pandas as pd

TOTAL, ECOM, SA, NSA = "Total retail sales", "Retail e-commerce sales", "Seasonally adjusted", "Unadjusted"
CANADA = "Canada"


class NotApplicable(Exception):
    """The dataset lacks what the check needs (e.g. a column or a geography)."""


def _need(df: pd.DataFrame, *cols: str) -> None:
    missing = [c for c in cols if c not in df.columns]
    if missing:
        raise NotApplicable(f"dataset has no {', '.join(missing)} column")


# ---- column rules ----

def required(df, col, numeric=False):
    """Blank fails. For a numeric column, text that is not a number fails too."""
    _need(df, col)
    blank = df[col].isna() | (df[col].astype(str).str.strip() == "")
    return df[blank | (_not_numeric(df, col) if numeric else False)]


def allowed(df, col, values):
    _need(df, col)
    return df[~df[col].isin(values)]


def pattern(df, col, regex):
    _need(df, col)
    rx = re.compile(regex)
    return df[~df[col].astype(str).map(lambda v: bool(rx.match(v)))]


def _number(df, col):
    """The column as finite numbers. Anything else becomes NaN: text ('oops'),
    'nan', and infinities ('inf', 'Infinity', float('inf')), which parse as
    numbers but are never a real figure and pass a comparison like v >= 0."""
    v = pd.to_numeric(df[col], errors="coerce")
    return v.where(np.isfinite(v))


def _not_numeric(df, col):
    """Present but not a finite number: every numeric comparison would silently
    pass the NaN `_number` gives it. Blanks are left to `required`."""
    raw = df[col]
    present = raw.notna() & (raw.astype(str).str.strip() != "")
    return present & _number(df, col).isna()


def min_value(df, col, minimum):
    _need(df, col)
    return df[_not_numeric(df, col) | (_number(df, col) < minimum)]


def integer(df, col):
    _need(df, col)
    v = _number(df, col)
    return df[_not_numeric(df, col) | (v.notna() & (v != v.round()))]


# ---- row and cross-row rules ----

def unique(df, columns):
    _need(df, *columns)
    return df[df.duplicated(columns, keep=False)]


def ecommerce_within_total(df):
    _need(df, "ref_date", "geo", "adjustment", "sales", "value")
    t, e = df[df.sales == TOTAL], df[df.sales == ECOM]
    m = e.merge(t, on=["ref_date", "geo", "adjustment"], suffixes=("", "_total"))
    if m.empty:
        raise NotApplicable("no month has both e-commerce and total")
    return m[m.value >= m.value_total]


def magnitude(df, filter, lo, hi):
    _need(df, *filter.keys(), "value")
    sel = df
    for k, v in filter.items():
        sel = sel[sel[k] == v]
    if sel.empty:
        raise NotApplicable("no rows match the filter")
    return sel[(sel.value < lo) | (sel.value > hi)]


def part_below_whole(df):
    _need(df, "ref_date", "geo", "sales", "adjustment", "value")
    whole = df[df.geo == CANADA].groupby(["ref_date", "sales", "adjustment"], as_index=False).value.min()
    parts = df[df.geo != CANADA].merge(whole, on=["ref_date", "sales", "adjustment"], suffixes=("", "_canada"))
    if parts.empty:
        raise NotApplicable("no province shares a month with a Canada row")
    return parts[parts.value >= parts.value_canada]


def parts_sum_to_whole(df, tolerance_thousands, n_parts=13):
    _need(df, "ref_date", "geo", "sales", "adjustment", "value")
    keys = ["ref_date", "sales", "adjustment"]
    parts = df[df.geo != CANADA].groupby(keys).agg(total=("value", "sum"), n=("geo", "nunique")).reset_index()
    parts = parts[parts.n == n_parts]
    if parts.empty:
        raise NotApplicable(f"no month has all {n_parts} provinces and territories")
    m = parts.merge(df[df.geo == CANADA], on=keys)
    return m[(m.total - m.value).abs() > tolerance_thousands]


def complete_months(df):
    _need(df, "ref_date", "geo", "sales", "adjustment")
    bad = []
    for key, g in df.groupby(["geo", "sales", "adjustment"]):
        months = sorted(set(g.ref_date))
        idx = [int(m[:4]) * 12 + int(m[5:7]) for m in months if re.match(r"^\d{4}-\d{2}$", m)]
        if idx and len(set(idx)) != idx[-1] - idx[0] + 1:
            bad.append(g)
    return pd.concat(bad) if bad else df.iloc[0:0]


def latest_month_status(df):
    _need(df, "ref_date", "release_status")
    latest = df.ref_date.max()
    return df[(df.ref_date == latest) & (df.release_status != "provisional")]


# ---- reference rules: compare to the trusted table at the declared key ----

def _ref(trusted):
    return trusted[["ref_date", "geo", "sales", "adjustment", "value"]].rename(columns={"value": "ref"})


def not_total_plus_ecommerce(df, trusted):
    _need(df, "ref_date", "geo", "sales", "value")
    t = trusted[trusted.sales == TOTAL][["ref_date", "geo", "adjustment", "value"]]
    e = trusted[trusted.sales == ECOM][["ref_date", "geo", "adjustment", "value"]]
    both = t.merge(e, on=["ref_date", "geo", "adjustment"], suffixes=("_t", "_e"))
    both["double"] = both.value_t + both.value_e
    cand = df[df.sales == TOTAL].merge(both[["ref_date", "geo", "double"]], on=["ref_date", "geo"])
    return cand[cand.value == cand.double]


def matches_other_adjustment(df, trusted):
    _need(df, "ref_date", "geo", "sales", "adjustment", "value")
    r = _ref(trusted)
    same = df.merge(r, on=["ref_date", "geo", "sales", "adjustment"], how="left")
    other = r.assign(adjustment=r.adjustment.map({SA: NSA, NSA: SA})).rename(columns={"ref": "ref_other"})
    m = same.merge(other, on=["ref_date", "geo", "sales", "adjustment"])
    return m[(m.value == m.ref_other) & (m.value != m.ref)]


def matches_earlier_month(df, trusted, lookback_months):
    _need(df, "ref_date", "geo", "sales", "adjustment", "value")
    r = _ref(trusted)
    same = df.merge(r, on=["ref_date", "geo", "sales", "adjustment"], how="left")
    out = []
    for k in range(1, lookback_months + 1):
        shifted = r.copy()
        idx = shifted.ref_date.map(lambda m: int(m[:4]) * 12 + int(m[5:7]) - 1 + k)
        shifted["ref_date"] = idx.map(lambda i: f"{i // 12:04d}-{i % 12 + 1:02d}")
        shifted = shifted.rename(columns={"ref": "ref_earlier"})
        m = same.merge(shifted, on=["ref_date", "geo", "sales", "adjustment"])
        out.append(m[(m.value == m.ref_earlier) & (m.value != m.ref)])
    res = pd.concat(out)
    return res.drop_duplicates(subset=[c for c in ("figure_id", "ref_date", "geo", "sales", "adjustment") if c in res.columns])


def thousand_times_reference(df, trusted):
    _need(df, "ref_date", "geo", "sales", "adjustment", "value")
    m = df.merge(_ref(trusted), on=["ref_date", "geo", "sales", "adjustment"])
    return m[(m.value == m.ref * 1000) & (m.ref != 0)]


# ---- SQL tests (Claude-proposed tests that were kept) ----

def sql_failing_rows(df, trusted, sql):
    con = duckdb.connect()
    con.register("dataset", df)
    con.register("trusted", trusted)
    try:
        return con.execute(sql).fetchdf()
    except duckdb.BinderException as e:   # a column the dataset lacks
        raise NotApplicable(str(e).splitlines()[0]) from e


# ---- failing rows seen by the generated tests (read back by contract.run_tests) ----

RECORDED: dict[tuple[str, str], pd.DataFrame] = {}


def record(test: str, dataset: str, bad: pd.DataFrame) -> None:
    RECORDED[(test, dataset)] = bad


def reset() -> None:
    RECORDED.clear()
