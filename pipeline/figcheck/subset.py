"""Load the slice of table 20-10-0056-01 the demo uses, keeping each row's
original CSV line number, VECTOR and COORDINATE so any value traces back."""
from __future__ import annotations

import pandas as pd

GEOS = [
    "Canada", "Newfoundland and Labrador", "Prince Edward Island", "Nova Scotia",
    "New Brunswick", "Quebec", "Ontario", "Manitoba", "Saskatchewan", "Alberta",
    "British Columbia", "Yukon", "Northwest Territories", "Nunavut",
]
NAICS = "Retail trade [44-45]"
START, END = "2024-01", "2026-09"

RENAME = {
    "REF_DATE": "ref_date", "GEO": "geo", "DGUID": "dguid",
    "North American Industry Classification System (NAICS)": "naics",
    "Sales": "sales", "Adjustments": "adjustment", "UOM": "uom",
    "SCALAR_FACTOR": "scalar_factor", "VECTOR": "vector", "COORDINATE": "coordinate",
    "VALUE": "value", "STATUS": "status", "SYMBOL": "symbol",
}


def read_full(csv_path) -> pd.DataFrame:
    """Whole CSV as strings, with csv_line = the 1-based line in the file
    (line 1 is the header). The file has no embedded newlines; checked below."""
    df = pd.read_csv(csv_path, dtype=str, keep_default_na=False, encoding="utf-8-sig")
    with open(csv_path, "rb") as f:
        n_lines = sum(1 for _ in f)
    if n_lines != len(df) + 1:
        raise ValueError(f"line count {n_lines} != rows {len(df)} + header; csv_line would be wrong")
    df.insert(0, "csv_line", range(2, len(df) + 2))
    return df


STATUS_BY_FLAG = {"p": "provisional", "r": "revised"}
UNFLAGGED = "subject to revision"


def release_status(ref_date: pd.Series, flags: dict[str, str]) -> pd.Series:
    """Status from the source's own flags, the ones the release prints on its
    Table 1 columns: p (preliminary) is provisional, r is revised. Months with no
    flag are 'subject to revision': nothing marks them final, and The Daily says
    seasonally adjusted data remain subject to revision."""
    latest = max(ref_date.unique())
    if flags.get(latest) != "p":
        raise ValueError(f"the release does not mark the table's latest month {latest} preliminary: {flags}")
    return ref_date.map(lambda m: STATUS_BY_FLAG.get(flags.get(m, ""), UNFLAGGED))


def load_subset(csv_path, flags: dict[str, str]) -> pd.DataFrame:
    """flags: month -> p or r, from the pinned release (daily_refs.month_flags)."""
    full = read_full(csv_path)
    s = full[
        full["GEO"].isin(GEOS)
        & (full["North American Industry Classification System (NAICS)"] == NAICS)
        & (full["REF_DATE"] >= START) & (full["REF_DATE"] <= END)
    ].rename(columns=RENAME)
    s = s[["csv_line", *RENAME.values()]].copy()
    if (s["value"] == "").any():
        raise ValueError("subset has empty values")
    s["value"] = s["value"].astype("int64")
    s["csv_line"] = s["csv_line"].astype("int64")
    s["release_status"] = release_status(s["ref_date"], flags)
    s["geo"] = pd.Categorical(s["geo"], GEOS)
    s = s.sort_values(["ref_date", "geo", "sales", "adjustment"]).reset_index(drop=True)
    s["geo"] = s["geo"].astype(str)
    return s


def raw_line(csv_path, line_no: int) -> str:
    """Exact text of one line of the original CSV (for the trace)."""
    with open(csv_path, encoding="utf-8-sig") as f:
        for i, line in enumerate(f, start=1):
            if i == line_no:
                return line.rstrip("\r\n")
    raise IndexError(line_no)


def raw_lines(csv_path, line_nos) -> dict[int, str]:
    want, out = set(line_nos), {}
    with open(csv_path, encoding="utf-8-sig") as f:
        for i, line in enumerate(f, start=1):
            if i in want:
                out[i] = line.rstrip("\r\n")
    return out
