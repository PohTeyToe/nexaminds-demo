"""The trusted figures (checked against The Daily by plain code) and the
revision check (August as first published vs August in today's table)."""
from __future__ import annotations

import re

import pandas as pd

from . import daily_refs, paths

SA = "Seasonally adjusted"
TOTAL, ECOM = "Total retail sales", "Retail e-commerce sales"


def _row(t: pd.DataFrame, geo, sales, adj, month) -> dict:
    r = t[(t.geo == geo) & (t.sales == sales) & (t.adjustment == adj) & (t.ref_date == month)]
    assert len(r) == 1, (geo, sales, adj, month)
    return r.iloc[0].to_dict()


def _num(pattern: str, text: str) -> float:
    m = re.search(pattern, text)
    if not m:
        raise ValueError(f"{pattern!r} not found in {text!r}")
    return float(m.group(1))


def _sentence(rel: dict, *needles: str) -> dict:
    return next(s for s in rel["sentences"] if all(n in s["text"] for n in needles))


def _trace(row: dict, delta_version: int) -> dict:
    return {"delta_version": delta_version, "csv_line": int(row["csv_line"]),
            "vector": row["vector"], "coordinate": row["coordinate"], "ref_date": row["ref_date"],
            "release_status": row["release_status"]}


def trusted_figures(t: pd.DataFrame, releases: dict, delta_version: int) -> dict:
    nov = releases["2026-11-20"]
    tot = _row(t, "Canada", TOTAL, SA, "2026-09")
    tot_aug = _row(t, "Canada", TOTAL, SA, "2026-08")
    ecom = _row(t, "Canada", ECOM, SA, "2026-09")
    ecom_aug = _row(t, "Canada", ECOM, SA, "2026-08")
    head = nov["sentences"][0]
    ecom_s = _sentence(nov, "e-commerce sales", "billion")
    t1_can = next(r for r in nov["table1"]["rows"] if r[0] == "Canada")

    figs = [
        {"id": "canada_total_sa_2026_09", "label": "Canada retail sales, September 2026, seasonally adjusted",
         "value": tot["value"], "unit": "CAD thousands", "computed_at_daily_precision": round(tot["value"] / 1e6, 1),
         "daily_value": _num(r"to \$([\d.]+) billion", head["text"]), "daily_unit": "CAD billions",
         "daily_ref": {"release": "2026-11-20", "id": head["id"], "text": head["text"]}, "trace": _trace(tot, delta_version)},
        {"id": "canada_total_sa_2026_09_table1", "label": "Same figure, The Daily Table 1 (millions)",
         "value": tot["value"], "unit": "CAD thousands", "computed_at_daily_precision": round(tot["value"] / 1e3),
         "daily_value": float(t1_can[3].replace(",", "")), "daily_unit": "CAD millions",
         "daily_ref": {"release": "2026-11-20", "id": f"Table 1, Canada, {nov['table1']['columns'][3]}", "text": f"Canada, {nov['table1']['columns'][3]}: {t1_can[3]} millions of dollars"},
         "trace": _trace(tot, delta_version)},
        {"id": "canada_total_sa_mom_2026_09", "label": "Monthly change, September 2026",
         "value": tot["value"] / tot_aug["value"] - 1, "unit": "ratio",
         "computed_at_daily_precision": round((tot["value"] / tot_aug["value"] - 1) * 100, 1),
         "daily_value": _num(r"increased ([\d.]+)%", head["text"]), "daily_unit": "percent",
         "daily_ref": {"release": "2026-11-20", "id": head["id"], "text": head["text"]}, "trace": _trace(tot, delta_version)},
        {"id": "canada_ecommerce_sa_2026_09", "label": "Canada retail e-commerce sales, September 2026, seasonally adjusted",
         "value": ecom["value"], "unit": "CAD thousands", "computed_at_daily_precision": round(ecom["value"] / 1e6, 1),
         "daily_value": _num(r"to \$([\d.]+) billion", ecom_s["text"]), "daily_unit": "CAD billions",
         "daily_ref": {"release": "2026-11-20", "id": ecom_s["id"], "text": ecom_s["text"]}, "trace": _trace(ecom, delta_version)},
        {"id": "canada_ecommerce_share_2026_09", "label": "E-commerce share of retail sales, September 2026",
         "value": ecom["value"] / tot["value"], "unit": "ratio",
         "computed_at_daily_precision": round(ecom["value"] / tot["value"] * 100, 1),
         "daily_value": _num(r"accounting for ([\d.]+)%", ecom_s["text"]), "daily_unit": "percent",
         "daily_ref": {"release": "2026-11-20", "id": ecom_s["id"], "text": ecom_s["text"]}, "trace": _trace(ecom, delta_version)},
        {"id": "canada_ecommerce_share_2026_08", "label": "E-commerce share of retail sales, August 2026 (as revised)",
         "value": ecom_aug["value"] / tot_aug["value"], "unit": "ratio",
         "computed_at_daily_precision": round(ecom_aug["value"] / tot_aug["value"] * 100, 1),
         "daily_value": _num(r"compared with ([\d.]+)% in August", ecom_s["text"]), "daily_unit": "percent",
         "daily_ref": {"release": "2026-11-20", "id": ecom_s["id"], "text": ecom_s["text"]}, "trace": _trace(ecom_aug, delta_version)},
    ]
    for f in figs:
        f["equals_daily"] = f["computed_at_daily_precision"] == f["daily_value"]
    return {
        "note": "Trusted figures come from the Delta table; each is checked by plain code against the number The Daily printed, at The Daily's precision.",
        "all_equal_daily": all(f["equals_daily"] for f in figs),
        "figures": figs,
    }


