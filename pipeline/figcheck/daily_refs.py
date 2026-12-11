"""Where The Daily prints a figure: a sentence, an indicator box or a Table 1
cell. Rule-based on purpose: same input, same answer.

Only places that print the number itself are returned, each with the printed
value and its precision, so a citation always quotes the figure it cites.
The Daily prints seasonally adjusted figures only."""
from __future__ import annotations

import json
import re

from . import paths

ABBREV = {
    "Canada": "Canada", "Newfoundland and Labrador": "N.L.", "Prince Edward Island": "P.E.I.",
    "Nova Scotia": "N.S.", "New Brunswick": "N.B.", "Quebec": "Que.", "Ontario": "Ont.",
    "Manitoba": "Man.", "Saskatchewan": "Sask.", "Alberta": "Alta.", "British Columbia": "B.C.",
    "Yukon": "Y.T.", "Northwest Territories": "N.W.T.", "Nunavut": "Nvt.",
}
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December"]
SA = "Seasonally adjusted"
TOTAL, ECOM = "Total retail sales", "Retail e-commerce sales"
LEVEL_UNIT = "millions of dollars"
_COL = re.compile(r"^(" + "|".join(MONTHS) + r") (\d{4})(?: ([pr]))?$")
_BILLION = re.compile(r"\$([\d.]+) billion")


def month_name(ref_date: str) -> str:
    y, m = ref_date.split("-")
    return f"{MONTHS[int(m) - 1]} {y}"


def load_releases() -> dict:
    return {d: json.loads((paths.SOURCES / f"{r['slug']}.json").read_text("utf-8"))
            for d, r in paths.RELEASES.items()}


def pinned_release(releases: dict) -> str:
    """The release the table is pinned to: the latest one on file."""
    return max(releases)


def level_columns(t1: dict) -> list[tuple[int, str, str | None]]:
    """Table 1's level columns as (index, 'YYYY-MM', flag). Only columns whose
    unit is millions of dollars count; '% change' columns are skipped even when
    their header starts with a month name ('September 2025 to September 2026')."""
    out = []
    for j, (col, unit) in enumerate(zip(t1["columns"], t1["units"])):
        m = _COL.match(col)
        if m and unit == LEVEL_UNIT:
            out.append((j, f"{m.group(2)}-{MONTHS.index(m.group(1)) + 1:02d}", m.group(3)))
    return out


def month_flags(release: dict) -> dict[str, str]:
    """{'2026-09': 'p', '2026-08': 'r'}: the flags the release prints on its Table 1 columns."""
    return {month: flag for _, month, flag in level_columns(release["table1"]) if flag}


def _sentence_label(date: str, sid: str) -> str:
    p, s = re.match(r"P(\d+)\.S(\d+)", sid).groups()
    return f"The Daily {date}, paragraph {p}, sentence {s}"


def refs_for(releases: dict, geo: str, sales: str, adjustment: str, ref_date: str) -> list[dict]:
    """Every place in the releases on file that prints this figure, with the printed value."""
    if adjustment != SA:
        return []
    out = []
    for date, rel in sorted(releases.items(), reverse=True):
        base = {"release_date": date, "url": rel["url"], "first_published": rel["ref_month"] == ref_date}
        if rel["ref_month"] == ref_date:
            if sales == TOTAL and geo == "Canada":
                s = rel["sentences"][0]
                out.append({**base, "kind": "sentence", "id": s["id"], "label": _sentence_label(date, s["id"]),
                            "text": s["text"], "printed": float(_BILLION.search(s["text"]).group(1)), "printed_unit": "CAD billions"})
            if sales == TOTAL:
                box = next((b for b in rel["indicator_boxes"] if b["geo_label"] == ABBREV[geo]), None)
                if box:
                    out.append({**base, "kind": "indicator_box", "id": box["id"],
                                "label": f"The Daily {date}, headline box for {box['geo_label']}",
                                "text": f"Retail sales, {box['geo_label']}: {box['value']}, {box['ref_period']}, {box['monthly_change']} (monthly change)",
                                "printed": float(_BILLION.search(box["value"]).group(1)), "printed_unit": "CAD billions"})
            if sales == ECOM and geo == "Canada":
                s = next(s for s in rel["sentences"] if "e-commerce sales" in s["text"] and "billion" in s["text"])
                out.append({**base, "kind": "sentence", "id": s["id"], "label": _sentence_label(date, s["id"]),
                            "text": s["text"], "printed": float(_BILLION.search(s["text"]).group(1)), "printed_unit": "CAD billions"})
        if sales == TOTAL:
            t1 = rel["table1"]
            row = next((r for r in t1["rows"] if r[0] == geo), None)
            for j, month, flag in level_columns(t1):
                if row and month == ref_date:
                    col = t1["columns"][j]
                    out.append({**base, "kind": "table1_cell", "id": f"Table 1, {geo}, {col}", "url": t1["url"],
                                "label": f"The Daily {date}, Table 1, {geo}, {col}",
                                "text": f"{geo}, {col}: {row[j]} millions of dollars (seasonally adjusted)",
                                "printed": float(row[j].replace(",", "")), "printed_unit": "CAD millions",
                                "flag": flag, "first_published": flag == "p"})
    for r in out:
        r.setdefault("flag", None)
    return out


