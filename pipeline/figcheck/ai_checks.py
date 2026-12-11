"""Check Claude's saved outputs with plain code. Nothing here calls a model.

- mapping lines: accepted or corrected, against the mapping that makes the most
  cells reconcile with the trusted table; per-cell flags compared with what the
  reconciliation found
- proposed tests: run against the trusted table, the workbook and the seeded
  faults; kept or dropped by fixed rules
- extracted figures: pass or fail against the table, at The Daily's precision
"""
from __future__ import annotations

import itertools
import re

import pandas as pd

from . import checks, daily_refs, datasets

SA, NSA = "Seasonally adjusted", "Unadjusted"
TOTAL, ECOM = "Total retail sales", "Retail e-commerce sales"
PARTS_ROUNDING = 10   # thousands; the contract's parts_sum_to_canada tolerance
# What the prompt already told Claude: its copy of the contract says total retail
# sales "already includes e-commerce ... never add it to the total", and the
# prompt says derived columns should not be loaded. Catching the double count is
# therefore guided, not found; it is reported but not scored.
GUIDED = ("total plus e-commerce", "e-commerce / (total")
GUIDED_WHY = "guided: the contract in the prompt says e-commerce is inside the total and must never be added to it"
ISSUE_OF = {"other adjustment": "adjustment", "total plus e-commerce": "definition",
            "e-commerce / (total": "definition", "earlier month": "timing", "dollars, not thousands": "unit"}


def _issue(hypothesis: str | None) -> str | None:
    if not hypothesis:
        return None
    return next((v for k, v in ISSUE_OF.items() if hypothesis.startswith(k)), "other")


def _col(cell: str) -> str:
    return re.match(r"[A-Z]+", cell).group(0)


def _lookup(t: pd.DataFrame) -> dict:
    return {(r.geo, r.sales, r.adjustment, r.ref_date): int(r.value) for r in t.itertuples()}


def _month_of(fig: dict) -> str:
    return fig["claimed"]["ref_date"]


# ---------------- (a) profile and mapping ----------------

def best_mapping(figs: list[dict], ref: dict) -> dict:
    """The coordinate and multiplier that make the most cells of one column
    reconcile exactly, found by trying every combination."""
    if all(f["formula"] for f in figs):
        return {"load": False, "why": "every cell is a formula over other cells (derived, not source data)"}
    best, best_n = None, -1
    for sales, adj, mult in itertools.product((TOTAL, ECOM), (SA, NSA), (1, 0.001)):
        n = sum(ref.get((f["claimed"]["geo"], sales, adj, _month_of(f))) == round(f["value"] * mult) for f in figs)
        if n > best_n:
            best, best_n = {"load": True, "sales": sales, "adjustment": adj, "multiplier_to_thousands": mult}, n
    best["cells_reconciling"] = best_n
    best["cells_total"] = len(figs)
    return best


def _resolve(target_value, fig: dict, field: str):
    """'row label' style answers resolve to the row's own value."""
    if isinstance(target_value, str) and ("row" in target_value.lower() or "column a" in target_value.lower()):
        return fig["claimed"][field]
    return target_value