def revision_check(t: pd.DataFrame, releases: dict, delta_version: int) -> dict:
    oct_, nov = releases["2026-10-23"], releases["2026-11-20"]
    rows = []
    t1 = oct_["table1"]
    cols = daily_refs.level_columns(t1)
    # First published = the month the release flags p (its new month). A column
    # flagged r (July 2026 in October) was already revised: not a first value.
    first_cols = [(j, m) for j, m, flag in cols if flag == "p"]
    not_first = [{"release": "2026-10-23", "column": t1["columns"][j], "ref_date": m,
                  "reason": "flagged r (revised) in this release, so it is not the first-published value; "
                            "the release that first published it is not on file"}
                 for j, m, flag in cols if flag == "r"]
    for geo_row in t1["rows"]:
        geo = geo_row[0]
        if geo not in daily_refs.ABBREV:
            continue   # census metropolitan areas are outside the subset
        for col, month in first_cols:
            first = int(geo_row[col].replace(",", ""))
            now = _row(t, geo, TOTAL, SA, month)
            rows.append({
                "geo": geo, "ref_date": month, "first_published_column": t1["columns"][col],
                "first_published_millions": first, "today_thousands": int(now["value"]),
                "today_millions": round(now["value"] / 1000, 3),
                "revision_millions": round(now["value"] / 1000 - first, 3),
                # Claimed only beyond the first value's half million: inside it the two are the same within rounding.
                "revised": abs(int(now["value"]) - first * 1000) > 500,
                "revision_pct": round((now["value"] / 1000 / first - 1) * 100, 3),
                "trace_today": _trace(now, delta_version),
            })
    can_aug = next(r for r in rows if r["geo"] == "Canada" and r["ref_date"] == "2026-08")
    head_oct = oct_["sentences"][0]
    ecom_oct = _sentence(oct_, "e-commerce sales", "billion")
    nov_t1_can = next(r for r in nov["table1"]["rows"] if r[0] == "Canada")
    nov_aug_col = next(j for j, m, _ in daily_refs.level_columns(nov["table1"]) if m == "2026-08")
    ecom_now = _row(t, "Canada", ECOM, SA, "2026-08")
    next_release = _sentence(nov, "will be released on")
    latest = sorted(t.ref_date.unique())[-1]
    latest_col = next(nov["table1"]["columns"][j] for j, m, _ in daily_refs.level_columns(nov["table1"]) if m == latest)
    return {
        "headline": {
            "what": "Canada retail sales, August 2026, seasonally adjusted",
            "first_published": {"release": "2026-10-23", "millions": can_aug["first_published_millions"],
                                "flag": "p (preliminary)", "column": can_aug["first_published_column"], "text": head_oct["text"], "text_id": head_oct["id"],
                                "text_value_billions": _num(r"to \$([\d.]+) billion", head_oct["text"]),
                                "source": oct_["table1"]["url"]},
            "today": {"thousands": can_aug["today_thousands"], "millions_rounded": round(can_aug["today_thousands"] / 1000),
                      "billions_rounded": round(can_aug["today_thousands"] / 1e6, 1),
                      "delta_version": delta_version, "csv_line": can_aug["trace_today"]["csv_line"],
                      "vector": can_aug["trace_today"]["vector"], "coordinate": can_aug["trace_today"]["coordinate"],
                      "nov_table1_value_millions": int(nov_t1_can[nov_aug_col].replace(",", "")),
                      "nov_table1_column": nov["table1"]["columns"][nov_aug_col]},
            "revision_millions": can_aug["revision_millions"],
            "revision_pct": can_aug["revision_pct"],
            "precision_note": "The first-published value is known to the nearest million (Table 1 of the October release), so the revision is accurate to about half a million dollars.",
            "values_match": can_aug["revision_millions"] == 0,
        },
        "ecommerce_august": _ecommerce_august(ecom_oct, int(ecom_now["value"])),
        "by_geography": rows,
        "not_first_published": not_first,
        "latest_month": {"ref_date": latest, "release_status": "provisional",
                         "evidence": f"The Daily 2026-11-20, Table 1 column '{latest_col}' (p = preliminary)",
                         "next_release_sentence": next_release["text"]},
        "today_matches_nov_release": int(nov_t1_can[nov_aug_col].replace(",", "")) == round(can_aug["today_thousands"] / 1000),
    }


def _ecommerce_august(sentence: dict, today: int) -> dict:
    """August e-commerce was first printed only as "$5.6 billion", good to $50 million either way.
    The table is outside that range, so rounding alone shows it was revised."""
    first = _num(r"to \$([\d.]+) billion", sentence["text"])
    gap = today - round(first * 1e6)
    revised = abs(gap) > 50_000
    return {
        "first_published_text": sentence["text"], "first_published_billions": first,
        "today_thousands": today, "today_billions_rounded": round(today / 1e6, 1),
        "revised": revised, "revision_thousands": gap if revised else None,
        "note": (f"The Daily gives e-commerce only in billions. ${first} billion stands for ${first - 0.05:.2f} to ${first + 0.05:.2f} billion "
                 f"and the 2026-11-20 table has {today:,} thousand, so rounding alone shows it was revised: by "
                 f"{'+' if gap >= 0 else '-'}{daily_refs.money(gap)}, give or take $50.0 million.") if revised else
                f"The Daily gives e-commerce only in billions; the 2026-11-20 table agrees with ${first} billion within rounding.",
    }
