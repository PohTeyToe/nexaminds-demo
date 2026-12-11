"""Find where in The Daily a trusted figure is quoted: a sentence, an indicator
box or a Table 1 cell. Rule-based on purpose: same input, same answer."""
from __future__ import annotations

import json

from . import paths

ABBREV = {
    "Canada": "Canada", "Newfoundland and Labrador": "N.L.", "Prince Edward Island": "P.E.I.",
    "Nova Scotia": "N.S.", "New Brunswick": "N.B.", "Quebec": "Que.", "Ontario": "Ont.",
    "Manitoba": "Man.", "Saskatchewan": "Sask.", "Alberta": "Alta.", "British Columbia": "B.C.",
    "Yukon": "Y.T.", "Northwest Territories": "N.W.T.", "Nunavut": "Nvt.",
}
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December"]


def month_name(ref_date: str) -> str:
    y, m = ref_date.split("-")
    return f"{MONTHS[int(m) - 1]} {y}"


def load_releases() -> dict:
    return {d: json.loads((paths.SOURCES / f"{r['slug']}.json").read_text("utf-8"))
            for d, r in paths.RELEASES.items()}


def refs_for(releases: dict, geo: str, sales: str, adjustment: str, ref_date: str) -> list[dict]:
    out = []
    for date, rel in releases.items():
        base = {"release_date": date, "url": rel["url"]}
        if adjustment != "Seasonally adjusted":
            s = next(s for s in rel["sentences"] if s["text"].startswith("All data in this release are seasonally adjusted"))
            out.append({**base, "kind": "sentence", "id": s["id"], "text": s["text"],
                        "note": "The Daily quotes seasonally adjusted figures only."})
            continue
        if rel["ref_month"] == ref_date:
            if sales == "Total retail sales":
                if geo == "Canada":
                    s = rel["sentences"][0]
                    out.append({**base, "kind": "sentence", "id": s["id"], "text": s["text"]})
                box = next((b for b in rel["indicator_boxes"] if b["geo_label"] == ABBREV[geo]), None)
                if box:
                    out.append({**base, "kind": "indicator_box", "id": box["id"],
                                "text": f"Retail sales, {box['geo_label']}: {box['value']}, {box['ref_period']}, {box['monthly_change']} (monthly change)"})
            elif sales == "Retail e-commerce sales" and geo == "Canada":
                s = next(s for s in rel["sentences"] if "e-commerce sales" in s["text"] and "billion" in s["text"])
                out.append({**base, "kind": "sentence", "id": s["id"], "text": s["text"]})
        if sales == "Total retail sales":
            t1 = rel["table1"]
            row = next((r for r in t1["rows"] if r[0] == geo), None)
            for j, col in enumerate(t1["columns"]):
                if row and col.startswith(month_name(ref_date)):
                    out.append({**base, "kind": "table1_cell", "id": f"Table 1, {geo}, {col}",
                                "text": f"{geo}, {col}: {row[j]} millions of dollars (seasonally adjusted)",
                                "url": t1["url"], "value_millions": int(row[j].replace(",", "")),
                                "flag": col.split()[-1] if col.split()[-1] in ("p", "r") else None})
    return out