def _scale(unit: str) -> tuple[float, int]:
    """(thousands per printed unit, decimals printed)."""
    return (1e6, 1) if unit == "CAD billions" else (1e3, 0)


def shown(ref: dict) -> str:
    return f"${ref['printed']:.1f} billion" if ref["printed_unit"] == "CAD billions" else f"{ref['printed']:,.0f} million"


def rounded_like(printed_unit: str, thousands: float) -> str:
    """A table value at the precision a printed figure uses."""
    return f"${thousands / 1e6:.1f} billion" if printed_unit == "CAD billions" else f"{round(thousands / 1e3):,} million"


def revision_note(ref: dict, today_thousands: int, pinned: str) -> str | None:
    """The note a citation carries when the pinned table no longer agrees with it.
    lib/retail.ts reads it from printed_figures.json, so the page and the tools say the same thing."""
    scale, dec = _scale(ref["printed_unit"])
    if round(today_thousands / scale, dec) == ref["printed"]:
        return None
    return (f"Printed before a revision: {shown(ref)} then, {rounded_like(ref['printed_unit'], today_thousands)} "
            f"at that precision in the {pinned} table.")


def with_today(ref: dict, today_thousands: int, pinned: str) -> dict:
    """Add what the printed figure means against the pinned table: the value it
    stands for, its half-unit precision, whether it agrees at that precision,
    the note a citation carries when it does not, and the chip and cause
    explain_difference uses when someone quotes it."""
    scale, dec = _scale(ref["printed_unit"])
    note = revision_note(ref, today_thousands, pinned)
    agrees = note is None
    first = ref["first_published"] and ref["release_date"] != pinned
    if agrees:
        hyp, chip = f"rounded figure printed in The Daily {ref['release_date']} ({shown(ref)})", "match"
    elif first:
        hyp, chip = f"first-published figure in The Daily {ref['release_date']} ({shown(ref)}), revised since", "timing difference"
    else:
        hyp, chip = f"figure printed in The Daily {ref['release_date']} ({shown(ref)}), revised since", "timing difference"
    return {**ref, "shown": shown(ref), "printed_thousands": round(ref["printed"] * scale),
            "half_unit_thousands": round(scale / 10 ** dec / 2), "agrees_with_today": agrees,
            "note": note, "hypothesis": hyp, "chip": chip}


def printed_figures(t, releases: dict) -> list[dict]:
    """Every figure the releases on file print, keyed to its row in the table."""
    pinned = pinned_release(releases)
    out = []
    for r in t[t.adjustment == SA].itertuples():
        for ref in refs_for(releases, r.geo, r.sales, r.adjustment, r.ref_date):
            out.append({"geo": r.geo, "sales": r.sales, "adjustment": r.adjustment, "ref_date": r.ref_date,
                        "today_thousands": int(r.value), **with_today(ref, int(r.value), pinned)})
    return out
