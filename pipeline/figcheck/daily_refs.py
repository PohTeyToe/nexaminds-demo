"""Where The Daily prints a figure: a sentence, an indicator box or a Table 1
cell. Rule-based on purpose: same input, same answer.

Only places that print the number itself are returned, each with the printed
value and its precision, so a citation always quotes the figure it cites.
The Daily prints seasonally adjusted figures only."""
from __future__ import annotations

import json
import re
from decimal import Decimal

from . import exact, paths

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


def _scale(unit: str) -> tuple[int, int]:
    """(power of ten from the printed unit to thousands, decimals printed)."""
    return (6, 1) if unit == "CAD billions" else (3, 0)


def shown(ref: dict) -> str:
    return f"${ref['printed']:.1f} billion" if ref["printed_unit"] == "CAD billions" else f"{ref['printed']:,.0f} million"


def rounded_like(printed_unit: str, thousands) -> str:
    """A table value at the precision a printed figure uses."""
    if printed_unit == "CAD billions":
        return f"${exact.plain(exact.round_half_up(exact.shift(thousands, -6), 1))} billion"
    return f"{exact.grouped(exact.round_half_up(exact.shift(thousands, -3), 0))} million"


grouped = exact.grouped


def money(thousands) -> str:
    """75311406 -> '$75.3 billion'; 147475 -> '$147.5 million'. For levels, not for differences. Mirrors money in lib/causes.ts."""
    k = exact.dec(thousands).copy_abs()
    unit, word = (-6, "billion") if k >= 1_000_000 else (-3, "million")
    return f"${exact.plain(exact.round_half_up(exact.shift(k, unit), 1))} {word}"


def money_diff(thousands) -> str:
    """A difference said exactly, never '$0' unless it is zero: 0.1 -> '$100'; 0.0078125 -> '$7.8125';
    0.000004 -> 'less than $0.01'; 147475 -> '$147.5 million (147,475 thousand)'. Mirrors moneyDiff in lib/causes.ts."""
    k = exact.dec(thousands).copy_abs()
    dollars = exact.shift(k, 3)
    if dollars == 0:
        return "$0"
    if dollars < Decimal("0.01"):
        return "less than $0.01"
    if dollars < 1_000_000:
        return f"${exact.grouped(dollars)}"
    return f"{money(k)} ({exact.grouped(k)} thousand)"


def money_precision(thousands) -> str:
    """How far either way a value is good to. The level format when it says the amount exactly
    (500 -> '$0.5 million', 50000 -> '$50.0 million'), else the dollars (0.5 -> '$500',
    50 -> '$50,000', 0.005 -> '$5'). Mirrors moneyPrecision in lib/causes.ts."""
    k = exact.dec(thousands).copy_abs()
    unit = -6 if k >= 1_000_000 else -3
    if k >= 100 and exact.round_half_up(exact.shift(k, unit), 1) == exact.shift(k, unit):
        return money(k)
    return f"${exact.grouped(exact.shift(k, 3))}"


def annotate(refs: list[dict], ref_date: str, today_thousands: int, pinned: str) -> list[dict]:
    """What each printed figure means against the pinned table, by one rule.

    A print stands for anything within half its last digit. A release's value for
    a figure is its most precise print (a Table 1 cell to the million beats a
    headline to $0.1 billion), so a headline is that release's rounding of its
    Table 1 cell when there is one. A revision is claimed only when the table
    differs from the release's value by more than that value's half unit; inside
    it the two are the same within rounding.

    `precision_thousands` is how far a quoted number may be from the print and
    still be that print: half a unit for the release's own value of a revised
    figure (an older vintage known only to that precision), 0 otherwise (a
    figure the table or a finer print pins down only explains an exact copy).
    lib/retail.ts reads these fields from printed_figures.json, so the page,
    the reconciliation and the tools say the same thing."""
    out = []
    for r in refs:
        scale, dec = _scale(r["printed_unit"])
        out.append({**r, "shown": shown(r), "printed_thousands": int(exact.shift(r["printed"], scale)),
                    "half_unit_thousands": int(exact.shift(5, scale - dec - 1))})
    for r in out:
        basis = min((b for b in out if b["release_date"] == r["release_date"]), key=lambda b: b["half_unit_thousands"])
        gap = today_thousands - basis["printed_thousands"]
        revised = abs(gap) > basis["half_unit_thousands"]
        first = r["first_published"] and r["release_date"] != pinned
        if revised:
            hyp = (f"first-published figure in The Daily {r['release_date']} ({r['shown']}), revised since" if first
                   else f"figure printed in The Daily {r['release_date']} ({r['shown']}), revised since")
            by = (f"Revised since by {'+' if gap >= 0 else '-'}{money(gap)} ({today_thousands:,} minus "
                  f"{basis['printed_thousands']:,} thousand), give or take {money_precision(basis['half_unit_thousands'])}.")
            note = (f"Printed before a revision: {r['shown']} then, {rounded_like(r['printed_unit'], today_thousands)} "
                    f"at that precision in the {pinned} table."
                    + ("" if basis is r else f" It rounds {basis['shown']} ({basis['id']}) in the same release.") + f" {by}")
            explain = (f"This is {month_name(ref_date)} as {'first published' if first else 'printed'} on {r['release_date']} ({r['shown']})"
                       + ("" if basis is r else f", The Daily's rounding of {basis['shown']} in the same release") + f". {by}")
        else:
            hyp, note = f"rounded figure printed in The Daily {r['release_date']} ({r['shown']})", None
            explain = (f"This is the rounded figure The Daily printed on {r['release_date']} ({r['shown']}), good to "
                       f"{money_precision(r['half_unit_thousands'])} either way. It agrees with the {pinned} table at that precision.")
        own = revised and r["half_unit_thousands"] == basis["half_unit_thousands"]
        r.update({"revision_thousands": gap if revised else None,
                  "revision_precision_thousands": basis["half_unit_thousands"] if revised else None, "agrees_with_today": not revised,
                  "precision_thousands": r["half_unit_thousands"] if own else 0,
                  "note": note, "explain": explain, "hypothesis": hyp, "chip": "timing difference" if revised else "match"})
    return out


def printed_figures(t, releases: dict) -> list[dict]:
    """Every figure the releases on file print, keyed to its row in the table."""
    pinned = pinned_release(releases)
    out = []
    for r in t[t.adjustment == SA].itertuples():
        for ref in annotate(refs_for(releases, r.geo, r.sales, r.adjustment, r.ref_date), r.ref_date, int(r.value), pinned):
            out.append({"geo": r.geo, "sales": r.sales, "adjustment": r.adjustment, "ref_date": r.ref_date,
                        "today_thousands": int(r.value), **ref})
    return out