def check_mapping(saved: dict, wb: dict, recon: dict, t: pd.DataFrame) -> dict:
    ref = _lookup(t)
    by_fig = {r["figure_id"]: r for r in recon["figures"]}
    figs_by_col: dict[tuple, list] = {}
    for f in wb["figures"]:
        figs_by_col.setdefault((f["sheet"], _col(f["cell"])), []).append(f)

    lines, seen = [], set()
    for m in saved["parsed"]["mapping"]:
        key = (m["sheet"], m["column"])
        seen.add(key)
        figs = figs_by_col.get(key, [])
        if not figs:
            lines.append({**_line_head(m), "verdict": "corrected", "reason": f"No figure cells at {m['sheet']}!{m['column']}.",
                          "cells": []})
            continue
        best = best_mapping(figs, ref)
        tgt = m.get("target") or {}
        claude_load = bool(m.get("load"))
        problems = []
        if claude_load != best["load"]:
            problems.append("should not be loaded: " + best["why"] if not best["load"]
                            else "should be loaded: it holds source values")
        elif best["load"]:
            if tgt.get("sales") != best["sales"]:
                problems.append(f"sales should be '{best['sales']}', not '{tgt.get('sales')}'")
            if tgt.get("adjustment") != best["adjustment"]:
                problems.append(f"adjustment should be '{best['adjustment']}', not '{tgt.get('adjustment')}'")
            mult = tgt.get("multiplier_to_thousands")
            if mult is None or abs(float(mult) - best["multiplier_to_thousands"]) > 1e-12:
                problems.append(f"multiplier should be {best['multiplier_to_thousands']:g}, not {mult}: the values are "
                                + ("in dollars (1000 times the trusted figures)" if best["multiplier_to_thousands"] == 0.001 else "already in thousands"))
            for f in figs:
                g = _resolve(tgt.get("geo"), f, "geo")
                d = _resolve(tgt.get("ref_date"), f, "ref_date")
                if g != f["claimed"]["geo"] or d != f["claimed"]["ref_date"]:
                    problems.append(f"{f['cell']} maps to geo '{g}', month '{d}'; the sheet says '{f['claimed']['geo']}', '{f['claimed']['ref_date']}'")
                    break

        # Per-cell: what Claude flagged vs what the reconciliation found.
        flagged = {s["cell"]: s for s in (m.get("suspect_cells") or [])}
        cells = []
        for f in figs:
            r = by_fig[f["figure_id"]]
            found = _issue(r["explained_by"]) if r["chip"] != "match" else None
            guided = r["chip"] != "match" and (r["explained_by"] or "").startswith(GUIDED)
            fl = flagged.get(f["cell"])
            if found and fl:
                agreement = "caught" if fl["issue"] == found else "caught, wrong reason"
            elif found and not fl:
                agreement = "handled by not loading" if not best["load"] else "missed"
            elif fl and not found:
                agreement = "false alarm"
            else:
                agreement = "clean"
            cells.append({"cell": f["cell"], "figure_id": f["figure_id"], "check_found": found,
                          "check_chip": r["chip"], "check_explained_by": r["explained_by"],
                          "claude_flag": fl["issue"] if fl else None, "claude_note": fl["note"] if fl else None,
                          "agreement": agreement, "guided": guided, "column_loaded": bool(best["load"]),
                          **({"note": GUIDED_WHY} if guided else {})})
        missed = [c["cell"] for c in cells if c["agreement"] == "missed"]
        verdict = "corrected" if problems else "accepted"
        reason = "; ".join(problems) if problems else (
            f"{best.get('cells_reconciling', 'all')} of {best.get('cells_total', len(figs))} cells reconcile with this mapping"
            if best["load"] else "right not to load it: " + best["why"]
            + ". Guided: the prompt says derived columns should not be loaded, and its contract says never add e-commerce to the total")
        caught_cells = [c["cell"] for c in cells if c["agreement"].startswith("caught")]
        if best["load"] and caught_cells:
            reason += f"; Claude flagged {', '.join(caught_cells)} correctly"
        if missed:
            reason += "; Claude missed " + ", ".join(
                f"{c['cell']} ({c['check_explained_by']})" for c in cells if c["agreement"] == "missed")
        false_alarms = [c["cell"] for c in cells if c["agreement"] == "false alarm"]
        if false_alarms:
            reason += f"; false alarm on {', '.join(false_alarms)}"
        lines.append({**_line_head(m), "verdict": verdict, "reason": reason, "best_mapping_by_code": best,
                      "guided": not best["load"], "cells": cells, "missed_cells": missed})

    unmapped = [f"{s}!{c}" for (s, c) in figs_by_col if (s, c) not in seen]
    profile = _check_profile(saved["parsed"].get("profile", {}), figs_by_col, ref)
    observations = _check_observations(saved["parsed"].get("profile", {}), wb, recon, ref)
    all_cells = [c for line in lines for c in line["cells"]]
    scored = [c for c in all_cells if not c["guided"]]
    guided = [c for c in all_cells if c["guided"]]
    count = lambda cells, k: sum(c["agreement"] == k for c in cells)
    return {
        "note": "Verdicts are computed by plain code from the trusted table and the reconciliation; Claude's text is not trusted. "
                "Only what the prompt did not give away is scored: " + GUIDED_WHY + ", so those cells are reported but not scored.",
        "model": saved["models_reported_by_cli"], "run_utc": saved["run_utc"],
        "lines": lines,
        "unmapped_columns": unmapped,
        "profile_checks": profile,
        "observation_checks": observations,
        "summary": {
            "mapping_lines": len(lines),
            "accepted": sum(l["verdict"] == "accepted" for l in lines),
            "corrected": sum(l["verdict"] == "corrected" for l in lines),
            "guided_lines": sum(l["guided"] for l in lines),
            "cells_wrong_scored": sum(c["check_found"] is not None for c in scored),
            "cells_caught": count(scored, "caught"), "cells_caught_wrong_reason": count(scored, "caught, wrong reason"),
            "cells_missed": count(scored, "missed"), "cells_false_alarm": count(all_cells, "false alarm"),
            "cells_guided": len(guided),
            "cells_guided_flagged": sum(c["claude_flag"] is not None for c in guided),
            "cells_in_columns_not_loaded": sum(not c["column_loaded"] for c in all_cells),
            "cells_handled_by_not_loading": count(all_cells, "handled by not loading"),
            "profile_checks_passed": sum(p["pass"] for p in profile if p["pass"] is not None),
            "profile_checks_total": sum(p["pass"] is not None for p in profile),
        },
    }


