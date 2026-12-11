"""Every number the page and the application letter quote, each with where it
comes from. Built from the other outputs; nothing here is typed by hand."""
from __future__ import annotations


def _b(thousands: float) -> str:
    return f"${thousands / 1e6:.1f}B"


def build(trusted_figs, wb, recon, revision, mapping_v, tests_v, extraction_v, results, delta, manifest) -> dict:
    tf = {f["id"]: f for f in trusted_figs["figures"]}
    total = tf["canada_total_sa_2026_09"]["value"]
    ecom = tf["canada_ecommerce_sa_2026_09"]["value"]
    head_fig = next(r for r in recon["figures"] if r["figure_id"] == wb["september_headline"]["cell"])
    wb_total = head_fig["workbook_value"]
    gap = wb_total - total
    rev = revision["headline"]
    s = results["summary"]
    ms, es, ts = mapping_v["summary"], extraction_v["summary"], tests_v["summary"]
    zipm = manifest["statcan_20100056_zip"]

    def item(value, display, source, **extra):
        return {"value": value, "display": display, "source": source, **extra}

    return {
        "as_of": {"statcan_table_retrieved_utc": zipm["retrieved_utc"], "statcan_table_last_modified": zipm["last_modified"],
                  "release": "The Daily, 2026-11-20 (September 2026 data)", "delta_version": delta["version"]},
        "attribution": "Adapted from Statistics Canada, Table 20-10-0056-01 Monthly retail trade sales by province and territory, data for 2024-01 to 2026-09 as released 2026-11-20. This does not constitute an endorsement by Statistics Canada of this product.",
        "gap": {
            "workbook_total": item(wb_total, _b(wb_total), f"data/reconciliation.json figures[{wb['september_headline']['cell']}].workbook_value (mock workbook, formula {head_fig['trace']['workbook_cell']['formula']})", unit="CAD thousands", mock=True),
            "trusted_total": item(total, _b(total), "data/trusted_figures.json canada_total_sa_2026_09 (Delta table row, csv line "
                                  f"{tf['canada_total_sa_2026_09']['trace']['csv_line']}); equals The Daily's $75.3 billion", unit="CAD thousands"),
            "gap": item(gap, _b(gap), "workbook_total minus trusted_total", unit="CAD thousands"),
            "ecommerce_september": item(ecom, _b(ecom), "data/trusted_figures.json canada_ecommerce_sa_2026_09", unit="CAD thousands"),
            "gap_equals_ecommerce": item(gap == ecom, "yes" if gap == ecom else "no",
                                         "gap compared with September e-commerce, to the thousand dollars"),
            "chip": head_fig["chip"], "explained_by": head_fig["explained_by"],
        },
        "trusted_checks": item(trusted_figs["all_equal_daily"], f"{sum(f['equals_daily'] for f in trusted_figs['figures'])} of {len(trusted_figs['figures'])}",
                               "data/trusted_figures.json: table values rounded to The Daily's precision equal the printed figures"),
        "ecommerce_share": {
            "workbook": item(share_wb := next(r for r in recon["figures"] if r["figure_id"] == "Summary!B6")["workbook_value"],
                             f"{share_wb:.1%}", "data/reconciliation.json Summary!B6", mock=True),
            "trusted": item(tf["canada_ecommerce_share_2026_09"]["value"], f"{tf['canada_ecommerce_share_2026_09']['value']:.1%}", "data/trusted_figures.json canada_ecommerce_share_2026_09"),
        },
        "reconciliation": {
            "figures": item(recon["figure_count"], str(recon["figure_count"]), "data/reconciliation.json figure_count"),
            "chip_counts": item(recon["chip_counts"], ", ".join(f"{v} {k}" for k, v in recon["chip_counts"].items()), "data/reconciliation.json chip_counts"),
            "planted_errors": item(len(wb["planted_errors"]), str(len(wb["planted_errors"])), "data/mock_workbook.json planted_errors"),
        },
        "claude_mapping": {
            "lines": item(ms["mapping_lines"], str(ms["mapping_lines"]), "data/ai/profile_mapping_verdicts.json summary"),
            "accepted": item(ms["accepted"], str(ms["accepted"]), "data/ai/profile_mapping_verdicts.json summary"),
            "corrected": item(ms["corrected"], str(ms["corrected"]), "data/ai/profile_mapping_verdicts.json summary"),
            "guided_lines": item(ms["guided_lines"], str(ms["guided_lines"]), "mapping lines whose answer the prompt gave (do not load the derived columns)"),
            "cells_scored": item(ms["cells_wrong_scored"], str(ms["cells_wrong_scored"]), "wrong cells the prompt did not point at (scored)"),
            "cells_caught": item(ms["cells_caught"], f"{ms['cells_caught']} of {ms['cells_wrong_scored']}", "scored wrong cells Claude flagged with the same issue the reconciliation found"),
            "cells_missed": item(ms["cells_missed"], str(ms["cells_missed"]), "scored wrong cells Claude did not flag"),
            "cells_false_alarm": item(ms["cells_false_alarm"], str(ms["cells_false_alarm"]), "cells Claude flagged that reconcile exactly"),
            "cells_guided": item(ms["cells_guided"], f"{ms['cells_guided_flagged']} of {ms['cells_guided']} flagged, guided", "double-count cells; the contract in the prompt said never add e-commerce to the total, so they are not scored"),
            "wrong_conclusions": item(sum(o["verdict"] != "right" for o in mapping_v["observation_checks"]),
                                      str(sum(o["verdict"] != "right" for o in mapping_v["observation_checks"])),
                                      "data/ai/profile_mapping_verdicts.json observation_checks"),
            "time_convention": item(tc["graded"], tc["graded"], "data/ai/profile_mapping_verdicts.json profile_checks time_convention; not scored, the contract in the prompt gave it")
            if (tc := next((p for p in mapping_v["profile_checks"] if p["item"] == "time_convention"), None)) else None,
            "profile_checks": item(f"{ms['profile_checks_passed']}/{ms['profile_checks_total']}", f"{ms['profile_checks_passed']} of {ms['profile_checks_total']}",
                                   "data/ai/profile_mapping_verdicts.json profile_checks: checkable sheets with the right unit (Summary holds only formulas)"),
        },
        "claude_tests": {
            "proposed": item(ts["proposed"], str(ts["proposed"]), "data/ai/proposed_tests_verdicts.json summary"),
            "kept": item(ts["kept"], str(ts["kept"]), "data/ai/proposed_tests_verdicts.json summary"),
            "dropped": item(ts["dropped"], str(ts["dropped"]), "data/ai/proposed_tests_verdicts.json summary"),
        },
        "extraction": {
            "extracted": item(es["extracted"], str(es["extracted"]), "data/ai/extraction_verdicts.json summary"),
            "checked_against_table": item(es["checked_against_table"], str(es["checked_against_table"]), "figures whose series is in the table subset"),
            "pass": item(es["pass"], f"{es['pass']} of {es['checked_against_table']}", "equal the 2026-11-20 table at The Daily's precision"),
            "revised": item(es["revised"], str(es["revised"]), "faithful to the October release, which its own Table 1 confirms; the 2026-11-20 table differs"),
            "revised_by_rounding": item(es["revised_by_rounding"], str(es["revised_by_rounding"]), "faithful to the October text; the 2026-11-20 table is outside what the printed figure stands for (half its last digit), so rounding alone shows the revision; no first-release table gives the exact first value"),
            "fail": item(es["fail"], str(es["fail"]), "not in the release text or not equal to the table"),
            "faithful_to_text": item(es["faithful_to_text"], f"{es['faithful_to_text']} of {es['extracted']}", "sentence found verbatim, the unit fits the measure, and the number is in it in that unit"),
        },
        "revision": {
            "august_first_published_millions": item(rev["first_published"]["millions"], f"${rev['first_published']['millions']:,} million",
                                                    "The Daily 2026-10-23, Table 1, Canada, August 2026 p"),
            "august_today_thousands": item(rev["today"]["thousands"], f"${rev['today']['thousands'] / 1e3:,.0f} million (exact: {rev['today']['thousands']:,} thousand)",
                                           f"Delta v{rev['today']['delta_version']}, csv line {rev['today']['csv_line']}"),
            "revision_millions": item(rev["revision_millions"], f"{'+' if rev['revision_millions'] >= 0 else '-'}${abs(rev['revision_millions']):,.1f} million",
                                      f"the 2026-11-20 table minus first published ({rev['today']['thousands']:,} minus {rev['first_published']['millions'] * 1000:,} thousand)", precision="about half a million (first published known to the million)"),
            "revision_pct": item(rev["revision_pct"], f"{rev['revision_pct']:+.1f}%", "data/revision.json headline.revision_pct"),
            "headline_text_change": item(None, f"${rev['first_published']['text_value_billions']}B to ${rev['today']['billions_rounded']}B",
                                         "October Daily headline vs the 2026-11-20 table at one decimal"),
            "latest_month": item(revision["latest_month"]["ref_date"], f"{revision['latest_month']['ref_date']} provisional",
                                 revision["latest_month"]["evidence"]),
        },
        "tests": {
            "generated_tests": item(s["tests"], str(s["tests"]), "data/test_results.json summary.tests (one per contract rule plus kept Claude tests)"),
            "trusted": item(s["trusted"], f"{s['trusted']['passed']} passed, {s['trusted']['failed']} failed, {s['trusted']['skipped']} skipped", "data/test_results.json summary.trusted"),
            "workbook_tests_failed": item(len(s["workbook_failed_tests"]), str(len(s["workbook_failed_tests"])), "data/test_results.json summary.workbook_failed_tests"),
            "workbook_failed_test_names": s["workbook_failed_tests"],
            "seeded_faults_caught": item(s["mutants_caught"], f"{s['mutants_caught']} of {s['mutants_total']}", "data/test_results.json summary.mutant_caught_by"),
            "seeded_faults_uncaught": item(s["mutants_uncaught"], ", ".join(s["mutants_uncaught"]) or "none",
                                           "data/test_results.json summary.mutants_uncaught (the reconciliation, which is exact, still marks such a cell unexplained)"),
            "claude_test_kept_catches": item(None, " ".join(f"{x['name']}. {x['reason']}" for x in tests_v["tests"] if x["verdict"] == "kept"),
                                             "data/ai/proposed_tests_verdicts.json"),
        },
    }