def _line_head(m: dict) -> dict:
    return {"id": m.get("id"), "sheet": m["sheet"], "column": m["column"], "header": m.get("header"),
            "claude_load": m.get("load"), "claude_target": m.get("target"), "claude_rationale": m.get("rationale"),
            "claude_suspect_cells": m.get("suspect_cells") or []}


def _check_profile(p: dict, figs_by_col: dict, ref: dict) -> list[dict]:
    out = []
    grain = {"ref_date", "geo", "sales", "adjustment"}
    g = set(p.get("grain_columns") or [])
    given = "given in the contract the prompt included; not scored"
    out.append({"item": "grain_columns", "claude": sorted(g), "expected": sorted(grain), "pass": None,
                "same_as_contract": g == grain or g == grain | {"naics"}, "rule": given})
    k = set(p.get("keys") or [])
    out.append({"item": "keys", "claude": sorted(k), "expected": sorted(grain), "pass": None,
                "same_as_contract": k == grain or k == grain | {"naics"}, "rule": given})
    sheet_unit: dict[str, str] = {}
    for (sheet, _), figs in figs_by_col.items():
        b = best_mapping(figs, ref)
        if b["load"]:
            u = "thousands" if b["multiplier_to_thousands"] == 1 else "dollars"
            sheet_unit[sheet] = u if sheet_unit.get(sheet, u) == u else "mixed"
    for sheet, expected in sorted(sheet_unit.items()):
        claude = (p.get("unit_by_sheet") or {}).get(sheet)
        out.append({"item": f"unit_by_sheet.{sheet}", "claude": claude, "expected": expected,
                    "pass": bool(claude) and expected in str(claude).lower() and not (expected == "thousands" and "dollars" in str(claude).lower() and "thousand" not in str(claude).lower()),
                    "rule": "unit that makes the sheet's values reconcile with the trusted table"})
    tc = p.get("time_convention")
    if tc is not None:
        # The source flags the latest month p and the month before r; every other month is
        # subject to revision. Calling any month final is wrong. Not scored: the contract in
        # the prompt itself said "final for older months" (our error, fixed after the run).
        says_final = bool(re.search(r"(?<!not )\bfinal\b", tc, re.I))
        out.append({"item": "time_convention", "claude": tc,
                    "expected": "latest month provisional (p), the month before revised (r), earlier months subject to revision; no month final",
                    "pass": None, "graded": "wrong" if says_final else "right",
                    "rule": ("wrong: earlier months are subject to revision, not final. Not scored: the contract in the prompt "
                             "called them final (our error, fixed since), and Claude repeated it" if says_final else
                             "right: matches the release's own flags. Not scored: the contract in the prompt described the flags")})
    summary_unit = (p.get("unit_by_sheet") or {}).get("Summary")
    if summary_unit is not None:
        out.append({"item": "unit_by_sheet.Summary", "claude": summary_unit, "expected": "derived (formulas)",
                    "pass": None, "rule": "not checked: the sheet only holds formulas"})
    return out


def _check_observations(p: dict, wb: dict, recon: dict, ref: dict) -> list[dict]:
    """Numeric claims in Claude's observations that plain code can test.
    Today that is one kind: 'Canada minus the provinces leaves N thousand'
    offered as the territories' total."""
    out = []
    for obs in p.get("observations") or []:
        m = re.search(r"leaves ([\d,]+) thousand", obs)
        if not (m and "territor" in obs.lower()):
            continue
        claimed = int(m.group(1).replace(",", ""))
        canada = next(f["value"] for f in wb["figures"] if f["sheet"] == "Canada" and f["column_label"] == "Retail sales"
                      and f["claimed"]["ref_date"] == "2026-09")
        east = sum(f["value"] for f in wb["figures"] if f["sheet"] == "Provinces_East")
        west = sum(f["value"] for f in wb["figures"] if f["sheet"] == "Provinces_West") / 1000
        recomputed = round(canada - east - west)
        territories = sum(ref[(g, TOTAL, SA, "2026-09")] for g in ("Yukon", "Northwest Territories", "Nunavut"))
        gap = claimed - territories
        culprits = [{"figure_id": r["figure_id"], "difference_thousands": r["difference"], "chip": r["chip"]}
                    for r in recon["figures"] if r["figure_id"].startswith("Provinces_East") and r["chip"] != "match"]
        explained = -sum(c["difference_thousands"] for c in culprits)
        rounding = abs(gap - explained)   # Canada and the sum of its parts differ by a few thousand of rounding
        matched = bool(culprits) and rounding <= PARTS_ROUNDING
        out.append({
            "claude_observation": obs, "claude_number": claimed,
            "arithmetic_correct": claimed == recomputed, "recomputed": recomputed,
            "trusted_territories_total": territories, "gap": gap,
            "gap_explained_by": culprits if matched else [],
            "unexplained_remainder_thousands": gap - explained if matched else gap,
            "verdict": "right" if gap == 0 else "wrong conclusion",
            "reason": ("the residual equals the territories' real total" if gap == 0 else
                       f"the subtraction is right, but the territories' real total is {territories:,}; the extra {gap:,} is "
                       + (", ".join(f"{c['figure_id']} ({c['chip']}, {-c['difference_thousands']:,.0f})" for c in culprits)
                          + (_rounding(gap - explained) if gap != explained else "") if matched
                          else "not explained by any reconciled cell")
                       + ", so 'plausible' hid an error"),
        })
    return out


def _rounding(r: float) -> str:
    return f" {'plus' if r > 0 else 'less'} {abs(r):,.0f} of rounding"


# ---------------- (b) proposed tests ----------------

def _kills(sql: str, sets: dict) -> dict:
    out = {}
    for name, df in sets.items():
        try:
            bad = checks.sql_failing_rows(df, sets["trusted"], sql)
            out[name] = {"outcome": "failed" if len(bad) else "passed", "rows": len(bad),
                         "failing": datasets.row_ids(bad, df) if len(bad) else []}
        except checks.NotApplicable as e:
            out[name] = {"outcome": "not applicable", "reason": str(e)}
        except Exception as e:  # noqa: BLE001 - any SQL error is a verdict, not a crash
            out[name] = {"outcome": "error", "reason": f"{type(e).__name__}: {str(e).splitlines()[0]}"}
    return out


def _kill_set(res: dict) -> frozenset:
    s = set()
    for ds, r in res.items():
        if ds == "trusted" or r.get("outcome") != "failed":
            continue
        if ds == "workbook_as_declared":
            s |= {f"workbook:{c}" for c in r.get("failing", [])}
        else:
            s.add(ds)
    return frozenset(s)


def check_proposed_tests(saved: dict, sets: dict, base_results: dict, recon: dict) -> dict:
    wrong_level_cells = {r["figure_id"] for r in recon["figures"] if r["chip"] != "match" and r["unit"] != "ratio"}
    contract_kills = {test: _kill_set(r) for test, r in base_results["results"].items()}
    union = frozenset().union(*contract_kills.values())
    out = []
    for p in saved["parsed"]["tests"]:
        res = _kills(p["sql"], sets)
        tr = res["trusted"]
        kills = _kill_set(res)
        new = sorted(kills - union)
        if tr["outcome"] in ("error", "not applicable"):
            verdict, reason = "dropped", f"does not run on the trusted table: {tr.get('reason')}"
        elif tr["outcome"] == "failed":
            verdict, reason = "dropped", f"false alarm: flags {tr['rows']} rows of the trusted table"
        elif not kills:
            verdict, reason = "dropped", "caught none of the planted workbook errors or the seeded faults"
        elif not new:
            cover = _cover(kills, contract_kills)
            same = [t for t, k in contract_kills.items() if k == kills]
            verdict = "dropped"
            reason = (f"duplicate of {same[0]}: it catches exactly what that test catches" if same else
                      f"adds nothing: everything it catches ({_describe(kills)}) is already caught by {_and(cover)}")
        else:
            verdict = "kept"
            reason = _kept_reason(new)
            blind = sorted(wrong_level_cells - set(res["workbook_as_declared"].get("failing", [])))
            if blind:
                reason += f" It still misses {_count(len(blind), 'wrong workbook cell')}, {_and(blind)}."
        out.append({"name": re.sub(r"[^a-z0-9_]", "_", p["name"].lower()), "description": p["description"],
                    "catches_claimed": p.get("catches"), "sql": p["sql"], "verdict": verdict, "reason": reason,
                    "results": res, "new_coverage": new,
                    "misses_wrong_workbook_cells": sorted(wrong_level_cells - set(res["workbook_as_declared"].get("failing", [])))})
    return {
        "note": "Each proposed test was run on the trusted table, the workbook as declared and every seeded fault. Rules, in order: drop if it does not run or flags the trusted table; drop if it catches nothing; drop if everything it catches is already caught by contract tests; otherwise keep it, because it adds coverage.",
        "model": saved["models_reported_by_cli"], "run_utc": saved["run_utc"],
        "tests": out,
        "summary": {"proposed": len(out), "kept": sum(x["verdict"] == "kept" for x in out),
                    "dropped": sum(x["verdict"] == "dropped" for x in out)},
    }


def _cover(kills: frozenset, contract_kills: dict) -> list[str]:
    """For each thing caught, the most specific contract test that also catches it."""
    chosen = []
    for item in sorted(kills):
        options = [(len(k), t) for t, k in contract_kills.items() if item in k]
        if options:
            t = min(options)[1]
            if t not in chosen:
                chosen.append(t)
    return chosen


_NUM = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight", 9: "nine"}


def _count(n: int, noun: str) -> str:
    return f"{_NUM.get(n, n)} {noun}{'' if n == 1 else 's'}"


def _and(items: list[str]) -> str:
    return items[0] if len(items) == 1 else f"{', '.join(items[:-1])} and {items[-1]}"


def _describe(kills: frozenset) -> str:
    wb = sorted(k.split(":", 1)[1] for k in kills if k.startswith("workbook:"))
    mut = sorted(k.replace("mutant_", "") for k in kills if not k.startswith("workbook:"))
    parts = []
    if wb:
        parts.append(f"{_count(len(wb), 'workbook cell')}: {', '.join(wb)}")
    if mut:
        parts.append(f"{_count(len(mut), 'seeded fault')}: {', '.join(mut)}")
    return "; ".join(parts) or "nothing"


def _kept_reason(new: list[str]) -> str:
    """A plain sentence for what only this test catches, seeded faults by their description."""
    desc = datasets.mutant_descriptions()
    items = [f"workbook cell {k.split(':', 1)[1]}" if k.startswith("workbook:") else desc.get(k, k) for k in new]
    if len(items) == 1:
        return f"Kept: no contract rule catches this seeded fault, and it does: {items[0]}."
    return f"Kept: it catches {_count(len(items), 'thing')} no contract rule catches: {'; '.join(items)}."


# ---------------- (c) extraction from The Daily ----------------

GEO_FIX = {v: k for k, v in daily_refs.ABBREV.items()}


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\u2014", "-")).strip()


# The unit each measure is printed in, and how The Daily writes a number in that unit.
UNIT_OF_MEASURE = {"level": "CAD billions", "monthly_pct_change": "percent",
                   "quarterly_pct_change": "percent", "share_of_total_pct": "percent"}
_UNIT_PATTERN = {"CAD billions": (r"\$", r"\s?billion"), "percent": ("", r"\s?%")}


def _num_in(value: float, unit: str | None, text: str) -> bool:
    """The number is in the sentence, written in its unit: '$75.3 billion' or '0.8%'."""
    if unit not in _UNIT_PATTERN:
        return False
    before, after = _UNIT_PATTERN[unit]
    a = abs(value)
    forms = {f"{a:g}", f"{a:.1f}", f"{a:.0f}" if a == int(a) else f"{a:g}"}
    return any(re.search(r"(?<![\d.])" + before + re.escape(f) + r"(?![\d])" + after, text) for f in forms)


def _table1_pct(rel: dict, geo: str, ref_month: str) -> float | None:
    """The release's own month-over-month % change column (e.g. 'July to August 2026')."""
    t1 = rel["table1"]
    row = next((r for r in t1["rows"] if r[0] == geo), None)
    want = f" to {daily_refs.month_name(ref_month)}"
    j = next((j for j, c in enumerate(t1["columns"]) if c.endswith(want) and len(c.split()) == 4), None)
    return float(row[j]) if row and j is not None else None


def _table1_value(rel: dict, geo: str, ref_month: str) -> tuple[int, str] | None:
    t1 = rel["table1"]
    row = next((r for r in t1["rows"] if r[0] == geo), None)
    if not row:
        return None
    j = next((j for j, m, _ in daily_refs.level_columns(t1) if m == ref_month), None)
    return (int(row[j].replace(",", "")), t1["columns"][j]) if j is not None else None


def _prev(m: str) -> str:
    y, mo = map(int, m.split("-"))
    return f"{y - (mo == 1):04d}-{(mo - 2) % 12 + 1:02d}"


def check_extraction(saved: dict, t: pd.DataFrame, releases: dict) -> dict:
    ref = _lookup(t)
    PINNED = daily_refs.pinned_release(releases)
    out = []
    for f in saved["parsed"]["figures"]:
        rel = releases.get(f.get("release_date"))
        geo = GEO_FIX.get(f.get("geo"), f.get("geo"))
        series, measure, value = f.get("series"), f.get("measure"), f.get("value")
        sentence = _norm(f.get("source_sentence", ""))
        row = {**f, "checks": {}}
        # 1. Faithful to the source: the sentence is in the release and holds the number.
        if rel is None:
            row["checks"]["sentence_in_release"] = False
        else:
            text = _norm(open_text(rel))
            row["checks"]["sentence_in_release"] = bool(sentence) and sentence in text
        unit = f.get("unit")
        row["checks"]["unit_fits_measure"] = unit is not None and UNIT_OF_MEASURE.get(measure) == unit
        row["checks"]["number_in_sentence"] = value is not None and _num_in(float(value), unit, sentence)
        faithful = all(row["checks"].values())

        # 2. Against the table, at The Daily's precision.
        sales = {"total_retail_sales": TOTAL, "retail_ecommerce_sales": ECOM}.get(series)
        adj = f.get("adjustment") or SA
        m = f.get("ref_month")
        computed, exact, vintage = None, None, None
        if sales and measure == "quarterly_pct_change" and (geo, sales, adj, m) in ref:
            q = [m, _prev(m), _prev(_prev(m))]
            pq = [_prev(q[-1]), _prev(_prev(q[-1])), _prev(_prev(_prev(q[-1])))]
            if all((geo, sales, adj, x) in ref for x in q + pq):
                exact = (sum(ref[(geo, sales, adj, x)] for x in q) / sum(ref[(geo, sales, adj, x)] for x in pq) - 1) * 100
        if sales and measure in ("level", "monthly_pct_change", "share_of_total_pct") and (geo, sales, adj, m) in ref:
            cur = ref[(geo, sales, adj, m)]
            if measure == "level":
                exact = cur / 1e6
            elif measure == "monthly_pct_change" and (geo, sales, adj, _prev(m)) in ref:
                exact = (cur / ref[(geo, sales, adj, _prev(m))] - 1) * 100
            elif measure == "share_of_total_pct" and sales == ECOM:
                exact = cur / ref[(geo, TOTAL, adj, m)] * 100
            # First-published vintage from the same release's Table 1 (totals only).
            if rel and sales == TOTAL and adj == SA:
                now = _table1_value(rel, geo, m)
                if measure == "level" and now:
                    vintage = round(now[0] / 1e3, 1)
                elif measure == "monthly_pct_change":
                    vintage = _table1_pct(rel, geo, m)
        computed = None if exact is None else round(exact, 1)
        row["table_value_today"] = computed
        row["table_value_at_release"] = vintage
        if not row["checks"]["sentence_in_release"]:
            status, why = "fail", "the sentence is not in the release text"
        elif not row["checks"]["unit_fits_measure"]:
            status, why = "fail", f"unit {unit!r} does not fit a {measure} (expected {UNIT_OF_MEASURE.get(measure)!r})"
        elif not row["checks"]["number_in_sentence"]:
            status, why = "fail", f"the sentence does not print {value} in {unit}"
        elif computed is None:
            status, why = "not in table", "this series or measure is outside table 20-10-0056-01's subset"
        elif abs(float(value) - computed) < 1e-9:
            status, why = "pass", f"matches the {PINNED} table ({computed:g})"
        elif vintage is not None and abs(float(value) - vintage) < 1e-9:
            status, why = "revised", f"matches the release's own Table 1 ({vintage:g}); the {PINNED} table says {computed:g}"
        elif vintage is None and exact is not None and abs(float(value) - exact) > 0.05 and rel and rel["release_date"] != PINNED:
            # The Daily prints to one decimal, so the printed figure stands for anything within 0.05 of it.
            say = (lambda x, d: f"${x:.{d}f} billion") if unit == "CAD billions" else (lambda x, d: f"{x:.{d}f}%")
            status, why = "revised, shown by rounding", (
                f"{say(float(value), 1)} stands for {say(float(value) - 0.05, 2)} to {say(float(value) + 0.05, 2)}; the {PINNED} table "
                f"gives {say(exact, 3)}, outside it, so it was revised. The release has no table with the exact first value")
        else:
            status, why = "fail", f"table says {computed:g}" + (f" (at release: {vintage:g})" if vintage is not None else "")
        row["status"], row["why"] = status, why
        out.append(row)
    cnt = lambda s: sum(r["status"] == s for r in out)
    checked = [r for r in out if r["status"] != "not in table"]
    return {
        "note": "Each extracted figure is checked by plain code: is the sentence in the release, does its unit fit the measure, is the number in the sentence written in that unit, then does it equal the table at The Daily's precision (billions to one decimal, percents to one decimal).",
        "model": saved["models_reported_by_cli"], "run_utc": saved["run_utc"],
        "figures": out,
        "summary": {"extracted": len(out), "checked_against_table": len(checked),
                    "pass": cnt("pass"), "revised": cnt("revised"), "revised_by_rounding": cnt("revised, shown by rounding"),
                    "fail": cnt("fail"), "not_in_table": cnt("not in table"),
                    "faithful_to_text": sum(all(r["checks"].values()) for r in out)},
    }


def open_text(rel: dict) -> str:
    boxes = [f"Retail sales, {b['geo_label']}: {b['value']}, {b['ref_period']}, {b['monthly_change']} (monthly change)"
             for b in rel["indicator_boxes"]]
    body = [b["text"] for b in rel["body"]]
    return " ".join(boxes + body)


# ---------------- test result summary ----------------

def summarize_results(results: dict) -> dict:
    res = results["results"]
    def count(ds):
        c = {"passed": 0, "failed": 0, "skipped": 0}
        for r in res.values():
            if ds in r:
                c[r[ds]["outcome"]] += 1
        return c
    mutants = sorted({ds for r in res.values() for ds in r if ds.startswith("mutant_")})
    caught_by = {m: sorted(t for t, r in res.items() if r.get(m, {}).get("outcome") == "failed") for m in mutants}
    return {
        "tests": len(res),
        "trusted": count("trusted"),
        "workbook_as_declared": count("workbook_as_declared"),
        "workbook_failed_tests": sorted(t for t, r in res.items() if r.get("workbook_as_declared", {}).get("outcome") == "failed"),
        "workbook_failing_cells": {t: r["workbook_as_declared"]["failing"] for t, r in res.items()
                                   if r.get("workbook_as_declared", {}).get("outcome") == "failed"},
        "mutants_caught": sum(bool(v) for v in caught_by.values()),
        "mutants_uncaught": sorted(m for m, v in caught_by.items() if not v),
        "mutants_total": len(mutants),
        "mutant_caught_by": caught_by,
    }
